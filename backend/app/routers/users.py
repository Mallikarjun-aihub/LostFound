from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.models import User
from app.routers.auth import _clear_cookies, _revoke_all_sessions
from app.schemas import ChangePasswordIn, DeleteAccountIn, MessageOut, UpdateProfileIn, UserOut
from app.security import hash_password, now_utc, verify_password
from app.services import storage

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserOut)
def read_me(user: User = Depends(get_current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def update_me(body: UpdateProfileIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    # Only fields the user actually sent are changed. Role/email/status can NOT be changed here.
    for field, value in body.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(user, field, value)
    db.commit()
    db.refresh(user)
    return user


@router.post("/me/avatar", response_model=UserOut)
def upload_avatar(file: UploadFile = File(...), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    raw = file.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    key, _, _ = storage.save_image(raw)
    old_key = user.avatar_storage_key
    user.avatar_storage_key = key
    db.commit()
    db.refresh(user)
    if old_key:
        storage.delete_image(old_key)
    return user


@router.delete("/me/avatar", response_model=UserOut)
def delete_avatar(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    old_key = user.avatar_storage_key
    user.avatar_storage_key = None
    db.commit()
    db.refresh(user)
    if old_key:
        storage.delete_image(old_key)
    return user


def _require_password(user: User, password: str | None) -> None:
    """Sensitive actions ask for the password again (PRD 6.1 re-authentication)."""
    if user.password_hash is None:
        return  # OAuth-only user
    if not password or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=403, detail="wrong_password")


@router.post("/me/password", response_model=MessageOut)
def change_password(
    body: ChangePasswordIn, response: Response,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    _require_password(user, body.current_password)
    user.password_hash = hash_password(body.new_password)
    _revoke_all_sessions(db, user.id)
    db.commit()
    _clear_cookies(response)
    return MessageOut(message="Password changed. Please sign in again.")


@router.delete("/me", status_code=204)
def deactivate_me(
    body: DeleteAccountIn, response: Response,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    _require_password(user, body.password)
    user.account_status = "deactivated"
    if body.permanent:
        old_avatar = user.avatar_storage_key
        user.deleted_at = now_utc()
        user.display_name = "Deleted user"
        user.email = f"deleted-{user.id}@deleted.invalid"
        user.password_hash = None
        user.oauth_provider = None
        user.oauth_sub = None
        user.avatar_storage_key = None
        if old_avatar:
            storage.delete_image(old_avatar)
    _revoke_all_sessions(db, user.id)
    db.commit()
    _clear_cookies(response)
