import os
import tempfile

# Use a throwaway database so tests never touch your real data.
os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"

from fastapi.testclient import TestClient

from app import app

client = TestClient(app)
URL = "/api/applications"


def login(username):
    res = client.post("/api/register", json={"username": username, "email": f"{username}@example.com", "password": "test-pass-123"})
    return {"Authorization": f"Bearer {res.json()['token']}"}


client.headers.update(login("owner"))
DATA = {"company_name": " Acme ", "job_role": "AI Intern", "platform": "LinkedIn",
        "status": "Applied", "applied_date": "2026-01-10"}


def test_crud():
    created = client.post(URL, json=DATA)
    assert created.status_code == 201
    assert created.json()["company_name"] == "Acme"
    one = f"{URL}/{created.json()['id']}"
    assert client.put(one, json={**DATA, "status": "Selected"}).json()["status"] == "Selected"
    assert client.delete(one).status_code == 204
    assert client.get(one).status_code == 404


def test_users_only_see_their_own():
    mine = client.post(URL, json={**DATA, "company_name": "Private"}).json()
    friend = login("friend")
    assert client.get(URL, headers=friend).json() == []
    assert client.delete(f"{URL}/{mine['id']}", headers=friend).status_code == 404
    assert client.get(URL, headers={"Authorization": ""}).status_code == 401
    client.delete(f"{URL}/{mine['id']}")


def test_validation():
    assert client.post(URL, json={**DATA, "company_name": "  "}).status_code == 422
    assert client.post(URL, json={**DATA, "platform": "Other"}).status_code == 422


def test_combined_filters():
    client.post(URL, json=DATA)
    client.post(URL, json={**DATA, "company_name": "Beta", "platform": "Naukri"})
    rows = client.get(URL, params={"search": "ac", "platform": "LinkedIn",
                                   "status": "Applied", "applied_date": "2026-01-10"}).json()
    assert [r["company_name"] for r in rows] == ["Acme"]
    assert client.get(URL, params={"search": "ac", "platform": "Naukri"}).json() == []
