from datetime import timedelta

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import rate_limit
from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.models import AuthToken, RefreshToken, User
from app.schemas import (
    ForgotPasswordIn,
    LoginIn,
    MessageOut,
    RegisterIn,
    ResetPasswordIn,
    TokenIn,
    UserOut,
)
from app.security import (
    DUMMY_HASH,
    create_access_token,
    hash_password,
    hash_token,
    new_token,
    now_utc,
    verify_password,
)
from app.services import email as email_service

router = APIRouter(prefix="/auth", tags=["auth"])


# ---------- helpers ----------

def _set_cookies(response: Response, access: str, refresh: str) -> None:
    # httpOnly = JavaScript cannot read the cookie, so an XSS bug cannot steal it.
    # SameSite=Lax = the browser does not send it on cross-site POSTs (CSRF defence).
    common = dict(httponly=True, secure=settings.cookie_secure, samesite="lax", path="/")
    response.set_cookie("access_token", access, max_age=settings.access_token_minutes * 60, **common)
    response.set_cookie("refresh_token", refresh, max_age=settings.refresh_token_days * 86400, **common)


def _clear_cookies(response: Response) -> None:
    response.delete_cookie("access_token", path="/")
    response.delete_cookie("refresh_token", path="/")


def _start_session(db: Session, user: User, response: Response) -> None:
    raw, hashed = new_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hashed,
            expires_at=now_utc() + timedelta(days=settings.refresh_token_days),
        )
    )
    db.commit()
    _set_cookies(response, create_access_token(user.id), raw)


def _revoke_all_sessions(db: Session, user_id) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now_utc())
    )


def _create_email_token(db: Session, user: User, purpose: str, lifetime: timedelta) -> str:
    # Only the newest link works: invalidate older unused ones.
    db.execute(
        update(AuthToken)
        .where(AuthToken.user_id == user.id, AuthToken.purpose == purpose, AuthToken.used_at.is_(None))
        .values(used_at=now_utc())
    )
    raw, hashed = new_token()
    db.add(AuthToken(user_id=user.id, purpose=purpose, token_hash=hashed, expires_at=now_utc() + lifetime))
    return raw


def _consume_email_token(db: Session, raw: str, purpose: str) -> AuthToken:
    token = db.scalar(
        select(AuthToken).where(AuthToken.token_hash == hash_token(raw), AuthToken.purpose == purpose)
    )
    if token is None or token.used_at is not None or token.expires_at <= now_utc():
        raise HTTPException(status_code=400, detail="invalid_or_expired_token")
    token.used_at = now_utc()
    return token


# ---------- routes ----------

@router.post("/register", status_code=201, response_model=MessageOut)
def register(body: RegisterIn, request: Request, background: BackgroundTasks, db: Session = Depends(get_db)):
    rate_limit.hit(f"register:{rate_limit.client_ip(request)}", 10, 3600)
    email = body.email.lower()
    generic = MessageOut(
        message="Check your email to verify your account."
        if settings.require_email_verification
        else "Account created. You can sign in now."
    )

    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        # Same answer as a new signup, so nobody can discover which emails are registered.
        background.add_task(email_service.send_account_exists_email, existing.email, existing.display_name)
        return generic

    user = User(
        display_name=body.display_name,
        email=email,
        password_hash=hash_password(body.password),
        email_verified_at=None if settings.require_email_verification else now_utc(),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:  # two signups with the same email at the same moment
        db.rollback()
        return generic
    if settings.require_email_verification:
        raw = _create_email_token(db, user, "verify_email", timedelta(hours=settings.verify_email_hours))
        db.commit()
        background.add_task(email_service.send_verification_email, user.email, user.display_name, raw)
    else:
        db.commit()
    return generic


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower()
    rate_limit.hit(f"login-ip:{rate_limit.client_ip(request)}", 20, 900)
    rate_limit.hit(f"login-email:{email}", 10, 900)

    user = db.scalar(select(User).where(User.email == email))
    if user is None or user.password_hash is None:
        verify_password(body.password, DUMMY_HASH)  # keep timing the same
        raise HTTPException(status_code=401, detail="invalid_credentials")
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="invalid_credentials")
    if user.account_status != "active":
        raise HTTPException(status_code=403, detail="account_unavailable")

    _start_session(db, user, response)
    return user


@router.post("/refresh", response_model=UserOut)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get("refresh_token")
    if not raw:
        raise HTTPException(status_code=401, detail="not_authenticated")
    token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw)))
    if token is None:
        raise HTTPException(status_code=401, detail="not_authenticated")

    now = now_utc()
    if token.revoked_at is not None:
        # An already-used token came back: it may have been stolen. Sign out everywhere.
        # (10-second grace for two browser tabs refreshing at once.)
        if token.revoked_at < now - timedelta(seconds=10):
            _revoke_all_sessions(db, token.user_id)
            db.commit()
        raise HTTPException(status_code=401, detail="not_authenticated")
    if token.expires_at <= now:
        raise HTTPException(status_code=401, detail="not_authenticated")

    user = db.get(User, token.user_id)
    if user is None or user.account_status != "active":
        raise HTTPException(status_code=401, detail="not_authenticated")

    token.revoked_at = now  # each refresh token works once
    _start_session(db, user, response)
    return user


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get("refresh_token")
    if raw:
        token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw)))
        if token is not None and token.revoked_at is None:
            token.revoked_at = now_utc()
            db.commit()
    _clear_cookies(response)


@router.post("/verify-email", response_model=MessageOut)
def verify_email(body: TokenIn, db: Session = Depends(get_db)):
    token = _consume_email_token(db, body.token, "verify_email")
    user = db.get(User, token.user_id)
    if user is not None and user.email_verified_at is None:
        user.email_verified_at = now_utc()
    db.commit()
    return MessageOut(message="Email verified.")


@router.post("/resend-verification", response_model=MessageOut)
def resend_verification(
    background: BackgroundTasks, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    rate_limit.hit(f"resend:{user.id}", 3, 3600)
    if not user.email_verified:
        raw = _create_email_token(db, user, "verify_email", timedelta(hours=settings.verify_email_hours))
        db.commit()
        background.add_task(email_service.send_verification_email, user.email, user.display_name, raw)
    return MessageOut(message="If your email is not verified yet, we sent a new link.")


@router.post("/forgot-password", response_model=MessageOut)
def forgot_password(
    body: ForgotPasswordIn, request: Request, background: BackgroundTasks, db: Session = Depends(get_db)
):
    rate_limit.hit(f"forgot-ip:{rate_limit.client_ip(request)}", 10, 3600)
    rate_limit.hit(f"forgot-email:{body.email.lower()}", 3, 3600)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is not None and user.account_status == "active" and user.password_hash is not None:
        raw = _create_email_token(db, user, "reset_password", timedelta(minutes=settings.reset_password_minutes))
        db.commit()
        background.add_task(email_service.send_password_reset_email, user.email, user.display_name, raw)
    # Same answer whether or not the email exists.
    return MessageOut(message="If that email has an account, we sent a reset link.")


@router.post("/reset-password", response_model=MessageOut)
def reset_password(body: ResetPasswordIn, db: Session = Depends(get_db)):
    token = _consume_email_token(db, body.token, "reset_password")
    user = db.get(User, token.user_id)
    if user is None or user.account_status != "active":
        raise HTTPException(status_code=400, detail="invalid_or_expired_token")
    user.password_hash = hash_password(body.new_password)
    if user.email_verified_at is None:  # they proved they control this email
        user.email_verified_at = now_utc()
    _revoke_all_sessions(db, user.id)  # sign out every device
    db.commit()
    return MessageOut(message="Password updated. Please sign in.")


class GoogleOAuthIn(BaseModel):
    id_token: str


@router.get("/google/status")
def google_oauth_status():
    return {"enabled": bool(settings.google_client_id), "client_id": settings.google_client_id or None}


@router.post("/google", response_model=UserOut)
def google_oauth_login(body: GoogleOAuthIn, response: Response, db: Session = Depends(get_db)):
    """Sign in or register using a Google ID token (PRD 6.1, Release 4)."""
    if not settings.google_client_id:
        raise HTTPException(status_code=501, detail="google_oauth_not_configured")
    try:
        r = httpx.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": body.id_token}, timeout=8.0)
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="oauth_provider_unavailable") from None
    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="invalid_oauth_token")
    info = r.json()
    if info.get("aud") != settings.google_client_id or not info.get("email"):
        raise HTTPException(status_code=401, detail="invalid_oauth_token")

    email = info["email"].lower()
    sub = info.get("sub")
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(
            display_name=(info.get("name") or email.split("@")[0])[:80],
            email=email,
            password_hash=None,
            oauth_provider="google",
            oauth_sub=sub,
            email_verified_at=now_utc() if info.get("email_verified") in ("true", True) else None,
        )
        db.add(user)
        db.flush()
    elif user.account_status != "active":
        raise HTTPException(status_code=403, detail=f"account_{user.account_status}")
    else:
        if not user.oauth_provider:
            user.oauth_provider = "google"
            user.oauth_sub = sub
        if user.email_verified_at is None and info.get("email_verified") in ("true", True):
            user.email_verified_at = now_utc()
    _start_session(db, user, response)
    return user
