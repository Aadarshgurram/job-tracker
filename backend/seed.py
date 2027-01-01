"""Optional sample data. Register first, then run: python seed.py your_username"""
import sys
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import Application, engine
from auth import User

SAMPLES = [
    ("Sample Labs", "AI/ML Intern", "LinkedIn", "Applied", 1),
    ("Demo Soft", "Software Developer", "Naukri", "Interview Call", 5),
    ("Example Tech", "Full-Stack Intern", "Internshala", "Rejected", 12),
]

with Session(engine) as db:
    user = db.scalar(select(User).where(User.email == (sys.argv[1:] or [""])[0].lower()))
    if not user:
        sys.exit("Usage: python seed.py your_username (register in the app first)")
    for company, role, platform, status, days in SAMPLES:
        db.add(Application(user_id=user.id, company_name=company, job_role=role, platform=platform,
                           status=status, applied_date=date.today() - timedelta(days=days)))
    db.commit()
print("Added sample records.")
