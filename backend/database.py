import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session

DB_URL = os.getenv("DATABASE_URL", f"sqlite:///{Path(__file__).parent / 'applications.db'}")
# Hosts give postgres:// or postgresql:// links; tell SQLAlchemy to use the psycopg driver.
for prefix in ("postgres://", "postgresql://"):
    if DB_URL.startswith(prefix):
        DB_URL = "postgresql+psycopg://" + DB_URL[len(prefix):]

options = {"connect_args": {"check_same_thread": False}} if DB_URL.startswith("sqlite") else {"pool_pre_ping": True}
engine = create_engine(DB_URL, **options)


class Base(DeclarativeBase):
    pass


def get_db():
    with Session(engine) as db:
        yield db
