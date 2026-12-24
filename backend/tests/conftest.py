"""Test setup. Tests run against a SEPARATE database ending in _test,
so they can never touch your real development data."""
import os

from dotenv import dotenv_values
from sqlalchemy.engine import make_url

_dev_url = os.environ.get("DATABASE_URL") or dotenv_values(".env").get("DATABASE_URL")
_url = make_url(_dev_url)
if not _url.database.endswith("_test"):
    _url = _url.set(database=_url.database.replace("_dev", "") + "_test")
os.environ["DATABASE_URL"] = _url.render_as_string(hide_password=False)

import tempfile  # noqa: E402

os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="lostfound_test_uploads_")

import re  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import rate_limit  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.services import email as email_service  # noqa: E402

assert engine.url.database.endswith("_test"), "Refusing to run tests on a non-test database"


@pytest.fixture(scope="session", autouse=True)
def create_tables():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    # The real database gets its categories from the migration; tests insert a few of their own.
    with engine.begin() as conn:
        conn.execute(text(
            "INSERT INTO categories (id, name, parent_id, is_high_risk, is_blocked, is_active, sort_order) VALUES "
            "(1,'Phones & Electronics',NULL,false,false,true,0),(2,'Phone',1,false,false,true,0),"
            "(3,'Keys',NULL,false,false,true,1),(4,'Identity documents & cards',NULL,true,false,true,2),"
            "(5,'Weapons, drugs or dangerous items',NULL,false,true,true,3)"
        ))
    yield
    Base.metadata.drop_all(engine)


@pytest.fixture(autouse=True)
def clean_state():
    rate_limit.reset()
    with engine.begin() as conn:
        conn.execute(text("TRUNCATE users, auth_tokens, refresh_tokens, items, audit_logs, organizations, platform_settings CASCADE"))


@pytest.fixture(autouse=True)
def emails(monkeypatch):
    """Captures emails instead of printing them."""
    from app.config import settings
    monkeypatch.setattr(settings, "email_notifications_enabled", True)
    monkeypatch.setattr(settings, "require_email_verification", True)
    sent: list[dict] = []
    monkeypatch.setattr(
        email_service, "send_email", lambda to, subject, body: sent.append({"to": to, "subject": subject, "body": body})
    )
    return sent


@pytest.fixture
def client():
    # The header is what our real frontend sends (CSRF defence).
    with TestClient(app, headers={"X-Requested-With": "fetch"}) as c:
        yield c


def token_from(email: dict) -> str:
    return re.search(r"token=([\w-]+)", email["body"]).group(1)


PASSWORD = "correct-horse-battery"


def register(client, email="ann@example.com", name="Ann", password=PASSWORD):
    return client.post(
        "/auth/register",
        json={"display_name": name, "email": email, "password": password, "age_confirmed": True},
    )


def login(client, email="ann@example.com", password=PASSWORD):
    return client.post("/auth/login", json={"email": email, "password": password})


def use_only_refresh_cookie(client, value):
    """Make the client send exactly one refresh_token cookie with this value."""
    client.cookies.clear()
    client.cookies.set("refresh_token", value)
