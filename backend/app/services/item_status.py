"""The ONLY place where a report's status may change (PRD 6.4 and business rule 14).
Every change is checked against the allowed transitions and written to the audit log."""
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Item, User
from app.security import now_utc
from app.services import audit

TRANSITIONS: dict[str, set[str]] = {
    "draft": {"open", "removed"},
    "open": {"claim_pending", "closed", "expired", "hidden", "removed", "returned"},
    "claim_pending": {"open", "returned", "expired", "hidden", "removed"},
    "closed": {"open", "hidden", "removed"},
    "expired": {"open", "hidden", "removed"},
    "returned": {"hidden", "removed"},
    "hidden": {"removed"},
    "removed": set(),
}
OFF_STATES = {"hidden", "removed"}


def change_status(
    db: Session, item: Item, to: str, *, actor: User | None, trigger: str,
    reason: str | None = None, moderated: bool = False,
) -> None:
    frm = item.status
    allowed = set(TRANSITIONS.get(frm, set()))
    if frm in OFF_STATES and item.previous_status:
        allowed.add(item.previous_status)  # a moderator restoring the report
    if to not in allowed:
        raise HTTPException(status_code=409, detail="invalid_status_change")

    now = now_utc()
    if to in OFF_STATES and frm not in OFF_STATES:
        item.previous_status = frm
    if frm in OFF_STATES and to not in OFF_STATES:
        item.previous_status = None
        item.moderated_at = None
    if to in OFF_STATES and moderated:
        item.moderated_at = now
    if to == "open" and frm in ("draft", "closed", "expired"):
        # Publishing or re-opening starts a fresh expiry clock.
        if item.published_at is None:
            item.published_at = now
        item.expires_at = now + timedelta(days=settings.item_expiry_days)
        item.expiry_reminder_sent_at = None
    if to == "returned":
        item.resolved_at = now

    item.status = to
    item.status_reason = reason
    item.status_changed_at = now
    audit.log(db, actor, "item.status_changed", "item", item.id, reason,
              {"from": frm, "to": to, "trigger": trigger})
