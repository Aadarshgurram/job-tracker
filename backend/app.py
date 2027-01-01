import os
from datetime import date, datetime
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator
from sqlalchemy import Date, DateTime, String, func, or_, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from auth import User, current_user, router, upgrade_old_database
from database import Base, engine, get_db


class Application(Base):
    __tablename__ = "applications"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(index=True)
    company_name: Mapped[str] = mapped_column(String(100))
    job_role: Mapped[str] = mapped_column(String(100))
    platform: Mapped[str] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(100))
    applied_date: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())


Base.metadata.create_all(engine)
upgrade_old_database()

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class ApplicationIn(BaseModel):
    company_name: Text
    job_role: Text
    platform: Text
    status: Text
    applied_date: date

    @field_validator("platform", "status")
    @classmethod
    def need_custom_value(cls, value):
        if value.lower() == "other":
            raise ValueError("Enter the custom value instead of 'Other'")
        return value


class ApplicationOut(ApplicationIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    updated_at: datetime


app = FastAPI(title="Job Application Tracker")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(router)


def find(db: Session, app_id: int, user: User) -> Application:
    item = db.get(Application, app_id)
    if not item or item.user_id != user.id:
        raise HTTPException(404, "Application not found")
    return item


@app.get("/api/applications", response_model=list[ApplicationOut])
def list_applications(
    search: str = "",
    company: str = "",
    role: str = "",
    platform: str = "",
    status: list[str] = Query(default=[]),
    applied_date: date | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    A = Application
    query = select(A).where(A.user_id == user.id)
    if term := search.strip().lower():
        query = query.where(or_(*[
            func.lower(col).contains(term, autoescape=True)
            for col in (A.company_name, A.job_role, A.platform)
        ]))
    for col, value in ((A.company_name, company), (A.job_role, role), (A.platform, platform)):
        if value:
            query = query.where(col == value)
    if status:
        query = query.where(A.status.in_(status))
    if applied_date:
        query = query.where(A.applied_date == applied_date)
    return db.scalars(query.order_by(A.applied_date.desc(), A.id.desc())).all()


@app.get("/api/summary")
def summary(db: Session = Depends(get_db), user: User = Depends(current_user)):
    query = select(Application.status, func.count()).where(Application.user_id == user.id)
    rows = db.execute(query.group_by(Application.status)).all()
    counts = dict(rows)
    return {
        "total": sum(counts.values()),
        "applied": counts.get("Applied", 0),
        "interviews": counts.get("Interview Call", 0) + counts.get("Interview Scheduled", 0),
        "selected": counts.get("Selected", 0),
        "rejected": counts.get("Rejected", 0),
    }


@app.post("/api/applications", response_model=ApplicationOut, status_code=201)
def create_application(data: ApplicationIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    item = Application(**data.model_dump(), user_id=user.id)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.get("/api/applications/{app_id}", response_model=ApplicationOut)
def get_application(app_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return find(db, app_id, user)


@app.put("/api/applications/{app_id}", response_model=ApplicationOut)
def update_application(app_id: int, data: ApplicationIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    item = find(db, app_id, user)
    for key, value in data.model_dump().items():
        setattr(item, key, value)
    db.commit()
    db.refresh(item)
    return item


@app.delete("/api/applications/{app_id}", status_code=204)
def delete_application(app_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    db.delete(find(db, app_id, user))
    db.commit()
