"""Email and in-app notifications (PRD 6.9). Never contain anyone's contact details."""
from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Notification, User
from app.services import email as email_service


def notify_in_app(
    db: Session, user: User, notif_type: str, title: str, body: str,
    link: str | None = None, payload: dict | None = None,
) -> Notification:
    n = Notification(
        user_id=user.id, type=notif_type, title=title[:200], body=body,
        link=link, payload=payload or {},
    )
    db.add(n)
    return n


def notify(
    background: BackgroundTasks, user: User, subject: str, body: str, path: str | None = None,
    *, db: Session | None = None, notif_type: str = "general", essential: bool = True,
) -> None:
    if db is not None:
        notify_in_app(db, user, notif_type, subject, body, path)
    if not settings.email_notifications_enabled:
        return
    prefs = user.notification_preferences or {}
    if not essential and prefs.get(f"email_{notif_type}") is False:
        return
    text = f"Hi {user.display_name},\n\n{body}\n"
    if path:
        text += f"\nOpen it here: {settings.frontend_url}{path}\n"
    text += "\n- Lost & Found"
    background.add_task(email_service.send_email, user.email, subject, text)
