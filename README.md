# AI Communication Coach

A full-stack AI coaching platform that helps students and job seekers improve communication skills, interview readiness, grammar, vocabulary, fluency, and confidence using Google Gemini AI.

## Features

- **Authentication & User Profile** — JWT-based registration, login, and protected routes.
- **Text Practice Interview** — AI-generated HR, Technical, and Communication questions with scoring and feedback.
- **Voice Interview Simulation** — Speech-to-text recording with fluency, pronunciation, pace, filler word, and confidence analysis.
- **Resume Review & Personalized Questions** — PDF and DOCX upload with skill extraction, resume quality score, skill gap analysis, and tailored interview questions.
- **AI Mock Interview System** — Multi-question HR, Technical, Resume-Based, and Project mock interviews with per-answer evaluation and a final performance report.
- **Dashboard & Interview History** — Aggregated analytics, progress tracking, recent activity feed, AI insights, filtering, and record management.
- **Production Resilience** — Real database-backed `/health` readiness check, bounded retry with exponential backoff for transient errors, explicit CORS allow-list, and environment-aware API error handling.

## Technology Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS, React Router, Axios, Recharts, Lucide Icons
- **Backend:** FastAPI, Uvicorn, SQLAlchemy 2, Pydantic v2, PyJWT, bcrypt, pypdf
- **Database:** PostgreSQL (production recommended) with automatic local SQLite fallback
- **AI Engine:** Google Gemini REST API (configurable model, with structured local fallback when `GEMINI_API_KEY` is absent or unavailable)
- **Hosting:** Frontend on Vercel · Backend as a standalone FastAPI service (Render, Railway, or Docker)

## Project Structure

```text
AI-Communication-Coach/
├── frontend/                  # React + Vite SPA
│   ├── src/
│   │   ├── components/        # Navbar, Footer, ApiStatusBanner, ProtectedRoute, DemoModal
│   │   ├── context/           # AuthContext
│   │   ├── pages/             # Home, Login, Register, Dashboard, Interview, Voice, Resume, Mock, History
│   │   └── services/          # api.js (Axios + retry + health), auth.js
│   ├── .env.example
│   └── vercel.json            # SPA rewrite rules (when Root Directory = frontend)
├── backend/                   # FastAPI REST API
│   ├── app/
│   │   ├── database/          # SQLAlchemy engine, pooling, check_db_health()
│   │   ├── models/            # User, InterviewQuestion, PracticeSession, Resume, MockInterviewHistory
│   │   ├── schemas/           # Pydantic request/response models
│   │   ├── routes/            # auth, interview, analysis, voice, resume, mock_interview, history, dashboard, advanced
│   │   ├── services/          # auth, gemini_service, interview, resume
│   │   ├── config.py          # Environment settings
│   │   └── main.py            # FastAPI app, CORS, /health, /health/live
│   ├── .env.example
│   ├── Dockerfile
│   ├── Procfile
│   ├── render.yaml
│   └── requirements.txt
├── ARCHITECTURE.md
└── vercel.json                # Root Vercel fallback config
```

## Local Development Setup

### 1. Clone the repository

```bash
git clone https://github.com/charankumark35-maker/AI-COMMUNCTION-.git
cd AI-COMMUNCTION-
```

### 2. Backend setup

```bash
cd backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS / Linux:
# source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env with your local values (never commit .env)
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

API docs will be available at `http://localhost:8000/docs` and health check at `http://localhost:8000/health`.

### 3. Frontend setup

```bash
cd ../frontend
npm install
cp .env.example .env
npm run dev
```

Frontend will be available at `http://localhost:5173`.

## Environment Variables

### Backend (`backend/.env` or hosting dashboard)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Recommended | PostgreSQL connection URL in production (defaults to `sqlite:///./aicoach.db` locally) |
| `SECRET_KEY` | Yes | Strong random secret used to sign JWT tokens (e.g., `openssl rand -hex 32`) |
| `ALGORITHM` | No | JWT signing algorithm (default: `HS256`) |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | Token lifetime in minutes (default: `30`) |
| `ALLOWED_ORIGINS` | Yes (prod) | Comma-separated frontend origins allowed by CORS (no trailing slashes) |
| `GEMINI_API_KEY` | Yes (for live AI) | Google Gemini API key (without it, structured local fallback logic is used) |
| `GEMINI_MODEL` | No | Gemini model name (default: `gemini-1.5-flash`) |
| `ENVIRONMENT` | No | `development` or `production` |

### Frontend (`frontend/.env` or Vercel Environment Variables)

| Variable | Required | Description |
|---|---|---|
| `VITE_API_URL` | Yes (prod) | Deployed FastAPI backend base URL, e.g. `https://<your-backend>.onrender.com` (no trailing slash). Defaults to `http://localhost:8000` only in local dev. |

## Core API Endpoints

| Group | Method | Path | Auth | Purpose |
|---|---|---|---|---|
| Health | `GET` | `/` | No | Service metadata |
| Health | `GET` | `/health` | No | Readiness probe (`SELECT 1` DB check; `200` healthy / `503` unhealthy) |
| Health | `GET` | `/health/live` | No | Process liveness probe |
| Auth | `POST` | `/auth/register` | No | Register a new user |
| Auth | `POST` | `/auth/login` | No | Authenticate and issue JWT Bearer token |
| Auth | `GET` | `/auth/profile` | Yes | Return current authenticated user |
| Interview | `POST` | `/interview/generate-question` | Yes | Generate tailored interview question |
| Analysis | `POST` | `/analysis/analyze-answer` | Yes | Evaluate text answer and save session |
| Analysis | `GET` | `/analysis/stats` | Yes | Aggregate practice session scores |
| Voice | `POST` | `/voice/analyze` | Yes | Analyze voice transcript (fluency, pace, fillers, confidence) |
| Resume | `POST` | `/resume/upload` | Yes | Upload `.pdf`/`.docx` (max 5 MB), extract text, run AI analysis |
| Resume | `POST` | `/resume/analyze` | Yes | Analyze resume text and generate questions |
| Mock | `POST` | `/mock-interview/start` | Yes | Start multi-question mock interview |
| Mock | `POST` | `/mock-interview/submit-answer` | Yes | Evaluate answer and get next question |
| Mock | `POST` | `/mock-interview/finish` | Yes | Generate and store final report |
| History | `GET` | `/interview/history` | Yes | List mock interview history (`?type=`) |
| History | `GET` | `/interview/history/{id}` | Yes | Fetch interview report details |
| History | `DELETE` | `/interview/history/{id}` | Yes | Delete an interview record |
| History | `GET` | `/interview/performance` | Yes | Aggregated interview performance metrics |
| Dashboard | `GET` | `/dashboard/analytics` | Yes | Composite dashboard analytics |
| Dashboard | `GET` | `/dashboard/recent-activity` | Yes | Combined chronological activity feed |
| Dashboard | `GET` | `/dashboard/insights` | Yes | AI-powered coaching insights |

*(Legacy aliases under `/advanced/*`, `/history*`, `/mock-interview/evaluate-answer`, and `/mock-interview/report` remain supported.)*

## Production Deployment

> **Important:** Vercel hosts the React/Vite static frontend only — it does **not** run a persistent Uvicorn server on port `8000`. Deploy `backend/` separately on a Python/Docker host (Render, Railway, Fly.io, etc.).

### 1. Deploy Backend (Render)
1. Create a **New → Web Service** from this repository.
2. Set **Root Directory:** `backend`.
3. **Build Command:** `pip install -r requirements.txt`
4. **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT --timeout-keep-alive 75`
5. **Health Check Path:** `/health`
6. **Plan:** `Free` sleeps after 15 minutes of inactivity (causing cold starts). Use `Starter` (paid) for always-on production uptime.
7. Set all required backend environment variables (`DATABASE_URL`, `SECRET_KEY`, `ALLOWED_ORIGINS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ENVIRONMENT=production`).
8. Verify `https://<your-backend>/health` returns HTTP `200` with `"database": "connected"`.

### 2. Deploy & Connect Frontend (Vercel)
1. Open the Vercel project → **Settings → Build and Deployment**:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
2. Open **Settings → Environment Variables** and add:
   - `VITE_API_URL` = `https://<your-backend>` *(no trailing slash)*
3. Trigger a **Redeploy** so Vite injects `VITE_API_URL` into the production build.
4. Confirm `https://<your-vercel-domain>/login` shows **Backend Connected**.

## Testing

```bash
# Backend test suites (from backend/ with venv activated)
python test_all_features.py
python test_mock_interview.py
python test_resume_feature.py
python test_history_feature.py

# Frontend lint & production build (from frontend/)
npm run lint
npm run build
```
