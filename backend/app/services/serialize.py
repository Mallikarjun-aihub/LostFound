"""Turns database rows into API responses. The rule that keeps private data private:
`private` is filled ONLY for the owner and moderators."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.deps import is_staff
from app.models import ACTIVE_CLAIM_STATUSES, Claim, Item, User
from app.schemas_reports import CategoryOut, ImageOut, ItemOut, ItemSummary, PrivateOut


def _approx_coord(val: float | None) -> float | None:
    """Round coordinates to 2 decimal places (~1.1 km) so exact addresses are never exposed (PRD 6.10)."""
    return round(val, 2) if val is not None else None


def image_out(img) -> ImageOut:
    return ImageOut(
        id=img.id, url=f"/media/{img.storage_key}.jpg", thumb_url=f"/media/{img.storage_key}_t.jpg",
        width=img.width, height=img.height,
    )


def _visible_images(item: Item):
    return [i for i in item.images if i.moderation_status == "approved"]


def item_summary(item: Item, viewer: User | None, distance_km: float | None = None) -> ItemSummary:
    imgs = _visible_images(item)
    return ItemSummary(
        id=item.id, report_type=item.report_type, title=item.title, category_name=item.category.name,
        city=item.city, country_code=item.country_code, event_at=item.event_at, status=item.status,
        created_at=item.created_at, thumb_url=f"/media/{imgs[0].storage_key}_t.jpg" if imgs else None,
        is_mine=bool(viewer and viewer.id == item.created_by_user_id),
        latitude=_approx_coord(item.latitude), longitude=_approx_coord(item.longitude),
        distance_km=round(distance_km, 1) if distance_km is not None else None,
        qr_token=item.qr_token,
    )


def item_out(db: Session, item: Item, viewer: User | None) -> ItemOut:
    owner = bool(viewer and viewer.id == item.created_by_user_id)
    staff_viewer = is_staff(viewer)
    privileged = owner or staff_viewer
    private = None
    active_claims = None
    if privileged:
        p = item.private
        private = PrivateOut(
            details=p.details if p else None,
            verification_questions=list(p.verification_questions) if p else [],
        )
        active_claims = db.scalar(
            select(func.count()).select_from(Claim).where(
                Claim.item_id == item.id, Claim.status.in_(ACTIVE_CLAIM_STATUSES)
            )
        )
    return ItemOut(
        id=item.id, report_type=item.report_type, title=item.title, description=item.description,
        category=CategoryOut.model_validate(item.category), event_at=item.event_at,
        country_code=item.country_code, region=item.region, city=item.city,
        approximate_location=item.approximate_location, venue=item.venue,
        latitude=_approx_coord(item.latitude), longitude=_approx_coord(item.longitude),
        organization_id=item.organization_id, qr_token=item.qr_token, reward_note=item.reward_note,
        risk_score=item.risk_score if staff_viewer else None,
        risk_flags=list(item.risk_flags or []) if staff_viewer else None,
        status=item.status, status_reason=item.status_reason if privileged else None,
        created_at=item.created_at, updated_at=item.updated_at, published_at=item.published_at,
        expires_at=item.expires_at if privileged else None, resolved_at=item.resolved_at,
        images=[image_out(i) for i in _visible_images(item)], is_mine=owner,
        private=private, active_claims=active_claims,
    )
