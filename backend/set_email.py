"""Add an email to an account created before emails existed: python set_email.py username you@example.com"""
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import engine
from auth import User

if len(sys.argv) != 3:
    sys.exit(__doc__)
with Session(engine) as db:
    user = db.scalar(select(User).where(User.username == sys.argv[1].lower()))
    if not user:
        sys.exit("No such username")
    user.email = sys.argv[2].strip().lower()
    db.commit()
print("Email saved.")
