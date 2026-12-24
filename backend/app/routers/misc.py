"""Reference data, public statistics, abuse reports and appeals."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import rate_limit
from app.database import get_db
from app.deps import get_current_user, is_staff
from app.models import Appeal, Category, Claim, Conversation, Item, ItemResponse, Message, User, Flag
from app.routers.items import can_view
from app.schemas_reports import AppealIn, CategoryOut, FlagIn

router = APIRouter(tags=["misc"])


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "public, max-age=300, stale-while-revalidate=600"
    return db.scalars(select(Category).where(Category.is_active).order_by(Category.sort_order, Category.id)).all()


@router.get("/stats/public")
def public_stats(response: Response, db: Session = Depends(get_db)):
    """Only aggregate numbers are public (PRD 6.12)."""
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=120"
    def count(report_type, statuses):
        return db.scalar(select(func.count()).select_from(Item).where(
            Item.report_type == report_type, Item.status.in_(statuses))) or 0
    return {
        "active_lost": count("LOST", ("open", "claim_pending")),
        "active_found": count("FOUND", ("open", "claim_pending")),
        "returned": db.scalar(select(func.count()).select_from(Item).where(Item.status == "returned")) or 0,
    }


@router.post("/flags", status_code=201)
def create_flag(body: FlagIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rate_limit.hit(f"flag:{user.id}", 20, 86400)
    tid = body.target_id
    try:
        uid = uuid.UUID(tid)
    except ValueError:
        raise HTTPException(status_code=404, detail="not_found") from None

    def deny():
        raise HTTPException(status_code=404, detail="not_found")

    if body.target_type == "item":
        item = db.get(Item, uid)
        if item is None or not can_view(item, user):
            deny()
    elif body.target_type == "user":
        if db.get(User, uid) is None or uid == user.id:
            deny()
    elif body.target_type == "claim":
        claim = db.get(Claim, uid)
        item = db.get(Item, claim.item_id) if claim else None
        if not claim or user.id not in (claim.claimant_user_id, item.created_by_user_id):
            deny()
    elif body.target_type == "message":
        msg = db.get(Message, uid)
        conv = db.get(Conversation, msg.conversation_id) if msg else None
        claim = db.get(Claim, conv.related_claim_id) if conv else None
        item = db.get(Item, conv.related_item_id) if conv else None
        if not msg or user.id not in (claim.claimant_user_id, item.created_by_user_id):
            deny()
    else:  # item_response
        resp = db.get(ItemResponse, uid)
        item = db.get(Item, resp.lost_item_id) if resp else None
        if not resp or item.created_by_user_id != user.id:
            deny()

    db.add(Flag(reporter_user_id=user.id, target_type=body.target_type, target_id=str(uid),
                reason=body.reason, details=body.details))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="already_reported") from None
    return {"message": "Thank you. A moderator will review your report."}


@router.post("/appeals", status_code=201)
def create_appeal(body: AppealIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rate_limit.hit(f"appeal:{user.id}", 5, 86400)
    item = db.get(Item, body.item_id)
    if (item is None or item.created_by_user_id != user.id or item.status not in ("hidden", "removed")
            or item.moderated_at is None):
        raise HTTPException(status_code=404, detail="not_found")
    db.add(Appeal(user_id=user.id, item_id=item.id, message=body.message))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="appeal_exists") from None
    return {"message": "Your appeal was sent."}


@router.get("/appeals/mine")
def my_appeals(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Appeal).where(Appeal.user_id == user.id).order_by(Appeal.created_at.desc())).all()
    return [{"id": str(a.id), "item_id": str(a.item_id), "status": a.status, "resolution_note": a.resolution_note,
             "created_at": a.created_at} for a in rows]
