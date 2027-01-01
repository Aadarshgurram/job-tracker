import hashlib
import hmac
import os
import secrets
import smtplib
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

import jwt
import requests
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from pydantic import BaseModel, Field
from sqlalchemy import String, func, inspect, select, text
from sqlalchemy.orm import Mapped, Session, mapped_column

from database import Base, engine, get_db

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")


def load_secret() -> str:
    if secret := os.getenv("SECRET_KEY"):
        return secret
    path = Path(__file__).parent / ".secret"  # local fallback, never commit it
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


SECRET = load_secret()


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    username: Mapped[str | None] = mapped_column(String(30), unique=True)
    password_hash: Mapped[str | None] = mapped_column(String(200))
    google_sub: Mapped[str | None] = mapped_column(String(100), unique=True)


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}:{digest.hex()}"


def password_matches(password: str, stored: str) -> bool:
    salt = bytes.fromhex(stored.split(":")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


def version(user: User) -> str:
    return (user.password_hash or "")[-12:]  # changes on reset, ending old sessions


def session_for(user: User) -> dict:
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    token = jwt.encode({"sub": str(user.id), "v": version(user), "exp": expires}, SECRET, algorithm="HS256")
    return {"token": token, "name": user.name}


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False)),
    db: Session = Depends(get_db),
) -> User:
    try:
        claims = jwt.decode(creds.credentials, SECRET, algorithms=["HS256"])
        user = db.get(User, int(claims["sub"]))
        if user and claims.get("v") != version(user):
            user = None
    except (AttributeError, KeyError, ValueError, jwt.InvalidTokenError):
        user = None
    if not user:
        raise HTTPException(401, "Please log in again")
    return user


def add_user(db: Session, user: User) -> User:
    db.add(user)
    db.commit()
    # Records saved before login existed go to the very first account.
    if db.scalar(select(func.count()).select_from(User)) == 1:
        db.execute(text("UPDATE applications SET user_id = :id WHERE user_id IS NULL"), {"id": user.id})
        db.commit()
    return user


def upgrade_old_database():
    if "user_id" not in [c["name"] for c in inspect(engine).get_columns("applications")]:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE applications ADD COLUMN user_id INTEGER"))
    if "email" not in [c["name"] for c in inspect(engine).get_columns("users")]:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR(254)"))
            conn.execute(text("CREATE UNIQUE INDEX ix_users_email ON users (email)"))


EMAIL = r"^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$"


class Forgot(BaseModel):
    email: str = Field(pattern=EMAIL, max_length=254)


class Reset(Forgot):
    otp: str = Field(pattern=r"^\d{6}$")
    password: str = Field(min_length=8, max_length=128)


class Register(BaseModel):
    email: str = Field(pattern=EMAIL, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class ChangePassword(BaseModel):
    current_password: str = Field(max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class Login(BaseModel):
    username: str = Field(max_length=254)  # username or email
    password: str = Field(max_length=128)


class GoogleLogin(BaseModel):
    credential: str


router = APIRouter(prefix="/api")
failures: dict[str, list[float]] = {}  # simple in-memory brute-force limit


@router.get("/config")
def config():
    return {"google_client_id": GOOGLE_CLIENT_ID}


@router.post("/register", status_code=201)
def register(data: Register, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "That email already has an account")
    # username is only an internal id now; people log in with email
    user = User(name=email.split("@")[0][:100], username="u_" + secrets.token_hex(8),
                email=email, password_hash=hash_password(data.password))
    return session_for(add_user(db, user))


@router.post("/login")
def login(data: Login, db: Session = Depends(get_db)):
    username = data.username.strip().lower()
    user = db.scalar(select(User).where((User.username == username) | (User.email == username)))
    key = user.username if user else username  # one limit whether they type name or email
    recent = recent_failures(key)
    if not user or not user.password_hash or not password_matches(data.password, user.password_hash):
        failures[key] = recent + [time.time()]
        raise HTTPException(401, "Wrong email or password")
    failures.pop(key, None)
    return session_for(user)


def recent_failures(key: str) -> list[float]:
    recent = [t for t in failures.get(key, []) if time.time() - t < 300]
    if len(recent) >= 5:
        raise HTTPException(429, "Too many attempts. Try again in 5 minutes")
    return recent


@router.post("/change-password")
def change_password(data: ChangePassword, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not user.password_hash:
        raise HTTPException(400, "You sign in with Google, so manage your password in your Google account")
    recent = recent_failures(user.username)
    if not password_matches(data.current_password, user.password_hash):
        failures[user.username] = recent + [time.time()]
        raise HTTPException(400, "Current password is wrong")
    user.password_hash = hash_password(data.new_password)
    db.commit()
    return session_for(user)  # new token; other devices are logged out


codes: dict[str, dict] = {}  # email -> current OTP (cleared on server restart)
requests_log: dict[str, list[float]] = {}


def email_ready() -> bool:
    brevo = os.getenv("BREVO_API_KEY") and os.getenv("SENDER_EMAIL")
    return bool(brevo or (os.getenv("SMTP_EMAIL") and os.getenv("SMTP_PASSWORD")))


def send_otp(email: str, otp: str):
    subject = "Your password reset code"
    body = f"Your Job Application Tracker code is {otp}. It expires in 10 minutes."
    if key := os.getenv("BREVO_API_KEY"):  # HTTPS API, works where SMTP ports are blocked
        requests.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": key},
            json={"sender": {"name": "Job Application Tracker", "email": os.getenv("SENDER_EMAIL")},
                  "to": [{"email": email}], "subject": subject, "textContent": body},
            timeout=20,
        ).raise_for_status()
        return
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = os.getenv("SMTP_EMAIL")
    message["To"] = email
    message.set_content(body)
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20) as server:
        server.login(os.getenv("SMTP_EMAIL"), os.getenv("SMTP_PASSWORD"))
        server.send_message(message)


@router.post("/forgot")
def forgot(data: Forgot, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if not email_ready():
        raise HTTPException(503, "Email sending is not configured")
    email = data.email.strip().lower()
    recent = [t for t in requests_log.get(email, []) if time.time() - t < 3600]
    if len(recent) >= 5 or (recent and time.time() - recent[-1] < 60):
        raise HTTPException(429, "Please wait before asking for another code")
    requests_log[email] = recent + [time.time()]
    if db.scalar(select(User).where(User.email == email)):
        otp = f"{secrets.randbelow(10**6):06d}"
        codes[email] = {"hash": hash_password(otp), "expires": time.time() + 600, "tries": 0}
        tasks.add_task(send_otp, email, otp)
    # Same answer either way, so nobody can check which emails are registered.
    return {"message": "If that email is registered, a code is on its way"}


@router.post("/reset")
def reset(data: Reset, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    code = codes.get(email)
    if not code or time.time() > code["expires"] or code["tries"] >= 5:
        raise HTTPException(400, "Code is invalid or expired")
    code["tries"] += 1
    user = db.scalar(select(User).where(User.email == email))
    if not user or not password_matches(data.otp, code["hash"]):
        raise HTTPException(400, "Code is invalid or expired")
    user.password_hash = hash_password(data.password)
    db.commit()
    codes.pop(email)
    failures.pop(user.username, None)
    return session_for(user)


@router.post("/google")
def google_login(data: GoogleLogin, db: Session = Depends(get_db)):
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(503, "Google sign-in is not configured")
    try:
        info = id_token.verify_oauth2_token(data.credential, google_requests.Request(), GOOGLE_CLIENT_ID)
    except ValueError:
        raise HTTPException(401, "Google sign-in failed")
    user = db.scalar(select(User).where(User.google_sub == info["sub"]))
    if not user:
        user = add_user(db, User(name=info.get("name", "Google user")[:100], google_sub=info["sub"]))
    return session_for(user)
