import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app import rate_limit
from app.database import get_db
from app.deps import get_current_user, is_staff, require_verified
from app.models import ACTIVE_CLAIM_STATUSES, Claim, ClaimEvent, Conversation, Handover, Item, Notification, User
from app.routers.items import load_item
from app.schemas_reports import (
    ClaimCreate, ClaimDecision, ClaimEventOut, ClaimItemRef, ClaimOut, ClaimRespond, ClaimSummary, HandoverOut,
)
from app.security import hash_token, now_utc
from app.services import audit, item_status
from app.services.notifications import notify, notify_in_app

router = APIRouter(tags=["claims"])


# ---------- helpers ----------

def _item_ref(item: Item) -> ClaimItemRef:
    imgs = [i for i in item.images if i.moderation_status == "approved"]
    return ClaimItemRef(id=item.id, title=item.title, report_type=item.report_type, status=item.status,
                        thumb_url=f"/media/{imgs[0].storage_key}_t.jpg" if imgs else None)


def _load_claim(db: Session, claim_id: uuid.UUID, viewer: User) -> tuple[Claim, Item, str]:
    claim = db.scalar(select(Claim).where(Claim.id == claim_id).options(
        selectinload(Claim.events), selectinload(Claim.handover)))
    item = db.scalar(select(Item).where(Item.id == claim.item_id).options(selectinload(Item.images))) if claim else None
    role = None
    if claim and item:
        if viewer.id == claim.claimant_user_id:
            role = "claimant"
        elif viewer.id == item.created_by_user_id:
            role = "finder"
        elif is_staff(viewer):
            role = "moderator"
    if role is None:
        raise HTTPException(status_code=404, detail="not_found")  # not your claim: it does not exist for you
    return claim, item, role


def _event(db: Session, claim: Claim, actor: User | None, event_type: str, note: str | None = None) -> None:
    db.add(ClaimEvent(claim_id=claim.id, actor_user_id=actor.id if actor else None, event_type=event_type, note=note))


def _refresh_item_state(db: Session, item: Item, actor: User | None) -> None:
    """When no active claim is left, the report is open again."""
    if item.status != "claim_pending":
        return
    db.flush()  # sessions here do not auto-flush: write the claim's new status before we count claims
    still_active = db.scalar(select(Claim.id).where(
        Claim.item_id == item.id, Claim.status.in_(ACTIVE_CLAIM_STATUSES)).limit(1))
    if still_active is None:
        item_status.change_status(db, item, "open", actor=actor, trigger="claims_cleared")


def claim_out(db: Session, claim: Claim, item: Item, role: str) -> ClaimOut:
    claimant = db.get(User, claim.claimant_user_id)
    conv = db.scalar(select(Conversation.id).where(Conversation.related_claim_id == claim.id))
    events = []
    for e in claim.events:
        if e.actor_user_id is None:
            actor = "system"
        elif e.actor_user_id == claim.claimant_user_id:
            actor = "claimant"
        elif e.actor_user_id == item.created_by_user_id:
            actor = "finder"
        else:
            actor = "moderator"
        events.append(ClaimEventOut(event_type=e.event_type, note=e.note, actor_role=actor, created_at=e.created_at))
    h = claim.handover
    otp_code = None
    if h and role == "claimant" and h.otp_code_hash and h.otp_verified_at is None:
        if h.otp_expires_at is None or h.otp_expires_at >= now_utc():
            n = db.scalar(
                select(Notification)
                .where(
                    Notification.user_id == claim.claimant_user_id,
                    Notification.type == "handover_otp",
                    Notification.link == f"/claims/{claim.id}",
                )
                .order_by(Notification.created_at.desc())
                .limit(1)
            )
            candidate = (n.payload or {}).get("otp_code") if n else None
            if candidate and hash_token(str(candidate)) == h.otp_code_hash:
                otp_code = str(candidate)
    return ClaimOut(
        id=claim.id, status=claim.status, answers=claim.answers, message=claim.message,
        decision_reason=claim.decision_reason, created_at=claim.created_at, updated_at=claim.updated_at,
        claimant_display_name=claimant.display_name, item=_item_ref(item), viewer_role=role, events=events,
        handover=HandoverOut(
            status=h.status, finder_confirmed_at=h.finder_confirmed_at,
            claimant_confirmed_at=h.claimant_confirmed_at, completed_at=h.completed_at,
            otp_pending=bool(h.otp_code_hash and h.otp_verified_at is None),
            otp_verified_at=h.otp_verified_at,
            otp_code=otp_code,
        ) if h else None,
        conversation_id=conv,
    )


def _fresh(db: Session, claim_id: uuid.UUID, user: User) -> ClaimOut:
    db.expire_all()
    claim, item, role = _load_claim(db, claim_id, user)
    return claim_out(db, claim, item, role)


# ---------- create / list ----------

@router.post("/items/{item_id}/claims", status_code=201, response_model=ClaimOut)
def create_claim(item_id: uuid.UUID, body: ClaimCreate, background: BackgroundTasks,
                 user: User = Depends(require_verified), db: Session = Depends(get_db)):
    rate_limit.hit(f"claim:{user.id}", 5, 3600)
    item = load_item(db, item_id, user)
    if item.report_type != "FOUND" or item.status not in ("open", "claim_pending"):
        raise HTTPException(status_code=409, detail="claims_not_open")
    if item.created_by_user_id == user.id:
        raise HTTPException(status_code=409, detail="own_item")  # business rule 2
    questions = list(item.private.verification_questions) if item.private else []
    if len(body.answers) != len(questions):
        raise HTTPException(status_code=422, detail="answers_mismatch")
    claim = Claim(
        item_id=item.id, claimant_user_id=user.id, message=body.message,
        answers=[{"question": q, "answer": a} for q, a in zip(questions, body.answers)],
    )
    db.add(claim)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="claim_exists") from None
    _event(db, claim, user, "submitted")
    if item.status == "open":
        item_status.change_status(db, item, "claim_pending", actor=user, trigger="claim_submitted")
    finder = db.get(User, item.created_by_user_id)
    notify(background, finder, "New claim on your found item",
           f'Someone submitted a claim for "{item.title}". Review their answers and decide.', f"/claims/{claim.id}",
           db=db, notif_type="claim")
    db.commit()
    return _fresh(db, claim.id, user)


@router.get("/claims/mine", response_model=list[ClaimSummary])
def my_claims(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    claims = db.scalars(select(Claim).where(Claim.claimant_user_id == user.id).order_by(Claim.created_at.desc()).limit(100)).all()
    out = []
    for c in claims:
        item = db.scalar(select(Item).where(Item.id == c.item_id).options(selectinload(Item.images)))
        out.append(ClaimSummary(id=c.id, status=c.status, created_at=c.created_at, updated_at=c.updated_at,
                                claimant_display_name=user.display_name, item=_item_ref(item)))
    return out


@router.get("/items/{item_id}/claims", response_model=list[ClaimSummary])
def item_claims(item_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    item = load_item(db, item_id, user)
    if item.created_by_user_id != user.id and not is_staff(user):
        raise HTTPException(status_code=404, detail="not_found")
    claims = db.scalars(select(Claim).where(Claim.item_id == item.id).order_by(Claim.created_at.desc())).all()
    out = []
    for c in claims:
        claimant = db.get(User, c.claimant_user_id)
        out.append(ClaimSummary(id=c.id, status=c.status, created_at=c.created_at, updated_at=c.updated_at,
                                claimant_display_name=claimant.display_name, item=_item_ref(item)))
    return out


@router.get("/claims/{claim_id}", response_model=ClaimOut)
def read_claim(claim_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    claim, item, role = _load_claim(db, claim_id, user)
    return claim_out(db, claim, item, role)


# ---------- decisions ----------

@router.patch("/claims/{claim_id}/decision", response_model=ClaimOut)
def decide_claim(claim_id: uuid.UUID, body: ClaimDecision, background: BackgroundTasks,
                 user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    claim, item, role = _load_claim(db, claim_id, user)
    if role == "claimant" or claim.claimant_user_id == user.id:
        raise HTTPException(status_code=403, detail="forbidden")  # nobody reviews their own claim
    claimant = db.get(User, claim.claimant_user_id)

    if body.decision == "approve":
        if claim.status not in ("pending", "info_requested") or item.status != "claim_pending":
            raise HTTPException(status_code=409, detail="invalid_claim_state")
        if db.scalar(select(Claim.id).where(Claim.item_id == item.id, Claim.status == "approved").limit(1)):
            raise HTTPException(status_code=409, detail="already_approved")  # only one return outcome (rule 5)
        claim.status, claim.reviewer_user_id, claim.decision_reason = "approved", user.id, body.note
        db.add(Handover(claim_id=claim.id))
        db.add(Conversation(related_item_id=item.id, related_claim_id=claim.id))
        _event(db, claim, user, "approved", body.note)
        for other in db.scalars(select(Claim).where(
                Claim.item_id == item.id, Claim.id != claim.id, Claim.status.in_(("pending", "info_requested")))).all():
            other.status, other.decision_reason = "rejected", "Another claim was approved for this item."
            _event(db, other, None, "rejected", other.decision_reason)
            notify(background, db.get(User, other.claimant_user_id), "Your claim was not approved",
                   f'Another claim was approved for "{item.title}".', f"/claims/{other.id}",
                   db=db, notif_type="claim")
        audit.log(db, user, "claim.approved", "claim", claim.id, body.note)
        notify(background, claimant, "Your claim was approved",
               f'Your claim for "{item.title}" was approved. Arrange a safe handover in the claim page.', f"/claims/{claim.id}",
               db=db, notif_type="claim")

    elif body.decision == "reject":
        if not body.note:
            raise HTTPException(status_code=422, detail="note_required")
        if claim.status not in ACTIVE_CLAIM_STATUSES or (claim.handover and claim.handover.status == "completed"):
            raise HTTPException(status_code=409, detail="invalid_claim_state")
        if claim.handover and claim.handover.status == "arranging":
            claim.handover.status = "cancelled"
        claim.status, claim.reviewer_user_id, claim.decision_reason = "rejected", user.id, body.note
        _event(db, claim, user, "rejected", body.note)
        audit.log(db, user, "claim.rejected", "claim", claim.id, body.note)
        _refresh_item_state(db, item, user)
        notify(background, claimant, "Your claim was not approved",
               f'Your claim for "{item.title}" was not approved. Reason: {body.note}', f"/claims/{claim.id}",
               db=db, notif_type="claim")

    else:  # request_info
        if not body.note:
            raise HTTPException(status_code=422, detail="note_required")
        if claim.status != "pending" or item.status != "claim_pending":
            raise HTTPException(status_code=409, detail="invalid_claim_state")
        claim.status, claim.reviewer_user_id = "info_requested", user.id
        _event(db, claim, user, "info_requested", body.note)
        notify(background, claimant, "More information needed for your claim",
               f'The finder of "{item.title}" asks: {body.note}', f"/claims/{claim.id}",
               db=db, notif_type="claim")

    db.commit()
    return _fresh(db, claim.id, user)


@router.post("/claims/{claim_id}/respond", response_model=ClaimOut)
def respond_to_info_request(claim_id: uuid.UUID, body: ClaimRespond, background: BackgroundTasks,
                            user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    claim, item, role = _load_claim(db, claim_id, user)
    if role != "claimant" or claim.status != "info_requested":
        raise HTTPException(status_code=409, detail="invalid_claim_state")
    claim.status = "pending"
    _event(db, claim, user, "info_provided", body.message)
    notify(background, db.get(User, item.created_by_user_id), "A claimant sent more information",
           f'The claimant for "{item.title}" answered your question.', f"/claims/{claim.id}",
           db=db, notif_type="claim")
    db.commit()
    return _fresh(db, claim.id, user)


@router.post("/claims/{claim_id}/withdraw", response_model=ClaimOut)
def withdraw_claim(claim_id: uuid.UUID, background: BackgroundTasks,
                   user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    claim, item, role = _load_claim(db, claim_id, user)
    if role != "claimant":
        raise HTTPException(status_code=403, detail="forbidden")
    if claim.status not in ACTIVE_CLAIM_STATUSES or (claim.handover and claim.handover.status == "completed"):
        raise HTTPException(status_code=409, detail="invalid_claim_state")
    if claim.handover and claim.handover.status == "arranging":
        claim.handover.status = "cancelled"
    claim.status = "withdrawn"
    _event(db, claim, user, "withdrawn")
    _refresh_item_state(db, item, user)
    notify(background, db.get(User, item.created_by_user_id), "A claim was withdrawn",
           f'A claim on "{item.title}" was withdrawn.', f"/items/{item.id}",
           db=db, notif_type="claim")
    db.commit()
    return _fresh(db, claim.id, user)


@router.post("/claims/{claim_id}/handover/confirm", response_model=ClaimOut)
def confirm_handover(claim_id: uuid.UUID, background: BackgroundTasks,
                     user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Only the finder returning the item confirms the handover. That resolves the report."""
    claim, item, role = _load_claim(db, claim_id, user)
    if role not in ("finder", "moderator"):
        raise HTTPException(status_code=403, detail="forbidden")
    h = claim.handover
    if claim.status != "approved" or h is None or h.status != "arranging":
        raise HTTPException(status_code=409, detail="invalid_claim_state")
    if item.status != "claim_pending":
        raise HTTPException(status_code=409, detail="report_locked")
    now = now_utc()
    h.finder_confirmed_at = now
    h.status, h.completed_at = "completed", now
    _event(db, claim, user, "handover_completed")
    item_status.change_status(db, item, "returned", actor=user, trigger="handover_confirmed")
    audit.log(db, user, "handover.completed", "claim", claim.id)
    notify(background, db.get(User, claim.claimant_user_id), "Handover confirmed",
           f'The handover of "{item.title}" was confirmed. The report is now resolved.', f"/claims/{claim.id}",
           db=db, notif_type="claim")
    db.commit()
    return _fresh(db, claim.id, user)


class VerifyOtpIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


@router.post("/claims/{claim_id}/handover/otp")
def generate_handover_otp(claim_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Finder generates a 6-digit OTP and sends it to the claimant for in-person verification."""
    claim, item, role = _load_claim(db, claim_id, user)
    if role not in ("finder", "moderator"):
        raise HTTPException(status_code=403, detail="forbidden")
    h = claim.handover
    if claim.status != "approved" or h is None or h.status != "arranging":
        raise HTTPException(status_code=409, detail="invalid_claim_state")
    code = f"{secrets.randbelow(1000000):06d}"
    h.otp_code_hash = hash_token(code)
    h.otp_expires_at = now_utc() + timedelta(minutes=15)
    h.otp_verified_at = None
    _event(db, claim, user, "handover_otp_generated")
    notify_in_app(
        db,
        db.get(User, claim.claimant_user_id),
        "handover_otp",
        "Your handover one-time passcode",
        f'Your 6-digit handover passcode for "{item.title}" is {code}. Tell this code to the finder in person when collecting the item.',
        f"/claims/{claim.id}",
        payload={"otp_code": code},
    )
    db.commit()
    return {"sent": True, "expires_at": h.otp_expires_at}


@router.post("/claims/{claim_id}/handover/verify-otp", response_model=ClaimOut)
def verify_handover_otp(
    claim_id: uuid.UUID, body: VerifyOtpIn,
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    claim, item, role = _load_claim(db, claim_id, user)
    if role not in ("finder", "moderator"):
        raise HTTPException(status_code=403, detail="forbidden")
    h = claim.handover
    if claim.status != "approved" or h is None or h.status != "arranging" or not h.otp_code_hash:
        raise HTTPException(status_code=409, detail="invalid_claim_state")
    if h.otp_expires_at and h.otp_expires_at < now_utc():
        raise HTTPException(status_code=400, detail="otp_expired")
    if hash_token(body.code) != h.otp_code_hash:
        raise HTTPException(status_code=400, detail="otp_invalid")
    h.otp_verified_at = now_utc()
    _event(db, claim, user, "handover_otp_verified")
    db.commit()
    return _fresh(db, claim.id, user)
