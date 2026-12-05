import secrets
import warnings
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_REPO_ROOT = _BACKEND_DIR.parents[2] if len(_BACKEND_DIR.parents) >= 3 else _BACKEND_DIR


def _default_samples_zip() -> str:
    """First existing organiser data zip (repo checkout, then the Docker image); else the repo path."""
    rel = Path("docs") / "Data and FAQs" / "data.zip"
    for cand in (_REPO_ROOT / rel, Path("/app") / rel):
        if cand.exists():
            return str(cand)
    return str(_REPO_ROOT / rel)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_REPO_ROOT / ".env"), str(_BACKEND_DIR / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "SmartInvoice AI"
    ENVIRONMENT: str = "development"
    MOCK_MODE: bool = False
    SQLITE_DB_PATH: str = str(_BACKEND_DIR / "data" / "app.db")
    STATIC_DIR: str = ""

    # Modular Feature Flags
    ENABLE_AUTH: bool = True
    ENABLE_RBAC: bool = True
    ENABLE_RAG: bool = True
    ENABLE_LIVE_FEED: bool = True
    ENABLE_AGENTS: bool = True
    ENABLE_MULTIMODAL: bool = True
    ENABLE_GUARDRAILS: bool = True

    ALLOW_DEMO_ROLE_SWITCH: bool = True

    JWT_SECRET: str = "change-me-to-a-random-secret"
    JWT_EXPIRE_MINUTES: int = 720
    # BetterAuth credential service (code/src/auth). Empty = passwords are checked in this app (used by tests).
    AUTH_SERVICE_URL: str = ""

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000"
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_AUTH_PER_MIN: int = 10  # login/register attempts per client IP
    RATE_LIMIT_AI_PER_MIN: int = 60  # AI, agent, RAG and batch-scoring calls per client IP
    AI_PROVIDER: str = "auto"  # auto | gemini | groq | openai | ollama | mock

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"

    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"

    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"  # open-weight (Apache-2.0)
    GROQ_VISION_MODEL: str = "qwen/qwen3.8-27b"  # open-weight vision model for the invoice vision reader

    # UC05 SmartInvoice
    SAMPLES_ZIP: str = _default_samples_zip()
    CONFIDENCE_THRESHOLD: float = 0.85
    INVOICE_USE_AI: bool = True
    INVOICE_WORKERS: int = 4  # threads per background job (bench / batch scoring)

    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "qwen3-coder"

    def model_post_init(self, __context) -> None:
        if self.ENVIRONMENT.lower() == "production" and self.JWT_SECRET == "change-me-to-a-random-secret":
            warnings.warn("Default JWT_SECRET detected in production; generating ephemeral random secret.", RuntimeWarning)
            self.JWT_SECRET = secrets.token_urlsafe(32)

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def active_ai_provider(self) -> str:
        if self.MOCK_MODE or self.AI_PROVIDER.lower() == "mock":
            return "mock"
        if self.AI_PROVIDER.lower() in {"gemini", "openai", "groq", "ollama"}:
            return self.AI_PROVIDER.lower()
        # Open-source first (UC05 requirement 17): open-weight models served by Groq, then hosted fallbacks.
        # For a fully local, offline path set AI_PROVIDER=ollama.
        if self.GROQ_API_KEY:
            return "groq"
        if self.GEMINI_API_KEY:
            return "gemini"
        if self.OPENAI_API_KEY:
            return "openai"
        return "mock"


settings = Settings()
