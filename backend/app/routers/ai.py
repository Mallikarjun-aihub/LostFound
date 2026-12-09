"""Release 3 AI features: listing assistant, visual similarity matching, and help assistant."""
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import get_current_user
from app.models import Category, Item, User
from app.routers.items import can_view, load_item
from app.services import ai, serialize

router = APIRouter(prefix="/ai", tags=["ai"])


class SuggestListingIn(BaseModel):
    title: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=2000)


class HelpQueryIn(BaseModel):
    query: str = Field(min_length=2, max_length=500)


@router.post("/suggest-listing")
def suggest_listing(
    body: SuggestListingIn,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cats = db.scalars(select(Category).where(Category.is_active).order_by(Category.sort_order)).all()
    return ai.suggest_listing_details(body.title, body.description, cats)


@router.post("/help")
def ai_help(body: HelpQueryIn):
    return ai.help_assistant_answer(body.query)


@router.get("/items/{item_id}/similar-visual")
def similar_visual(
    item_id: uuid.UUID,
    db: Session = Depends(get_db),
    viewer: User | None = Depends(get_current_user),
):
    item = load_item(db, item_id, viewer)
    if not item.image_embedding:
        return []
    opposite = "FOUND" if item.report_type == "LOST" else "LOST"
    candidates = db.scalars(
        select(Item).where(
            Item.report_type == opposite,
            Item.status.in_(("open", "claim_pending")),
            Item.image_embedding.is_not(None),
        ).options(selectinload(Item.images), selectinload(Item.category)).limit(100)
    ).all()
    scored = []
    for cand in candidates:
        if not can_view(cand, viewer):
            continue
        sim = ai.cosine_similarity(item.image_embedding, cand.image_embedding)
        if sim >= 0.72:
            scored.append((round(sim, 2), cand))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [
        {"similarity": sim, "advisory_only": True, "item": serialize.item_summary(cand, viewer)}
        for sim, cand in scored[:8]
    ]
