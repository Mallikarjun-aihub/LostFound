from datetime import timedelta

from sqlalchemy import select, update

from app.database import SessionLocal
from app.models import AuthToken, RefreshToken, User
from app.security import now_utc
from tests.conftest import PASSWORD, login, register, token_from, use_only_refresh_cookie


def test_register_creates_unverified_user_and_sends_email(client, emails):
    r = register(client)
    assert r.status_code == 201
    with SessionLocal() as db:
        user = db.scalar(select(User))
        assert user.email == "ann@example.com"
        assert user.email_verified_at is None
        assert user.password_hash != PASSWORD and user.password_hash.startswith("$argon2")
    assert len(emails) == 1 and "verify-email?token=" in emails[0]["body"]


def test_register_duplicate_email_looks_identical_and_creates_no_second_user(client, emails):
    first = register(client)
    second = register(client, email="ANN@example.com", name="Other")
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()
    with SessionLocal() as db:
        assert len(db.scalars(select(User)).all()) == 1
    assert emails[1]["subject"] == "You already have an account"


def test_register_validation(client, emails):
    weak = client.post("/auth/register", json={"display_name": "Ann", "email": "a@b.co", "password": "short", "age_confirmed": True})
    no_age = client.post("/auth/register", json={"display_name": "Ann", "email": "a@b.co", "password": PASSWORD, "age_confirmed": False})
    bad_email = client.post("/auth/register", json={"display_name": "Ann", "email": "nope", "password": PASSWORD, "age_confirmed": True})
    assert weak.status_code == no_age.status_code == bad_email.status_code == 422
    assert emails == []


def test_login_ok_sets_httponly_cookies_and_me_works(client, emails):
    register(client)
    r = login(client)
    assert r.status_code == 200 and r.json()["email"] == "ann@example.com"
    assert "password" not in r.text
    cookies = r.headers.get_list("set-cookie")
    assert any("access_token" in c and "HttpOnly" in c for c in cookies)
    assert any("refresh_token" in c and "HttpOnly" in c for c in cookies)
    me = client.get("/users/me")
    assert me.status_code == 200 and me.json()["email_verified"] is False


def test_login_wrong_password_and_unknown_email_give_same_error(client, emails):
    register(client)
    wrong = login(client, password="not-the-password")
    unknown = login(client, email="nobody@example.com")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_me_requires_login(client):
    assert client.get("/users/me").status_code == 401


def test_verify_email_flow_and_token_is_single_use(client, emails):
    register(client)
    token = token_from(emails[0])
    assert client.post("/auth/verify-email", json={"token": token}).status_code == 200
    login(client)
    assert client.get("/users/me").json()["email_verified"] is True
    assert client.post("/auth/verify-email", json={"token": token}).status_code == 400


def test_expired_and_garbage_verify_tokens_fail(client, emails):
    register(client)
    token = token_from(emails[0])
    with SessionLocal() as db:
        db.execute(update(AuthToken).values(expires_at=now_utc() - timedelta(minutes=1)))
        db.commit()
    assert client.post("/auth/verify-email", json={"token": token}).status_code == 400
    assert client.post("/auth/verify-email", json={"token": "x" * 30}).status_code == 400


def test_resend_verification_invalidates_old_link(client, emails):
    register(client)
    old = token_from(emails[0])
    login(client)
    assert client.post("/auth/resend-verification").status_code == 200
    new = token_from(emails[1])
    assert old != new
    assert client.post("/auth/verify-email", json={"token": old}).status_code == 400
    assert client.post("/auth/verify-email", json={"token": new}).status_code == 200


def test_refresh_rotates_token_and_reuse_signs_out_everywhere(client, emails):
    register(client)
    login(client)
    old_refresh = client.cookies.get("refresh_token")
    assert client.post("/auth/refresh").status_code == 200
    new_refresh = client.cookies.get("refresh_token")
    assert new_refresh != old_refresh

    # Pretend the old token was used long ago, then someone replays it.
    with SessionLocal() as db:
        db.execute(update(RefreshToken).where(RefreshToken.revoked_at.is_not(None)).values(revoked_at=now_utc() - timedelta(minutes=5)))
        db.commit()
    use_only_refresh_cookie(client, old_refresh)
    assert client.post("/auth/refresh").status_code == 401
    use_only_refresh_cookie(client, new_refresh)  # the legitimate one is dead too now
    assert client.post("/auth/refresh").status_code == 401


def test_logout_clears_session(client, emails):
    register(client)
    login(client)
    assert client.post("/auth/logout").status_code == 204
    assert client.get("/users/me").status_code == 401
    assert client.post("/auth/refresh").status_code == 401


def test_forgot_password_is_generic_and_reset_works(client, emails):
    register(client)
    emails.clear()
    unknown = client.post("/auth/forgot-password", json={"email": "ghost@example.com"})
    known = client.post("/auth/forgot-password", json={"email": "ann@example.com"})
    assert unknown.status_code == known.status_code == 200 and unknown.json() == known.json()
    assert len(emails) == 1  # only the real account got an email

    login(client)  # a session that must die after the reset
    token = token_from(emails[0])
    new_pw = "a-brand-new-password"
    assert client.post("/auth/reset-password", json={"token": token, "new_password": new_pw}).status_code == 200
    assert client.post("/auth/reset-password", json={"token": token, "new_password": new_pw}).status_code == 400
    assert login(client, password=PASSWORD).status_code == 401
    assert login(client, password=new_pw).status_code == 200


def test_reset_signs_out_old_sessions(client, emails):
    register(client)
    login(client)
    stolen_refresh = client.cookies.get("refresh_token")
    client.post("/auth/forgot-password", json={"email": "ann@example.com"})
    token = token_from(emails[-1])
    client.post("/auth/reset-password", json={"token": token, "new_password": "a-brand-new-password"})
    use_only_refresh_cookie(client, stolen_refresh)
    assert client.post("/auth/refresh").status_code == 401


def test_csrf_header_required_when_cookies_present(client, emails):
    register(client)
    login(client)
    del client.headers["X-Requested-With"]
    r = client.post("/auth/logout")
    assert r.status_code == 403 and r.json()["detail"] == "csrf_check_failed"


def test_login_is_rate_limited(client, emails):
    register(client)
    codes = [login(client, password="wrong-password-x").status_code for _ in range(12)]
    assert codes[:10] == [401] * 10
    assert 429 in codes[10:]


def test_suspended_user_cannot_login_or_use_old_session(client, emails):
    register(client)
    login(client)
    with SessionLocal() as db:
        db.execute(update(User).values(account_status="suspended"))
        db.commit()
    assert client.get("/users/me").status_code == 401
    client.cookies.clear()
    assert login(client).status_code == 403
