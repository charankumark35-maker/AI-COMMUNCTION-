from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.database.session import engine, Base, check_db_health, db_mode
from app.routes import auth, interview, analysis, advanced, voice, resume, mock_interview, history, dashboard
from app.config import settings
import logging
import time

# ── Logging ───────────────────────────────────────────────────────────────────
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
STARTED_AT = time.monotonic()

# ── Database ──────────────────────────────────────────────────────────────────
# Import all models so SQLAlchemy registers them before create_all()
import app.models  # noqa: F401
Base.metadata.create_all(bind=engine)
logger.info(
    f"Startup complete | env={settings.ENVIRONMENT} | db={db_mode} | "
    f"gemini_configured={bool(settings.GEMINI_API_KEY)}"
)

# ── App ───────────────────────────────────────────────────────────────────────
app = FastAPI(
    title="AI Communication Coach API",
    description=(
        "Full-stack AI platform that helps students and job seekers improve "
        "communication skills, interview skills, grammar, vocabulary, and confidence."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# ── CORS ──────────────────────────────────────────────────────────────────────
# Explicit allow-list (never use "*" with allow_credentials=True).
# Always allow local dev origins plus the deployed Vercel frontend; merge any
# extra comma-separated origins from ALLOWED_ORIGINS (trailing slashes stripped).
DEFAULT_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://ai-communction.vercel.app",
    "https://ai-communction-rebuqiwls-ai-tools4.vercel.app",
]

env_origins = [
    origin.strip().rstrip("/")
    for origin in (settings.ALLOWED_ORIGINS or "").split(",")
    if origin.strip()
]

allowed_origins = list(dict.fromkeys([*DEFAULT_ALLOWED_ORIGINS, *env_origins]))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Global Exception Handler ──────────────────────────────────────────────────
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled error on {request.method} {request.url}: {exc}")
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(auth.router)
app.include_router(interview.router)
app.include_router(analysis.router)
app.include_router(advanced.router)
app.include_router(voice.router)
app.include_router(resume.router)
app.include_router(mock_interview.router)
app.include_router(history.router)
app.include_router(dashboard.router)

# ── Health Endpoints ──────────────────────────────────────────────────────────
@app.get("/", tags=["Root"])
def read_root():
    return {"message": "AI Communication Coach API is running", "version": "1.0.0"}

@app.get("/health/live", tags=["Health"])
def liveness_check():
    """Lightweight liveness probe confirming the FastAPI process is running."""
    return {
        "status": "alive",
        "uptime_seconds": round(time.monotonic() - STARTED_AT, 1),
    }

@app.get("/health", tags=["Health"])
def health_check():
    """
    Real readiness health check: executes SELECT 1 against the active database
    and returns 503 Service Unavailable if the database is unreachable.
    Never exposes credentials, API keys, or hostnames.
    """
    db_status = check_db_health()
    payload = {
        "status": "healthy" if db_status["ok"] else "unhealthy",
        "database": "connected" if db_status["ok"] else "disconnected",
        "db_engine": db_status["engine"],
        "gemini_configured": bool(settings.GEMINI_API_KEY),
        "environment": settings.ENVIRONMENT,
        "uptime_seconds": round(time.monotonic() - STARTED_AT, 1),
    }
    if db_status.get("latency_ms") is not None:
        payload["db_latency_ms"] = db_status["latency_ms"]
    if not db_status["ok"]:
        return JSONResponse(status_code=503, content=payload)
    return payload
