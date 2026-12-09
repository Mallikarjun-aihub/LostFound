import re

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_optional_user
from app.models import Item, ItemImage, ItemResponse, User
from app.routers.items import PUBLIC_VIEW_STATUSES, can_view
from app.services import storage

router = APIRouter(tags=["media"])
NAME = re.compile(r"^([0-9a-f]{32})(_t)?\.jpg$")  # strict pattern: no path tricks like ../


@router.get("/media/avatar/{name}")
def get_avatar(name: str, db: Session = Depends(get_db)):
    m = NAME.match(name)
    if not m:
        raise HTTPException(status_code=404, detail="not_found")
    user = db.scalar(select(User).where(User.avatar_storage_key == m.group(1)))
    if user is None:
        raise HTTPException(status_code=404, detail="not_found")
    path = storage.path_for(name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="not_found")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.get("/media/response/{name}")
def get_response_media(name: str, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)):
    m = NAME.match(name)
    if not m or viewer is None:
        raise HTTPException(status_code=404, detail="not_found")
    resp = db.scalar(select(ItemResponse).where(ItemResponse.image_storage_key == m.group(1)))
    item = db.get(Item, resp.lost_item_id) if resp else None
    if resp is None or item is None or viewer.id not in (resp.responder_user_id, item.created_by_user_id):
        raise HTTPException(status_code=404, detail="not_found")
    path = storage.path_for(name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="not_found")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/media/{name}")
def get_media(name: str, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)):
    m = NAME.match(name)
    if not m:
        raise HTTPException(status_code=404, detail="not_found")
    image = db.scalar(select(ItemImage).where(ItemImage.storage_key == m.group(1)))
    item = db.get(Item, image.item_id) if image else None
    if image is None or item is None or image.moderation_status != "approved" or not can_view(item, viewer):
        raise HTTPException(status_code=404, detail="not_found")
    path = storage.path_for(name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="not_found")
    public = item.status in PUBLIC_VIEW_STATUSES
    return FileResponse(
        path, media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=86400" if public else "private, no-store",
                 "X-Content-Type-Options": "nosniff"},
    )
