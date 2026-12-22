# Architecture — AI Communication Coach

This document describes the production architecture, request lifecycle, failure handling, and security boundaries of **AI Communication Coach**.

## High-Level Architecture

```mermaid
flowchart LR
    U["User Browser"] -->|"HTTPS (SPA Routes)"| V["Vercel Static Hosting\n(React 19 + Vite)"]
    U -->|"HTTPS REST + JWT Bearer\n(VITE_API_URL)"| API["FastAPI Backend\n(Uvicorn on $PORT)"]
    API -->|"SQLAlchemy Pool\n(pool_pre_ping, recycle=300)"| DB[("PostgreSQL (Production)\nSQLite Fallback (Local)")]
    API -->|"HTTPS REST\n(timeout=12s, 1 retry)"| G["Google Gemini API"]
    API -->|"/health (SELECT 1)\n/health/live"| MON["Host Health Checks"]
```

## Components

### 1. Frontend (`frontend/`)
- Built as a static Single Page Application with React 19, Vite 8, React Router 7, and Tailwind CSS.
- Deployed on **Vercel** with SPA rewrites (`frontend/vercel.json` and root `vercel.json`) so client routes (`/login`, `/register`, `/dashboard`, `/interview`, `/voice-interview`, `/resume-interview`, `/mock-interview`, `/history`) resolve to `index.html`.
- All HTTP requests go through a single Axios client in `src/services/api.js`:
  - **Environment isolation:** Reads `import.meta.env.VITE_API_URL` (trimmed, trailing slash removed, placeholder URLs rejected). Only falls back to `http://localhost:8000` when `import.meta.env.DEV === true`. Production builds without `VITE_API_URL` fail explicitly with `ERR_API_UNCONFIGURED` rather than calling `localhost:8000`.
  - **Timeouts & bounded retry:** `45s` request timeout; safe idempotent methods (`GET`, `HEAD`, `OPTIONS`) retry up to 2 times with exponential backoff (`1.5s`, `3s`) on transient network/timeout/`502`/`503`/`504` errors. No artificial keep-alive polling is used.
  - **Auth lifecycle:** Attaches `Authorization: Bearer <token>` on every request; `AuthContext.login()` awaits `/auth/profile` before navigating to `/dashboard`; clears tokens only on `401`/`403` responses.
  - **Status banner:** `ApiStatusBanner.jsx` checks the real `/health` endpoint on mount, on manual retry, and on browser `online`/`offline` events.

### 2. Backend (`backend/`)
- **FastAPI** application (`app/main.py`) served by **Uvicorn** bound to `0.0.0.0:$PORT` with `--timeout-keep-alive 75` to match cloud load balancer idle timeouts.
- **CORS:** Explicit allow-list (never `*` with credentials) merging `DEFAULT_ALLOWED_ORIGINS` and comma-separated `ALLOWED_ORIGINS` (whitespace and trailing slashes stripped).
- **Non-blocking uploads:** `/resume/upload` and `/advanced/resume/upload` enforce a streamed `5 MB` read cap and execute blocking PDF/DOCX parsing, Gemini HTTP calls, and DB writes via `starlette.concurrency.run_in_threadpool` so the event loop stays responsive.
- **Health endpoints:**
  - `GET /health`: Executes `SELECT 1` against the active database engine. Returns HTTP `200` with `status`, `database`, `db_engine`, `db_latency_ms`, `gemini_configured`, `environment`, and `uptime_seconds`, or HTTP `503` if the database is unreachable. Never leaks credentials or hostnames.
  - `GET /health/live`: Lightweight process liveness check returning uptime.
- **Global exception handler:** Logs server-side errors and returns a clean JSON `500` response without leaking stack traces.

### 3. Database Layer (`backend/app/database/session.py`)
- Normalizes legacy `postgres://` URLs to `postgresql://` for SQLAlchemy 2.0.
- Uses `pool_pre_ping=True`, `pool_recycle=300`, `pool_size=5`, `max_overflow=5`, and `connect_timeout=5` for PostgreSQL stability behind cloud poolers.
- Redacts credentials from all connection warning logs.
- Automatically falls back to local SQLite (`aicoach.db`) if the primary database is unreachable at startup so local dev can continue; production deployments should monitor `db_engine == "postgresql"` on `/health`.

### 4. AI Integration (`backend/app/services/gemini_service.py`)
- Calls the Google Gemini REST API using `urllib` with:
  - Configurable `GEMINI_MODEL` (default: `gemini-1.5-flash`).
  - `12s` timeout per attempt and 1 bounded retry on transient `429`/`5xx`/network errors.
  - Safe error logging that never prints request URLs (which carry the API key query parameter).
  - Structured local fallback responses when `GEMINI_API_KEY` is missing or the API is temporarily unavailable, keeping endpoints functional.

### 5. Data Models (`backend/app/models/`)
- `User` — account credentials (`bcrypt` hash), education, skill level, target role.
- `InterviewQuestion` — generated practice prompts by category.
- `PracticeSession` — text/voice/mock answer evaluations and JSON feedback.
- `Resume` — uploaded resume filename, flattened extracted skills/projects, generated questions.
- `MockInterviewHistory` — completed mock interview summaries, category scores, and JSON report payloads.

## Security Boundaries
- Secrets (`SECRET_KEY`, `DATABASE_URL`, `GEMINI_API_KEY`) live exclusively in environment variables; `.env` files are gitignored.
- Only `.env.example` templates with placeholder values are committed.
- Passwords are hashed with `bcrypt` and verified with `bcrypt.checkpw`.
- Protected routes enforce JWT validation and scope all DB queries by `current_user.id`.
- CORS uses an explicit origin allow-list when `allow_credentials=True`.
