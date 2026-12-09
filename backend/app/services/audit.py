from sqlalchemy.orm import Session

from app.models import AuditLog, User


def log(db: Session, actor: User | None, action: str, target_type: str, target_id, reason: str | None = None,
        details: dict | None = None) -> None:
    """Add an audit row (committed together with the change it describes)."""
    db.add(
        AuditLog(
            actor_user_id=actor.id if actor else None,
            action=action,
            target_type=target_type,
            target_id=str(target_id),
            reason=reason,
            details=details,
        )
    )
