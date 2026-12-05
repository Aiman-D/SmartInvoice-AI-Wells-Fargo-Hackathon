import os
import sys
from pathlib import Path
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1] / "src" / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["ENVIRONMENT"] = "test"
os.environ["MOCK_MODE"] = "true"
os.environ["AI_PROVIDER"] = "mock"
os.environ["EMAIL_PROVIDER"] = "mock"
os.environ["EMAIL_LIVE_ENABLED"] = "false"
os.environ["ALLOW_DEMO_ROLE_SWITCH"] = "true"
os.environ["JWT_SECRET"] = "pytest-offline-secret"
os.environ["RATE_LIMIT_ENABLED"] = "false"  # test_hardening.py turns it on explicitly


@pytest.fixture()
def client(tmp_path):
    """Provides a FastAPI TestClient backed by an isolated temporary SQLite database."""
    from app.core.config import settings
    from app.services.db import init_db
    from fastapi.testclient import TestClient
    from app.main import app

    db_file = tmp_path / "test_app.db"
    settings.SQLITE_DB_PATH = str(db_file)
    settings.MOCK_MODE = True
    settings.AI_PROVIDER = "mock"
    settings.EMAIL_PROVIDER = "mock"
    settings.EMAIL_LIVE_ENABLED = False
    settings.EMAIL_FROM_ADDRESS = ""
    settings.EMAIL_SMTP_HOST = ""
    settings.EMAIL_SMTP_USERNAME = ""
    settings.EMAIL_SMTP_PASSWORD = ""
    settings.RESEND_API_KEY = ""
    settings.EMAIL_RECIPIENTS_REVIEWERS = ""
    settings.EMAIL_RECIPIENTS_APPROVERS = ""
    settings.EMAIL_RECIPIENTS_DISCREPANCY = ""
    settings.EMAIL_RECIPIENTS_FINANCE = ""
    settings.EMAIL_RECIPIENTS_OPS = ""
    settings.EMAIL_RECIPIENTS_VENDOR_LIAISON = ""
    settings.EMAIL_TEST_RECIPIENT = ""
    settings.EMAIL_NOTIFY_HUMAN_REVIEW = True
    settings.EMAIL_NOTIFY_DISCREPANCY = True
    settings.EMAIL_NOTIFY_AUTHORISED_PAYMENT = True
    settings.EMAIL_NOTIFY_PROCESSING_FAILED = True
    settings.EMAIL_NOTIFY_REVIEW_DRAFT = True
    settings.ALLOW_DEMO_ROLE_SWITCH = True
    settings.ENABLE_AUTH = True
    settings.ENABLE_RBAC = True
    init_db()
    from app.services.store import store
    store._ensure_seeded()

    with TestClient(app) as tc:
        yield tc
