from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base
from urllib.parse import urlparse
from app.config import settings
import logging
import time

logger = logging.getLogger(__name__)


def _normalize_db_url(url: str) -> str:
    """Normalize legacy postgres:// URLs for SQLAlchemy 2.0 compatibility."""
    cleaned = (url or "").strip()
    if cleaned.startswith("postgres://"):
        cleaned = "postgresql://" + cleaned[len("postgres://"):]
    return cleaned or "sqlite:///./aicoach.db"


def _sanitize_db_url(url: str) -> str:
    """Return a log-safe database URL without credentials."""
    try:
        parsed = urlparse(url)
        if parsed.scheme.startswith("sqlite"):
            return url
        host = parsed.hostname or "unknown-host"
        port = f":{parsed.port}" if parsed.port else ""
        return f"{parsed.scheme}://{host}{port}{parsed.path}"
    except Exception:
        return "<redacted-db-url>"


def build_engine(url: str):
    if url.startswith("sqlite"):
        return create_engine(url, connect_args={"check_same_thread": False})
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=5,
        max_overflow=5,
        connect_args={"connect_timeout": 5},
    )


db_url = _normalize_db_url(settings.DATABASE_URL)
db_mode = "sqlite" if db_url.startswith("sqlite") else "postgresql"
db_fallback_reason = None

try:
    engine = build_engine(db_url)
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
except Exception as e:
    db_fallback_reason = type(e).__name__
    logger.warning(
        f"Primary DB connection ({_sanitize_db_url(db_url)}) failed ({db_fallback_reason}). "
        "Falling back to SQLite database."
    )
    db_url = "sqlite:///./aicoach.db"
    db_mode = "sqlite_fallback"
    engine = build_engine(db_url)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def check_db_health() -> dict:
    """Execute a real SELECT 1 query against the active database engine."""
    start = time.monotonic()
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        latency_ms = round((time.monotonic() - start) * 1000, 1)
        return {
            "ok": True,
            "engine": db_mode,
            "latency_ms": latency_ms,
        }
    except Exception as e:
        logger.error(f"Database health check failed: {type(e).__name__}")
        return {
            "ok": False,
            "engine": db_mode,
            "error": "Database unreachable",
        }


def get_db():
    """Dependency to get the database session"""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
