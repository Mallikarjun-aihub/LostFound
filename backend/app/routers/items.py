import secrets
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app import rate_limit
from app.config import settings
from app.database import get_db
from app.deps import get_current_user, get_optional_user, is_staff, require_verified
from app.models import (
    ACTIVE_CLAIM_STATUSES, Category, Claim, Item, ItemImage, ItemResponse, PrivateItemDetail, User, UserBlock,
)
from app.schemas_reports import (
    ImageOut, ItemCreate, ItemOut, ItemSummary, ItemUpdate, Page, ReasonIn, ResponseAction, ResponseIn, ResponseOut,
)
from app.security import now_utc
from app.services import ai, item_status, serialize, storage
from app.services.notifications import notify

router = APIRouter(tags=["items"])

PUBLIC_VIEW_STATUSES = {"open", "claim_pending", "returned", "closed", "expired"}
EDITABLE_STATUSES = {"draft", "open", "claim_pending", "closed", "expired"}
PHOTO_STATUSES = {"draft", "open", "claim_pending"}


# ---------- helpers ----------

def can_view(item: Item, viewer: User | None) -> bool:
    if item.status in PUBLIC_VIEW_STATUSES:
        return True
    if viewer is None:
        return False
    if is_staff(viewer):
        return True
    if item.created_by_user_id != viewer.id:
        return False
    # Owner-deleted reports are gone for everyone; moderated ones stay visible so the owner can appeal.
    return item.status != "removed" or item.moderated_at is not None


def load_item(db: Session, item_id: uuid.UUID, viewer: User | None) -> Item:
    item = db.scalar(
        select(Item).where(Item.id == item_id).options(
            selectinload(Item.images), selectinload(Item.category), selectinload(Item.private)
        )
    )
    # 404 (not 403) so strangers cannot even learn that a private report exists.
    if item is None or not can_view(item, viewer):
        raise HTTPException(status_code=404, detail="not_found")
    return item


def load_own_item(db: Session, item_id: uuid.UUID, user: User) -> Item:
    item = load_item(db, item_id, user)
    if item.created_by_user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    return item


def check_category(db: Session, category_id: int) -> Category:
    cat = db.get(Category, category_id)
    if cat is None or not cat.is_active:
        raise HTTPException(status_code=422, detail="category_invalid")
    if cat.is_blocked:
        # PRD section 8: weapons, drugs etc. must not be listed. Finders contact the authorities.
        raise HTTPException(status_code=422, detail="category_not_allowed")
    return cat


def active_claim_count(db: Session, item: Item) -> int:
    return db.scalar(
        select(func.count()).select_from(Claim).where(
            Claim.item_id == item.id, Claim.status.in_(ACTIVE_CLAIM_STATUSES)
        )
    ) or 0


def _like(text_: str) -> str:
    return "%" + text_.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


# ---------- search ----------

@router.get("/items", response_model=Page[ItemSummary])
def search_items(
    q: str | None = Query(None, max_length=100),
    type: Literal["LOST", "FOUND"] | None = None,
    category_id: int | None = None,
    country: str | None = Query(None, min_length=2, max_length=2),
    city: str | None = Query(None, max_length=100),
    date_from: date | None = None,
    date_to: date | None = None,
    lat: float | None = Query(None, ge=-90.0, le=90.0),
    lng: float | None = Query(None, ge=-180.0, le=180.0),
    radius_km: float | None = Query(None, gt=0, le=500),
    organization_id: uuid.UUID | None = None,
    status: Literal["open", "claim_pending", "returned", "closed", "expired"] | None = None,
    include_resolved: bool = False,
    sort: Literal["relevance", "newest", "oldest", "distance"] = "relevance",
    page: int = Query(1, ge=1, le=1000),
    page_size: int = Query(12, ge=1, le=50),
    db: Session = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
):
    # By default only ACTIVE reports appear; resolved ones are excluded (PRD 6.4).
    if status:
        statuses = {status}
    else:
        statuses = {"open", "claim_pending"} | ({"returned"} if include_resolved else set())
    stmt = select(Item).where(Item.status.in_(statuses))
    if organization_id:
        stmt = stmt.where(Item.organization_id == organization_id)
    if type:
        stmt = stmt.where(Item.report_type == type)
    if category_id:
        stmt = stmt.where(
            Item.category_id.in_(select(Category.id).where(or_(Category.id == category_id, Category.parent_id == category_id)))
        )
    if country:
        stmt = stmt.where(Item.country_code == country.upper())
    if city:
        stmt = stmt.where(func.lower(Item.city) == city.strip().lower())
    if date_from:
        stmt = stmt.where(Item.event_at >= datetime.combine(date_from, time.min, tzinfo=timezone.utc))
    if date_to:
        stmt = stmt.where(Item.event_at < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=timezone.utc))

    rank = None
    if q and q.strip():
        tsq = func.websearch_to_tsquery("simple", q.strip())
        like = _like(q.strip())
        # Only PUBLIC columns are searched; private details are never part of the search vector.
        stmt = stmt.where(
            or_(Item.search_vector.op("@@")(tsq), Item.title.ilike(like), Item.venue.ilike(like),
                Item.approximate_location.ilike(like))
        )
        rank = func.ts_rank(Item.search_vector, tsq)

    if sort == "distance" and lat is not None and lng is not None:
        all_rows = db.scalars(stmt.where(Item.latitude.is_not(None), Item.longitude.is_not(None)).options(
            selectinload(Item.images), selectinload(Item.category)
        )).all()
        with_dist = []
        for it in all_rows:
            d = ai.haversine_km(lat, lng, it.latitude, it.longitude)
            if radius_km is None or d <= radius_km:
                with_dist.append((d, it))
        with_dist.sort(key=lambda pair: pair[0])
        total = len(with_dist)
        start = (page - 1) * page_size
        page_rows = with_dist[start:start + page_size]
        return Page(items=[serialize.item_summary(i, viewer, distance_km=d) for d, i in page_rows],
                    total=total, page=page, page_size=page_size)

    if radius_km is not None and lat is not None and lng is not None:
        dlat = radius_km / 111.0
        dlon = radius_km / max(15.0, 111.0 * abs(func.cos(func.radians(lat)) if False else 0.5))
        stmt = stmt.where(
            Item.latitude.is_not(None), Item.longitude.is_not(None),
            Item.latitude.between(lat - dlat, lat + dlat),
            Item.longitude.between(lng - dlon, lng + dlon),
        )

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    if sort == "oldest":
        stmt = stmt.order_by(Item.created_at.asc())
    elif sort == "relevance" and rank is not None:
        stmt = stmt.order_by(rank.desc(), Item.created_at.desc())
    else:
        stmt = stmt.order_by(Item.created_at.desc())
    stmt = stmt.options(selectinload(Item.images), selectinload(Item.category)).offset((page - 1) * page_size).limit(page_size)
    items = db.scalars(stmt).all()
    return Page(items=[serialize.item_summary(i, viewer) for i in items], total=total, page=page, page_size=page_size)


@router.get("/items/mine", response_model=Page[ItemSummary])
def my_items(
    type: Literal["LOST", "FOUND"] | None = None,
    status: str | None = None,
    page: int = Query(1, ge=1, le=1000),
    page_size: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Item).where(Item.created_by_user_id == user.id, Item.status != "removed")
    if type:
        stmt = stmt.where(Item.report_type == type)
    if status:
        stmt = stmt.where(Item.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    stmt = stmt.order_by(Item.created_at.desc()).options(selectinload(Item.images), selectinload(Item.category))
    items = db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)).all()
    return Page(items=[serialize.item_summary(i, user) for i in items], total=total, page=page, page_size=page_size)


# ---------- create / read / update ----------

@router.post("/items", status_code=201, response_model=ItemOut)
def create_item(body: ItemCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rate_limit.hit(f"item-create:{user.id}", 20, 86400)
    check_category(db, body.category_id)
    if body.report_type == "LOST" and body.verification_questions:
        raise HTTPException(status_code=422, detail="questions_only_for_found")
    item = Item(
        created_by_user_id=user.id, report_type=body.report_type, title=body.title, description=body.description,
        category_id=body.category_id, event_at=body.event_at, country_code=body.country_code, region=body.region,
        city=body.city, approximate_location=body.approximate_location, venue=body.venue,
        latitude=body.latitude, longitude=body.longitude, organization_id=body.organization_id,
        reward_note=body.reward_note, qr_token=secrets.token_urlsafe(12), status="draft",
    )
    if body.private_details or body.verification_questions:
        item.private = PrivateItemDetail(details=body.private_details, verification_questions=body.verification_questions)
    db.add(item)
    db.flush()
    score, flags = ai.compute_risk_flags(db, item, user)
    item.risk_score, item.risk_flags = score, flags
    db.commit()
    return serialize.item_out(db, load_item(db, item.id, user), user)


@router.get("/items/qr/{qr_token}", response_model=ItemOut)
def read_item_by_qr(qr_token: str, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)):
    item = db.scalar(
        select(Item).where(Item.qr_token == qr_token).options(
            selectinload(Item.images), selectinload(Item.category), selectinload(Item.private)
        )
    )
    if item is None or not can_view(item, viewer):
        raise HTTPException(status_code=404, detail="not_found")
    return serialize.item_out(db, item, viewer)


@router.get("/items/{item_id}", response_model=ItemOut)
def read_item(item_id: uuid.UUID, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)):
    return serialize.item_out(db, load_item(db, item_id, viewer), viewer)


@router.patch("/items/{item_id}", response_model=ItemOut)
def update_item(item_id: uuid.UUID, body: ItemUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_own_item(db, item_id, user)
    if item.status not in EDITABLE_STATUSES:
        raise HTTPException(status_code=409, detail="report_locked")  # e.g. hidden by a moderator
    data = body.model_dump(exclude_unset=True)
    private_details = data.pop("private_details", "__unset__")
    questions = data.pop("verification_questions", None)

    if "category_id" in data and data["category_id"] != item.category_id:
        cat = check_category(db, data["category_id"])
        if cat.is_high_risk and item.images:
            raise HTTPException(status_code=409, detail="remove_photos_first")
    for field in ("title", "description", "category_id", "event_at", "country_code", "city"):
        if field in data and data[field] is not None:
            setattr(item, field, data[field])
    for field in ("region", "approximate_location", "venue", "latitude", "longitude", "organization_id", "reward_note"):
        if field in data:
            setattr(item, field, data[field])

    if questions is not None:
        if item.report_type == "LOST":
            raise HTTPException(status_code=422, detail="questions_only_for_found")
        if item.status == "claim_pending":
            raise HTTPException(status_code=409, detail="questions_locked")  # open claims refer to them
        if item.status != "draft" and not questions:
            raise HTTPException(status_code=422, detail="question_required")
    if questions is not None or private_details != "__unset__":
        if item.private is None:
            item.private = PrivateItemDetail(verification_questions=[])
        if questions is not None:
            item.private.verification_questions = questions
        if private_details != "__unset__":
            item.private.details = private_details
    db.commit()
    return serialize.item_out(db, load_item(db, item.id, user), user)


@router.post("/items/{item_id}/publish", response_model=ItemOut)
def publish_item(item_id: uuid.UUID, background: BackgroundTasks, user: User = Depends(require_verified), db: Session = Depends(get_db)):
    item = load_own_item(db, item_id, user)
    if item.status != "draft":
        raise HTTPException(status_code=409, detail="invalid_status_change")
    check_category(db, item.category_id)
    if not item.qr_token:
        item.qr_token = secrets.token_urlsafe(12)
    score, flags = ai.compute_risk_flags(db, item, user)
    item.risk_score, item.risk_flags = score, flags
    item_status.change_status(db, item, "open", actor=user, trigger="owner_publish")
    matches = ai.compute_matches_for_item(db, item, limit=5)
    for m in matches:
        cand = db.get(Item, m.candidate_item_id)
        if cand:
            cand_owner = db.get(User, cand.created_by_user_id)
            if cand_owner:
                notify(background, cand_owner, "New potential match found",
                       f'A new {item.report_type.lower()} report "{item.title}" may match your report "{cand.title}".',
                       f"/items/{item.id}", db=db, notif_type="matches", essential=False)
    db.commit()
    return serialize.item_out(db, load_item(db, item.id, user), user)


@router.post("/items/{item_id}/close", response_model=ItemOut)
def close_item(item_id: uuid.UUID, body: ReasonIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_own_item(db, item_id, user)
    if item.status == "claim_pending":
        raise HTTPException(status_code=409, detail="has_active_claims")
    item_status.change_status(db, item, "closed", actor=user, trigger="owner_close", reason=body.reason)
    db.commit()
    return serialize.item_out(db, load_item(db, item.id, user), user)


@router.post("/items/{item_id}/resolve", response_model=ItemOut)
def resolve_lost_item(item_id: uuid.UUID, body: ReasonIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """The owner of a LOST or FOUND report marks it as returned/resolved."""
    item = load_own_item(db, item_id, user)
    if item.status != "open":
        raise HTTPException(status_code=409, detail="invalid_status_change")
    item_status.change_status(db, item, "returned", actor=user, trigger="owner_resolve", reason=body.reason)
    db.commit()
    return serialize.item_out(db, load_item(db, item.id, user), user)


@router.post("/items/{item_id}/reopen", response_model=ItemOut)
def reopen_item(item_id: uuid.UUID, user: User = Depends(require_verified), db: Session = Depends(get_db)):
    item = load_own_item(db, item_id, user)
    if item.status not in ("closed", "expired"):
        raise HTTPException(status_code=409, detail="invalid_status_change")
    if now_utc() - item.status_changed_at > timedelta(days=settings.reopen_window_days):
        raise HTTPException(status_code=409, detail="reopen_window_passed")
    item_status.change_status(db, item, "open", actor=user, trigger="owner_reopen")
    db.commit()
    return serialize.item_out(db, load_item(db, item.id, user), user)


@router.delete("/items/{item_id}", status_code=204)
def delete_item(item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_own_item(db, item_id, user)
    if active_claim_count(db, item):
        raise HTTPException(status_code=409, detail="has_active_claims")
    # Soft delete: the row is kept for audit/retention rules (PRD 6.4), but disappears everywhere.
    item_status.change_status(db, item, "removed", actor=user, trigger="owner_delete", reason="deleted_by_owner")
    db.commit()
    return Response(status_code=204)


# ---------- images ----------

@router.post("/items/{item_id}/images", status_code=201, response_model=ImageOut)
def upload_image(item_id: uuid.UUID, file: UploadFile = File(...), user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    rate_limit.hit(f"upload:{user.id}", 40, 3600)
    item = load_own_item(db, item_id, user)
    if item.status not in PHOTO_STATUSES:
        raise HTTPException(status_code=409, detail="report_locked")
    if item.category.is_high_risk:
        # IDs, cards and cash: never show them (PRD section 8).
        raise HTTPException(status_code=422, detail="images_not_allowed_for_category")
    if len(item.images) >= settings.max_images_per_item:
        raise HTTPException(status_code=422, detail="too_many_images")
    raw = file.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    key, w, h = storage.save_image(raw)
    image = ItemImage(item_id=item.id, storage_key=key, width=w, height=h, position=len(item.images))
    db.add(image)
    if item.image_embedding is None:
        item.image_embedding = ai.compute_image_embedding(storage.path_for(f"{key}.jpg"))
    db.commit()
    return serialize.image_out(image)


@router.delete("/items/{item_id}/images/{image_id}", status_code=204)
def delete_image(item_id: uuid.UUID, image_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_own_item(db, item_id, user)
    image = next((i for i in item.images if i.id == image_id), None)
    if image is None:
        raise HTTPException(status_code=404, detail="not_found")
    key = image.storage_key
    db.delete(image)
    db.commit()
    storage.delete_image(key)
    return Response(status_code=204)


# ---------- claim form (questions are only shown to signed-in claimants) ----------

@router.get("/items/{item_id}/claim-form")
def claim_form(item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_item(db, item_id, user)
    if item.report_type != "FOUND" or item.status not in ("open", "claim_pending"):
        raise HTTPException(status_code=409, detail="claims_not_open")
    if item.created_by_user_id == user.id:
        raise HTTPException(status_code=409, detail="own_item")
    blocked = db.scalar(select(UserBlock).where(
        or_(
            (UserBlock.blocker_user_id == item.created_by_user_id) & (UserBlock.blocked_user_id == user.id),
            (UserBlock.blocker_user_id == user.id) & (UserBlock.blocked_user_id == item.created_by_user_id),
        )
    ))
    if blocked:
        raise HTTPException(status_code=403, detail="user_blocked")
    return {"questions": list(item.private.verification_questions) if item.private else []}


# ---------- finder responses to LOST reports (PRD 6.7.1) ----------

@router.post("/items/{item_id}/responses", status_code=201)
def respond_to_lost_item(item_id: uuid.UUID, body: ResponseIn, background: BackgroundTasks,
                         user: User = Depends(require_verified), db: Session = Depends(get_db)):
    rate_limit.hit(f"respond:{user.id}", 10, 86400)
    item = load_item(db, item_id, user)
    if item.report_type != "LOST" or item.status != "open":
        raise HTTPException(status_code=409, detail="responses_not_open")
    if item.created_by_user_id == user.id:
        raise HTTPException(status_code=409, detail="own_item")
    blocked = db.scalar(select(UserBlock).where(
        or_(
            (UserBlock.blocker_user_id == item.created_by_user_id) & (UserBlock.blocked_user_id == user.id),
            (UserBlock.blocker_user_id == user.id) & (UserBlock.blocked_user_id == item.created_by_user_id),
        )
    ))
    if blocked:
        raise HTTPException(status_code=403, detail="user_blocked")
    already = db.scalar(select(func.count()).select_from(ItemResponse).where(
        ItemResponse.lost_item_id == item.id, ItemResponse.responder_user_id == user.id))
    if (already or 0) >= 3:
        raise HTTPException(status_code=429, detail="too_many_requests")
    if body.found_item_id:
        found = db.get(Item, body.found_item_id)
        if found is None or found.created_by_user_id != user.id or found.report_type != "FOUND" or found.status != "open":
            raise HTTPException(status_code=422, detail="found_item_invalid")
    resp = ItemResponse(lost_item_id=item.id, responder_user_id=user.id, found_item_id=body.found_item_id, message=body.message)
    db.add(resp)
    db.commit()
    owner = db.get(User, item.created_by_user_id)
    notify(background, owner, "Someone may have found your item",
           f'A finder sent you a message about your lost report "{item.title}". Their contact details stay private.',
           f"/items/{item.id}")
    return {"id": str(resp.id)}


@router.get("/items/{item_id}/responses", response_model=list[ResponseOut])
def list_responses(item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_item(db, item_id, user)
    if item.created_by_user_id != user.id and not is_staff(user):
        raise HTTPException(status_code=404, detail="not_found")
    rows = db.scalars(select(ItemResponse).where(ItemResponse.lost_item_id == item.id).order_by(ItemResponse.created_at.desc())).all()
    out = []
    for r in rows:
        responder = db.get(User, r.responder_user_id)
        found = None
        if r.found_item_id:
            f = db.scalar(select(Item).where(Item.id == r.found_item_id).options(selectinload(Item.images), selectinload(Item.category)))
            if f and can_view(f, user):
                found = serialize.item_summary(f, user)
        out.append(ResponseOut(
            id=r.id, message=r.message, status=r.status, created_at=r.created_at,
            responder_display_name=responder.display_name, found_item=found,
            image_url=f"/media/response/{r.image_storage_key}.jpg" if r.image_storage_key else None,
        ))
    return out


@router.post("/responses/{response_id}/image", status_code=201)
def upload_response_image(
    response_id: uuid.UUID, file: UploadFile = File(...),
    user: User = Depends(require_verified), db: Session = Depends(get_db),
):
    resp = db.get(ItemResponse, response_id)
    if resp is None or resp.responder_user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    raw = file.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    key, _, _ = storage.save_image(raw)
    old = resp.image_storage_key
    resp.image_storage_key = key
    db.commit()
    if old:
        storage.delete_image(old)
    return {"image_url": f"/media/response/{key}.jpg"}


@router.patch("/responses/{response_id}")
def act_on_response(response_id: uuid.UUID, body: ResponseAction, background: BackgroundTasks,
                    user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resp = db.get(ItemResponse, response_id)
    item = db.get(Item, resp.lost_item_id) if resp else None
    if resp is None or item is None or item.created_by_user_id != user.id:
        raise HTTPException(status_code=404, detail="not_found")
    if body.action == "dismiss":
        resp.status = "dismissed"
    else:
        resp.status = "found_report_requested"
        finder = db.get(User, resp.responder_user_id)
        notify(background, finder, "Please publish a found report",
               f'The owner of the lost report "{item.title}" asks you to publish a found report, so they can submit a claim.',
               "/report/found")
    db.commit()
    return {"status": resp.status}
