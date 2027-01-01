# Job Application Tracker

Needs Python 3.10+ and Node.js 18+.

## Structure
```
job application tracker/
  backend/   app.py  seed.py  test_app.py  requirements.txt
  frontend/  index.html  package.json  vite.config.js  src/{main.jsx, App.jsx, styles.css}
  .gitignore  README.md
```
React (port 5173) calls the FastAPI REST API (port 8000), which stores data in SQLite.

## Backend (PowerShell, terminal 1)
```powershell
cd "C:\Users\aadar\job application tracker\backend"
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env   # first time only
uvicorn app:app --reload --env-file .env
```
If activation is blocked, run `Set-ExecutionPolicy -Scope Process RemoteSigned` first.

## Frontend (terminal 2)
```powershell
cd "C:\Users\aadar\job application tracker\frontend"
npm install
npm run dev
```
Open http://localhost:5173.

## Login
Create an account with a username and password (8+ characters). Each person sees only their own applications. Records saved before login existed go to the first account created.

### Forgot password (email OTP)
1. Turn on 2-Step Verification for the Gmail account that will send codes.
2. Create an App Password in that Google account's security settings.
3. Add `SMTP_EMAIL=...` and `SMTP_PASSWORD=...` (the App Password, no spaces) to `backend\.env`, then restart the backend. Set these on your host too; some hosts block SMTP ports.

For an account made before emails were required: `python set_email.py your_username you@example.com`

### Google sign-in
1. In Google Cloud Console, create a project and set up the OAuth consent screen.
2. Under Credentials, create an OAuth client ID of type Web application.
3. Add `http://localhost` and `http://localhost:5173` as Authorized JavaScript origins.
4. Put the client ID in `backend\.env` as `GOOGLE_CLIENT_ID=...` and restart the backend.

### Deploying
1. **Database:** create a free Postgres database (for example at Neon) and set `DATABASE_URL` on the backend to its connection string. Tables are created automatically. Your laptop's SQLite data is not copied across.
2. **Email:** create a Brevo account, verify a sender address, create an API key, then set `BREVO_API_KEY` and `SENDER_EMAIL`. If Brevo rejects your server as an unauthorised IP, check Security > Authorised IPs.
3. **Backend:** build `pip install -r requirements.txt`, start `uvicorn app:app --host 0.0.0.0 --port $PORT` (one worker, because OTPs are kept in memory). Also set `SECRET_KEY`, `GOOGLE_CLIENT_ID` and `FRONTEND_ORIGINS` (your frontend URL, no trailing slash).
4. **Frontend:** set `VITE_API_URL=https://your-backend/api`, build with `npm run build`, publish `dist`.
5. Add your frontend URL to the Google Authorized JavaScript origins.

## Optional extras (in backend, venv active)
- Sample records: `python seed.py your_username`
- Tests: `pytest`

## Data and backup
Data is in `backend\applications.db`, created on first start. To back it up, stop the backend and copy that file.

## Check end to end
1. Add an application, then refresh the page. It should still be there.
2. Choose "Other" for platform and status, and save custom values.
3. Change a status and watch the summary cards update.
4. Search, then combine the date and platform filters, then Clear all.
5. Edit a record, then delete it.
6. Restart the backend and confirm the remaining data is there.
