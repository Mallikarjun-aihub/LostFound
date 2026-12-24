"""Release 4: Organization workspaces for campuses, offices, venues, and transport operators (PRD 5, 6.13, 14)."""
import csv
import io
import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import get_current_user, require_verified
from app.models import Item, Organization, OrganizationMember, User
from app.services import serialize

router = APIRouter(prefix="/organizations", tags=["organizations"])


class OrgCreateIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    slug: str = Field(min_length=2, max_length=80, pattern=r"^[a-z0-9-]+$")
    type: Literal["campus", "office", "venue", "transport", "other"] = "other"
    country_code: str = Field(default="XX", pattern=r"^[A-Za-z]{2}$")
    city: str = Field(min_length=1, max_length=100)


class MemberAddIn(BaseModel):
    email: str
    role: Literal["admin", "staff", "member"] = "member"


@router.get("")
def list_organizations(db: Session = Depends(get_db)):
    rows = db.scalars(select(Organization).where(Organization.is_active).order_by(Organization.name)).all()
    return [
        {"id": str(o.id), "name": o.name, "slug": o.slug, "type": o.type,
         "country_code": o.country_code, "city": o.city}
        for o in rows
    ]


@router.get("/mine")
def my_organizations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Organization, OrganizationMember)
        .join(OrganizationMember, OrganizationMember.organization_id == Organization.id)
        .where(OrganizationMember.user_id == user.id, Organization.is_active)
        .order_by(Organization.name)
    ).all()
    return [
        {"id": str(o.id), "name": o.name, "slug": o.slug, "type": o.type,
         "country_code": o.country_code, "city": o.city, "my_role": m.role}
        for o, m in rows
    ]


@router.post("", status_code=201)
def create_organization(body: OrgCreateIn, user: User = Depends(require_verified), db: Session = Depends(get_db)):
    org = Organization(
        name=body.name.strip(),
        slug=re.sub(r"[^a-z0-9-]", "-", body.slug.lower()),
        type=body.type,
        country_code=body.country_code.upper(),
        city=body.city.strip(),
    )
    db.add(org)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="slug_taken") from None
    db.add(OrganizationMember(organization_id=org.id, user_id=user.id, role="admin"))
    db.commit()
    return {"id": str(org.id), "name": org.name, "slug": org.slug, "type": org.type,
            "country_code": org.country_code, "city": org.city, "my_role": "admin"}


def _require_org_staff(db: Session, org_id: uuid.UUID, user: User) -> tuple[Organization, OrganizationMember]:
    org = db.get(Organization, org_id)
    mem = db.get(OrganizationMember, (org_id, user.id)) if org else None
    if org is None or mem is None or mem.role not in ("admin", "staff"):
        raise HTTPException(status_code=404, detail="not_found")
    return org, mem


@router.get("/{org_id}")
def get_organization(org_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    org = db.get(Organization, org_id)
    if org is None or not org.is_active:
        raise HTTPException(status_code=404, detail="not_found")
    mem = db.get(OrganizationMember, (org_id, user.id))
    members = []
    if mem and mem.role in ("admin", "staff"):
        mrows = db.execute(
            select(OrganizationMember, User).join(User, User.id == OrganizationMember.user_id)
            .where(OrganizationMember.organization_id == org_id)
        ).all()
        members = [{"user_id": str(u.id), "display_name": u.display_name, "email": u.email, "role": m.role}
                   for m, u in mrows]
    items = db.scalars(
        select(Item).where(Item.organization_id == org_id, Item.status != "removed")
        .options(selectinload(Item.images), selectinload(Item.category))
        .order_by(Item.created_at.desc()).limit(50)
    ).all()
    return {
        "id": str(org.id), "name": org.name, "slug": org.slug, "type": org.type,
        "country_code": org.country_code, "city": org.city,
        "my_role": mem.role if mem else None,
        "members": members,
        "items": [serialize.item_summary(i, user) for i in items],
    }


@router.post("/{org_id}/members", status_code=201)
def add_member(org_id: uuid.UUID, body: MemberAddIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, actor_mem = _require_org_staff(db, org_id, user)
    if actor_mem.role != "admin":
        raise HTTPException(status_code=403, detail="forbidden")
    target = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if target is None:
        raise HTTPException(status_code=404, detail="user_not_found")
    mem = db.get(OrganizationMember, (org_id, target.id))
    if mem:
        mem.role = body.role
    else:
        db.add(OrganizationMember(organization_id=org_id, user_id=target.id, role=body.role))
    db.commit()
    return {"user_id": str(target.id), "display_name": target.display_name, "role": body.role}


@router.delete("/{org_id}/members/{member_user_id}", status_code=204)
def remove_member(org_id: uuid.UUID, member_user_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _, actor_mem = _require_org_staff(db, org_id, user)
    if actor_mem.role != "admin" or member_user_id == user.id:
        raise HTTPException(status_code=403, detail="forbidden")
    mem = db.get(OrganizationMember, (org_id, member_user_id))
    if mem:
        db.delete(mem)
        db.commit()
    return Response(status_code=204)


@router.delete("/{org_id}", status_code=204)
def delete_organization(org_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    org, actor_mem = _require_org_staff(db, org_id, user)
    if actor_mem.role != "admin":
        raise HTTPException(status_code=403, detail="forbidden")
    org.is_active = False
    db.commit()
    return Response(status_code=204)


@router.get("/{org_id}/export")
def export_org_reports(org_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Exportable CSV reports for authorized organization staff (PRD 6.13, Release 4)."""
    org, _ = _require_org_staff(db, org_id, user)
    items = db.scalars(
        select(Item).where(Item.organization_id == org_id, Item.status != "removed")
        .options(selectinload(Item.category)).order_by(Item.created_at.desc())
    ).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "type", "title", "category", "status", "city", "country_code", "event_at", "created_at"])
    for it in items:
        writer.writerow([
            str(it.id), it.report_type, it.title, it.category.name, it.status,
            it.city, it.country_code, it.event_at.isoformat(), it.created_at.isoformat(),
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{org.slug}-reports.csv"'},
    )
