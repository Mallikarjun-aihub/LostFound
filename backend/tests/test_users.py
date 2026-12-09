from sqlalchemy import select

from app.database import SessionLocal
from app.models import User
from tests.conftest import PASSWORD, login, register


def _signed_in(client, emails):
    register(client)
    login(client)


def test_update_profile(client, emails):
    _signed_in(client, emails)
    r = client.patch("/users/me", json={"display_name": "  Ann B  ", "preferred_timezone": "Asia/Kolkata"})
    assert r.status_code == 200
    assert r.json()["display_name"] == "Ann B" and r.json()["preferred_timezone"] == "Asia/Kolkata"


def test_update_profile_rejects_bad_timezone(client, emails):
    _signed_in(client, emails)
    assert client.patch("/users/me", json={"preferred_timezone": "Mars/Base"}).status_code == 422


def test_cannot_make_yourself_admin(client, emails):
    _signed_in(client, emails)
    client.patch("/users/me", json={"role": "admin", "email": "x@y.co", "account_status": "active"})
    with SessionLocal() as db:
        user = db.scalar(select(User))
        assert user.role == "user" and user.email == "ann@example.com"


def test_change_password_needs_current_password(client, emails):
    _signed_in(client, emails)
    bad = client.post("/users/me/password", json={"current_password": "wrong-wrong-1", "new_password": "another-long-password"})
    assert bad.status_code == 403
    ok = client.post("/users/me/password", json={"current_password": PASSWORD, "new_password": "another-long-password"})
    assert ok.status_code == 200
    assert client.get("/users/me").status_code == 401  # signed out everywhere
    assert login(client, password="another-long-password").status_code == 200


def test_deactivate_account(client, emails):
    _signed_in(client, emails)
    assert client.request("DELETE", "/users/me", json={"password": "wrong-wrong-1"}).status_code == 403
    assert client.request("DELETE", "/users/me", json={"password": PASSWORD}).status_code == 204
    assert client.get("/users/me").status_code == 401
    assert login(client).status_code == 403
