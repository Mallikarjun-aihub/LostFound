"""Release 2 discovery, notifications, saved items/searches, matches, and user blocking."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import get_current_user
from app.models import Item, Location, Match, Notification, SavedItem, SavedSearch, User, UserBlock
from app.routers.items import can_view, load_item
from app.security import now_utc
from app.services import ai, serialize

router = APIRouter(tags=["discovery"])


# ---------- locations (reference data, PRD 15) ----------

@router.get("/locations")
def list_locations(
    country_code: str | None = Query(None, min_length=2, max_length=2),
    type: Literal["country", "region", "city"] | None = None,
    db: Session = Depends(get_db),
):
    stmt = select(Location).where(Location.is_active)
    if country_code:
        stmt = stmt.where(Location.country_code == country_code.upper())
    if type:
        stmt = stmt.where(Location.type == type)
    rows = db.scalars(stmt.order_by(Location.name)).all()
    return [
        {"id": r.id, "parent_id": r.parent_id, "type": r.type, "name": r.name,
         "country_code": r.country_code, "timezone": r.timezone,
         "latitude": r.latitude, "longitude": r.longitude}
        for r in rows
    ]


# ---------- saved items (PRD 15) ----------

@router.get("/saved-items")
def list_saved_items(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Item).join(SavedItem, SavedItem.item_id == Item.id)
        .where(SavedItem.user_id == user.id)
        .options(selectinload(Item.images), selectinload(Item.category))
        .order_by(SavedItem.created_at.desc())
    ).all()
    return [serialize.item_summary(i, user) for i in rows if can_view(i, user)]


@router.post("/saved-items/{item_id}", status_code=201)
def save_item(item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_item(db, item_id, user)
    db.add(SavedItem(user_id=user.id, item_id=item.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    return {"saved": True}


@router.delete("/saved-items/{item_id}", status_code=204)
def unsave_item(item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(delete(SavedItem).where(SavedItem.user_id == user.id, SavedItem.item_id == item_id))
    db.commit()
    return Response(status_code=204)


# ---------- saved searches (PRD 15) ----------

class SavedSearchIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    search_parameters: dict


@router.get("/saved-searches")
def list_saved_searches(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(SavedSearch).where(SavedSearch.user_id == user.id).order_by(SavedSearch.created_at.desc())
    ).all()
    return [
        {"id": str(r.id), "name": r.name, "search_parameters": r.search_parameters, "created_at": r.created_at}
        for r in rows
    ]


@router.post("/saved-searches", status_code=201)
def create_saved_search(body: SavedSearchIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = SavedSearch(user_id=user.id, name=body.name.strip(), search_parameters=body.search_parameters)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": str(row.id), "name": row.name, "search_parameters": row.search_parameters, "created_at": row.created_at}


@router.delete("/saved-searches/{search_id}", status_code=204)
def delete_saved_search(search_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(SavedSearch, search_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    db.delete(row)
    db.commit()
    return Response(status_code=204)


# ---------- in-app notifications (PRD 6.9, 15) ----------

@router.get("/notifications")
def list_notifications(
    unread_only: bool = False,
    limit: int = Query(30, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = db.scalars(stmt.order_by(Notification.created_at.desc()).limit(limit)).all()
    unread_count = db.scalar(
        select(func.count()).select_from(Notification).where(
            Notification.user_id == user.id, Notification.read_at.is_(None)
        )
    ) or 0
    return {
        "unread_count": unread_count,
        "items": [
            {"id": str(n.id), "type": n.type, "title": n.title, "body": n.body,
             "link": n.link, "read_at": n.read_at, "created_at": n.created_at}
            for n in rows
        ],
    }


@router.patch("/notifications/{notification_id}/read")
def mark_notification_read(
    notification_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    n = db.get(Notification, notification_id)
    if n is None or n.user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    if n.read_at is None:
        n.read_at = now_utc()
        db.commit()
    return {"id": str(n.id), "read_at": n.read_at}


@router.post("/notifications/read-all")
def mark_all_notifications_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None))
    ).all()
    now = now_utc()
    for n in rows:
        n.read_at = now
    db.commit()
    return {"marked": len(rows)}


# ---------- potential matches (PRD 6.6, 15) ----------

class MatchFeedbackIn(BaseModel):
    status: Literal["dismissed", "reported_incorrect"]


@router.get("/items/{item_id}/potential-matches")
def potential_matches(
    item_id: uuid.UUID,
    refresh: bool = False,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = load_item(db, item_id, user)
    if item.created_by_user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    matches = db.scalars(
        select(Match).where(Match.source_item_id == item.id).order_by(Match.score.desc()).limit(10)
    ).all()
    if refresh or not matches:
        matches = ai.compute_matches_for_item(db, item, limit=10)
        db.commit()
    out = []
    for m in matches:
        if m.status != "suggested":
            continue
        cand = db.scalar(
            select(Item).where(Item.id == m.candidate_item_id)
            .options(selectinload(Item.images), selectinload(Item.category))
        )
        if cand and can_view(cand, user):
            out.append({
                "match_id": str(m.id),
                "score": m.score,
                "reasons": m.reasons,
                "match_type": m.match_type,
                "item": serialize.item_summary(cand, user),
            })
    return out


@router.post("/matches/{match_id}/feedback")
def match_feedback(
    match_id: uuid.UUID, body: MatchFeedbackIn,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    m = db.get(Match, match_id)
    item = db.get(Item, m.source_item_id) if m else None
    if m is None or item is None or item.created_by_user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    m.status = body.status
    db.commit()
    return {"status": m.status}


# ---------- user blocking (PRD 6.8, 15) ----------

@router.get("/blocks")
def list_blocks(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(UserBlock, User).join(User, User.id == UserBlock.blocked_user_id)
        .where(UserBlock.blocker_user_id == user.id)
        .order_by(UserBlock.created_at.desc())
    ).all()
    return [{"user_id": str(u.id), "display_name": u.display_name, "created_at": b.created_at} for b, u in rows]


@router.post("/blocks/{user_id}", status_code=201)
def block_user(user_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user_id == user.id or db.get(User, user_id) is None:
        raise HTTPException(status_code=404, detail="not_found")
    db.add(UserBlock(blocker_user_id=user.id, blocked_user_id=user_id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    return {"blocked": True}


@router.delete("/blocks/{user_id}", status_code=204)
def unblock_user(user_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.execute(delete(UserBlock).where(UserBlock.blocker_user_id == user.id, UserBlock.blocked_user_id == user_id))
    db.commit()
    return Response(status_code=204)
