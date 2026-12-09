"""Scheduled work. Run daily:  python -m app.cli expire-items   (Windows Task Scheduler / cron)."""
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Claim, Item, User
from app.security import now_utc
from app.services import email as email_service
from app.services import item_status

REMINDER_DAYS = 7


def _mail(user: User, subject: str, body: str, item: Item) -> None:
    email_service.send_email(
        user.email, subject,
        f"Hi {user.display_name},\n\n{body}\n\nOpen it here: {settings.frontend_url}/items/{item.id}\n\n- Lost & Found",
    )


def run_expiry(db: Session) -> dict:
    now = now_utc()
    expired = reminded = 0

    due = db.scalars(select(Item).where(Item.status.in_(("open", "claim_pending")), Item.expires_at <= now)).all()
    for item in due:
        if item.status == "claim_pending" and db.scalar(
                select(Claim.id).where(Claim.item_id == item.id, Claim.status == "approved").limit(1)):
            continue  # an approved handover is in progress: do not expire it under their feet
        item_status.change_status(db, item, "expired", actor=None, trigger="expiry_job")
        _mail(db.get(User, item.created_by_user_id), "Your report expired",
              f'Your report "{item.title}" expired. You can reopen it within {settings.reopen_window_days} days.', item)
        expired += 1

    soon = db.scalars(select(Item).where(
        Item.status == "open", Item.expires_at > now, Item.expires_at <= now + timedelta(days=REMINDER_DAYS),
        Item.expiry_reminder_sent_at.is_(None))).all()
    for item in soon:
        _mail(db.get(User, item.created_by_user_id), "Your report expires soon",
              f'Your report "{item.title}" expires in less than {REMINDER_DAYS} days. '
              "If it is still active, you can close and reopen it later; if it is resolved, please mark it so.", item)
        item.expiry_reminder_sent_at = now
        reminded += 1
    db.commit()
    return {"expired": expired, "reminded": reminded}
