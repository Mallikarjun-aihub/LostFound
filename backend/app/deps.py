"""Reusable checks that routes ask FastAPI to run first (dependencies).
Authorization lives on the SERVER; the frontend only displays (PRD section 13)."""
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import User
from app.security import decode_access_token


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get("access_token")
    user_id = decode_access_token(token) if token else None
    if user_id is None:
        raise HTTPException(status_code=401, detail="not_authenticated")
    user = db.get(User, user_id)
    if user is None or user.account_status != "active":
        raise HTTPException(status_code=401, detail="not_authenticated")
    return user


def require_verified(user: User = Depends(get_current_user)) -> User:
    """For publishing reports and submitting claims (PRD 6.1)."""
    if settings.require_email_verification and not user.email_verified:
        raise HTTPException(status_code=403, detail="email_not_verified")
    return user


def require_role(*roles: str):
    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="forbidden")
        return user

    return checker


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    """Like get_current_user, but visitors (not signed in) get None instead of an error."""
    try:
        return get_current_user(request, db)
    except HTTPException:
        return None


def is_staff(user: User | None) -> bool:
    return user is not None and user.role in ("moderator", "admin")
