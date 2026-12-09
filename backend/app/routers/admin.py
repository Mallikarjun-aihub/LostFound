"""Moderator and administrator tools (PRD 6.11). Every action needs a reason and is audit-logged."""
import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, aliased, selectinload

from pydantic import BaseModel, Field

from app.database import get_db
from app.deps import require_role
from app.models import (
    Appeal, AuditLog, Category, Claim, Conversation, Flag, Item, ItemResponse, Location, Message,
    PlatformSetting, RefreshToken, User,
)
from app.routers.claims import _item_ref
from app.schemas_reports import (
    AppealReview, ClaimSummary, FlagReview, ItemModeration, ItemSummary, Page, UserRoleIn, UserStatusIn,
)
from app.security import now_utc
from app.services import audit, item_status, serialize
from app.services.notifications import notify

staff = require_role("moderator", "admin")
admin_only = require_role("admin")
router = APIRouter(prefix="/admin", tags=["admin"])


def _page(page: int, size: int):
    return (page - 1) * size, size


# ---------- analytics ----------

@router.get("/analytics")
def analytics(db: Session = Depends(get_db), _: User = Depends(staff)):
    def n(stmt):
        return db.scalar(stmt) or 0

    active = ("open", "claim_pending")
    root = aliased(Category)
    leaf = aliased(Category)
    by_category = db.execute(
        select(root.name, func.count(Item.id)).select_from(Item)
        .join(leaf, leaf.id == Item.category_id).join(root, root.id == func.coalesce(leaf.parent_id, leaf.id))
        .where(Item.status.in_(active)).group_by(root.name).order_by(func.count(Item.id).desc())
    ).all()
    by_country = db.execute(
        select(Item.country_code, func.count(Item.id)).where(Item.status.in_(active))
        .group_by(Item.country_code).order_by(func.count(Item.id).desc()).limit(10)
    ).all()
    avg_seconds = db.scalar(select(func.avg(func.extract("epoch", Item.resolved_at - Item.created_at)))
                            .where(Item.status == "returned", Item.resolved_at.is_not(None)))
    return {
        "active_lost": n(select(func.count()).select_from(Item).where(Item.report_type == "LOST", Item.status.in_(active))),
        "active_found": n(select(func.count()).select_from(Item).where(Item.report_type == "FOUND", Item.status.in_(active))),
        "returned": n(select(func.count()).select_from(Item).where(Item.status == "returned")),
        "claims_awaiting_review": n(select(func.count()).select_from(Claim).where(Claim.status.in_(("pending", "info_requested")))),
        "open_flags": n(select(func.count()).select_from(Flag).where(Flag.status == "open")),
        "open_appeals": n(select(func.count()).select_from(Appeal).where(Appeal.status == "open")),
        "users_total": n(select(func.count()).select_from(User)),
        "users_new_30d": n(select(func.count()).select_from(User).where(User.created_at >= now_utc() - timedelta(days=30))),
        "avg_hours_to_resolution": round(float(avg_seconds) / 3600, 1) if avg_seconds is not None else None,
        "by_category": [{"name": a, "count": b} for a, b in by_category],
        "by_country": [{"country": a, "count": b} for a, b in by_country],
    }


# ---------- abuse reports (flags) ----------

def _flag_view(db: Session, f: Flag) -> dict:
    reporter = db.get(User, f.reporter_user_id)
    target: dict = {"type": f.target_type, "id": f.target_id, "label": None, "status": None, "snippet": None}
    tid = uuid.UUID(f.target_id)
    if f.target_type == "item":
        item = db.get(Item, tid)
        if item:
            target.update(label=item.title, status=item.status)
    elif f.target_type == "user":
        user = db.get(User, tid)
        if user:
            target.update(label=user.display_name, status=user.account_status)
    elif f.target_type == "claim":
        claim = db.get(Claim, tid)
        if claim:
            target.update(label=db.get(Item, claim.item_id).title, status=claim.status)
    elif f.target_type == "message":
        # Staff read message text ONLY because someone flagged it (PRD 6.8).
        msg = db.get(Message, tid)
        if msg:
            target.update(label="Handover message", snippet=msg.body)
    elif f.target_type == "item_response":
        resp = db.get(ItemResponse, tid)
        if resp:
            target.update(label="Finder response", snippet=resp.message, status=resp.status)
    return {"id": str(f.id), "reason": f.reason, "details": f.details, "status": f.status,
            "resolution_note": f.resolution_note, "created_at": f.created_at, "reporter": reporter.display_name,
            "target": target}


@router.get("/reports")
def list_reports(status: Literal["open", "resolved", "dismissed"] = "open", page: int = Query(1, ge=1),
                 page_size: int = Query(20, ge=1, le=50), db: Session = Depends(get_db), _: User = Depends(staff)):
    stmt = select(Flag).where(Flag.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    off, lim = _page(page, page_size)
    rows = db.scalars(stmt.order_by(Flag.created_at.asc()).offset(off).limit(lim)).all()
    return {"items": [_flag_view(db, f) for f in rows], "total": total, "page": page, "page_size": page_size}


@router.patch("/reports/{flag_id}")
def review_report(flag_id: uuid.UUID, body: FlagReview, db: Session = Depends(get_db), actor: User = Depends(staff)):
    flag = db.get(Flag, flag_id)
    if flag is None:
        raise HTTPException(status_code=404, detail="not_found")
    if flag.status != "open":
        raise HTTPException(status_code=409, detail="already_reviewed")
    flag.status, flag.resolution_note = body.status, body.note
    flag.reviewed_by_user_id, flag.reviewed_at = actor.id, now_utc()
    audit.log(db, actor, f"flag.{body.status}", "flag", flag.id, body.note,
              {"target_type": flag.target_type, "target_id": flag.target_id})
    db.commit()
    return _flag_view(db, flag)


# ---------- items ----------

@router.get("/items", response_model=Page[ItemSummary])
def admin_items(q: str | None = Query(None, max_length=100), status: str | None = None,
                type: Literal["LOST", "FOUND"] | None = None, flagged_only: bool = False,
                page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50),
                db: Session = Depends(get_db), actor: User = Depends(staff)):
    stmt = select(Item)
    if q:
        stmt = stmt.where(Item.title.ilike("%" + q.replace("%", "").replace("_", "") + "%"))
    if status:
        stmt = stmt.where(Item.status == status)
    if type:
        stmt = stmt.where(Item.report_type == type)
    if flagged_only:
        stmt = stmt.where(Item.risk_score > 0)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    off, lim = _page(page, page_size)
    rows = db.scalars(stmt.order_by(Item.created_at.desc()).options(selectinload(Item.images), selectinload(Item.category))
                      .offset(off).limit(lim)).all()
    return Page(items=[serialize.item_summary(i, actor) for i in rows], total=total, page=page, page_size=page_size)


@router.patch("/items/{item_id}/status")
def moderate_item(item_id: uuid.UUID, body: ItemModeration, background: BackgroundTasks,
                  db: Session = Depends(get_db), actor: User = Depends(staff)):
    item = db.get(Item, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="not_found")
    if body.action == "restore":
        if item.status not in ("hidden", "removed") or not item.previous_status:
            raise HTTPException(status_code=409, detail="invalid_status_change")
        if item.status == "removed" and item.moderated_at is None:
            raise HTTPException(status_code=409, detail="invalid_status_change")  # owner-deleted: stays deleted
        item_status.change_status(db, item, item.previous_status, actor=actor, trigger="moderator_restore", reason=body.reason)
    else:
        to = "hidden" if body.action == "hide" else "removed"
        item_status.change_status(db, item, to, actor=actor, trigger=f"moderator_{body.action}",
                                  reason=body.reason, moderated=True)
        owner = db.get(User, item.created_by_user_id)
        notify(background, owner, f'Your report was {to}',
               f'A moderator {to} your report "{item.title}". Reason: {body.reason}\n'
               "If you think this is a mistake, you can appeal from the report page.", f"/items/{item.id}")
    db.commit()
    return {"status": item.status}


# ---------- claims (dispute review) ----------

@router.get("/claims", response_model=Page[ClaimSummary])
def admin_claims(status: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50),
                 db: Session = Depends(get_db), _: User = Depends(staff)):
    stmt = select(Claim)
    if status:
        stmt = stmt.where(Claim.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    off, lim = _page(page, page_size)
    rows = db.scalars(stmt.order_by(Claim.updated_at.desc()).offset(off).limit(lim)).all()
    out = []
    for c in rows:
        item = db.scalar(select(Item).where(Item.id == c.item_id).options(selectinload(Item.images)))
        out.append(ClaimSummary(id=c.id, status=c.status, created_at=c.created_at, updated_at=c.updated_at,
                                claimant_display_name=db.get(User, c.claimant_user_id).display_name, item=_item_ref(item)))
    return Page(items=out, total=total, page=page, page_size=page_size)


# ---------- users ----------

def _user_row(u: User) -> dict:
    return {"id": str(u.id), "display_name": u.display_name, "email": u.email, "role": u.role,
            "account_status": u.account_status, "email_verified": u.email_verified, "created_at": u.created_at}


@router.get("/users")
def admin_users(q: str | None = Query(None, max_length=100), role: str | None = None,
                account_status: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=50),
                db: Session = Depends(get_db), _: User = Depends(staff)):
    stmt = select(User)
    if q:
        like = "%" + q.replace("%", "").replace("_", "") + "%"
        stmt = stmt.where(User.email.ilike(like) | User.display_name.ilike(like))
    if role:
        stmt = stmt.where(User.role == role)
    if account_status:
        stmt = stmt.where(User.account_status == account_status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    off, lim = _page(page, page_size)
    rows = db.scalars(stmt.order_by(User.created_at.desc()).offset(off).limit(lim)).all()
    return {"items": [_user_row(u) for u in rows], "total": total, "page": page, "page_size": page_size}


@router.patch("/users/{user_id}/status")
def set_user_status(user_id: uuid.UUID, body: UserStatusIn, background: BackgroundTasks,
                    db: Session = Depends(get_db), actor: User = Depends(staff)):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="not_found")
    if target.id == actor.id:
        raise HTTPException(status_code=403, detail="forbidden")
    if target.role != "user" and actor.role != "admin":
        raise HTTPException(status_code=403, detail="forbidden")  # only admins act on staff accounts
    if target.account_status == "deactivated":
        raise HTTPException(status_code=409, detail="invalid_status_change")
    target.account_status = body.account_status
    if body.account_status == "suspended":
        db.execute(update(RefreshToken).where(RefreshToken.user_id == target.id, RefreshToken.revoked_at.is_(None))
                   .values(revoked_at=now_utc()))
        notify(background, target, "Your account was suspended", f"Reason: {body.reason}")
    audit.log(db, actor, f"user.{body.account_status}", "user", target.id, body.reason)
    db.commit()
    return _user_row(target)


@router.patch("/users/{user_id}/role")
def set_user_role(user_id: uuid.UUID, body: UserRoleIn, db: Session = Depends(get_db), actor: User = Depends(admin_only)):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="not_found")
    if target.id == actor.id:
        raise HTTPException(status_code=403, detail="forbidden")  # no locking yourself out
    old, target.role = target.role, body.role
    audit.log(db, actor, "user.role_changed", "user", target.id, None, {"from": old, "to": body.role})
    db.commit()
    return _user_row(target)


# ---------- audit log and appeals ----------

@router.get("/audit-logs")
def audit_logs(action: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=100),
               db: Session = Depends(get_db), _: User = Depends(admin_only)):
    stmt = select(AuditLog)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    off, lim = _page(page, page_size)
    rows = db.scalars(stmt.order_by(AuditLog.created_at.desc()).offset(off).limit(lim)).all()
    items = []
    for r in rows:
        actor = db.get(User, r.actor_user_id) if r.actor_user_id else None
        items.append({"id": str(r.id), "actor": actor.display_name if actor else "system", "action": r.action,
                      "target_type": r.target_type, "target_id": r.target_id, "reason": r.reason,
                      "details": r.details, "created_at": r.created_at})
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/appeals")
def list_appeals(status: Literal["open", "accepted", "rejected"] = "open", db: Session = Depends(get_db),
                 _: User = Depends(staff)):
    rows = db.scalars(select(Appeal).where(Appeal.status == status).order_by(Appeal.created_at)).all()
    out = []
    for a in rows:
        item = db.get(Item, a.item_id)
        out.append({"id": str(a.id), "message": a.message, "status": a.status, "created_at": a.created_at,
                    "user": db.get(User, a.user_id).display_name, "item_id": str(item.id), "item_title": item.title,
                    "item_status": item.status, "item_status_reason": item.status_reason})
    return out


@router.patch("/appeals/{appeal_id}")
def review_appeal(appeal_id: uuid.UUID, body: AppealReview, background: BackgroundTasks,
                  db: Session = Depends(get_db), actor: User = Depends(staff)):
    appeal = db.get(Appeal, appeal_id)
    if appeal is None:
        raise HTTPException(status_code=404, detail="not_found")
    if appeal.status != "open":
        raise HTTPException(status_code=409, detail="already_reviewed")
    item = db.get(Item, appeal.item_id)
    if body.status == "accepted" and item.status in ("hidden", "removed") and item.previous_status:
        item_status.change_status(db, item, item.previous_status, actor=actor, trigger="appeal_accepted", reason=body.note)
    appeal.status, appeal.resolution_note = body.status, body.note
    appeal.reviewed_by_user_id, appeal.reviewed_at = actor.id, now_utc()
    audit.log(db, actor, f"appeal.{body.status}", "appeal", appeal.id, body.note, {"item_id": str(item.id)})
    db.commit()
    notify(background, db.get(User, appeal.user_id), f"Your appeal was {body.status}",
           f'Decision on "{item.title}": {body.note}', f"/items/{item.id}")
    return {"status": appeal.status}


# ---------- categories, locations, platform settings ----------

class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    parent_id: int | None = None
    is_active: bool = True
    is_high_risk: bool = False
    is_blocked: bool = False
    sort_order: int = 0


class CategoryPatch(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    is_active: bool | None = None
    is_high_risk: bool | None = None
    is_blocked: bool | None = None
    sort_order: int | None = None


@router.get("/categories")
def admin_list_categories(db: Session = Depends(get_db), _: User = Depends(admin_only)):
    rows = db.scalars(select(Category).order_by(Category.sort_order, Category.id)).all()
    return [
        {"id": c.id, "name": c.name, "parent_id": c.parent_id, "is_active": c.is_active,
         "is_high_risk": c.is_high_risk, "is_blocked": c.is_blocked, "sort_order": c.sort_order}
        for c in rows
    ]


@router.post("/categories", status_code=201)
def admin_create_category(body: CategoryIn, db: Session = Depends(get_db), actor: User = Depends(admin_only)):
    cat = Category(**body.model_dump())
    db.add(cat)
    db.flush()
    audit.log(db, actor, "category.created", "category", cat.id, None, body.model_dump())
    db.commit()
    return {"id": cat.id, "name": cat.name, "parent_id": cat.parent_id, "is_active": cat.is_active,
            "is_high_risk": cat.is_high_risk, "is_blocked": cat.is_blocked, "sort_order": cat.sort_order}


@router.patch("/categories/{category_id}")
def admin_update_category(category_id: int, body: CategoryPatch, db: Session = Depends(get_db), actor: User = Depends(admin_only)):
    cat = db.get(Category, category_id)
    if cat is None:
        raise HTTPException(status_code=404, detail="not_found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(cat, k, v)
    audit.log(db, actor, "category.updated", "category", cat.id, None, body.model_dump(exclude_unset=True))
    db.commit()
    return {"id": cat.id, "name": cat.name, "parent_id": cat.parent_id, "is_active": cat.is_active,
            "is_high_risk": cat.is_high_risk, "is_blocked": cat.is_blocked, "sort_order": cat.sort_order}


class LocationIn(BaseModel):
    parent_id: int | None = None
    type: Literal["country", "region", "city"]
    name: str = Field(min_length=1, max_length=120)
    country_code: str = Field(pattern=r"^[A-Za-z]{2}$")
    timezone: str = Field(default="UTC", max_length=64)
    latitude: float | None = None
    longitude: float | None = None


@router.post("/locations", status_code=201)
def admin_create_location(body: LocationIn, db: Session = Depends(get_db), actor: User = Depends(admin_only)):
    data = body.model_dump()
    data["country_code"] = data["country_code"].upper()
    loc = Location(**data)
    db.add(loc)
    db.flush()
    audit.log(db, actor, "location.created", "location", loc.id, None, data)
    db.commit()
    return {"id": loc.id, "name": loc.name, "type": loc.type, "country_code": loc.country_code,
            "timezone": loc.timezone, "latitude": loc.latitude, "longitude": loc.longitude, "is_active": loc.is_active}


class SettingValueIn(BaseModel):
    value: dict


@router.get("/settings")
def admin_get_settings(db: Session = Depends(get_db), _: User = Depends(admin_only)):
    rows = db.scalars(select(PlatformSetting).order_by(PlatformSetting.key)).all()
    return {r.key: r.value for r in rows}


@router.put("/settings/{key}")
def admin_set_setting(key: str, body: SettingValueIn, db: Session = Depends(get_db), actor: User = Depends(admin_only)):
    row = db.get(PlatformSetting, key)
    if row is None:
        row = PlatformSetting(key=key, value=body.value, updated_by_user_id=actor.id)
        db.add(row)
    else:
        row.value = body.value
        row.updated_by_user_id = actor.id
    audit.log(db, actor, "setting.updated", "setting", key, None, body.value)
    db.commit()
    return {"key": row.key, "value": row.value}
