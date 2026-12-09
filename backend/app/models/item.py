import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, CheckConstraint, Computed, DateTime, Float, ForeignKey, Index, Integer, String, Text, Uuid, func,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

ITEM_STATUSES = ("draft", "open", "claim_pending", "returned", "closed", "expired", "hidden", "removed")


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(80))
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # High risk (IDs, cards, cash): photos are not allowed, extra warnings are shown (PRD section 8).
    is_high_risk: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Blocked (weapons, drugs...): cannot be listed; finders are told to contact the authorities.
    is_blocked: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class Item(Base):
    """A lost or found report."""

    __tablename__ = "items"
    __table_args__ = (
        CheckConstraint("report_type IN ('LOST','FOUND')", name="ck_items_report_type"),
        CheckConstraint(
            "status IN ('draft','open','claim_pending','returned','closed','expired','hidden','removed')",
            name="ck_items_status",
        ),
        Index("ix_items_search", "status", "report_type", "created_at"),
        Index("ix_items_location", "country_code", "city"),
        Index("ix_items_search_vector", "search_vector", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    report_type: Mapped[str] = mapped_column(String(5))
    title: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), index=True)
    event_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)  # when lost/found (UTC)
    country_code: Mapped[str] = mapped_column(String(2))
    region: Mapped[str | None] = mapped_column(String(100))
    city: Mapped[str] = mapped_column(String(100))
    approximate_location: Mapped[str | None] = mapped_column(String(200))  # neighbourhood/area, never an exact address
    venue: Mapped[str | None] = mapped_column(String(150))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    organization_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("organizations.id"), index=True)
    qr_token: Mapped[str | None] = mapped_column(String(32), unique=True)
    reward_note: Mapped[str | None] = mapped_column(String(200))
    image_embedding: Mapped[list | None] = mapped_column(JSONB)
    risk_score: Mapped[float] = mapped_column(Float, default=0.0, server_default="0")
    risk_flags: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    status: Mapped[str] = mapped_column(String(20), default="draft", server_default="draft")
    previous_status: Mapped[str | None] = mapped_column(String(20))
    status_reason: Mapped[str | None] = mapped_column(Text)
    status_changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    moderated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expiry_reminder_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    # Postgres keeps this column up to date by itself; it powers fast keyword search.
    search_vector = mapped_column(
        TSVECTOR,
        Computed(
            "to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(description,'') || ' ' || "
            "coalesce(venue,'') || ' ' || coalesce(approximate_location,'') || ' ' || coalesce(city,''))",
            persisted=True,
        ),
    )

    category: Mapped[Category] = relationship()
    images: Mapped[list["ItemImage"]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="ItemImage.position"
    )
    private: Mapped["PrivateItemDetail | None"] = relationship(
        back_populates="item", cascade="all, delete-orphan", uselist=False
    )


class ItemImage(Base):
    __tablename__ = "item_images"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"), index=True)
    storage_key: Mapped[str] = mapped_column(String(40), unique=True)  # random hex; file is <key>.jpg
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    moderation_status: Mapped[str] = mapped_column(String(20), default="approved", server_default="approved")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    item: Mapped[Item] = relationship(back_populates="images")


class PrivateItemDetail(Base):
    """Details that are NEVER public: used to verify ownership (PRD 6.2/6.3)."""

    __tablename__ = "private_item_details"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"), unique=True)
    details: Mapped[str | None] = mapped_column(Text)
    verification_questions: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    item: Mapped[Item] = relationship(back_populates="private")


class ItemResponse(Base):
    """'I may have found this': a finder's private message to the owner of a LOST report (PRD 6.7.1)."""

    __tablename__ = "item_responses"
    __table_args__ = (
        CheckConstraint("status IN ('new','found_report_requested','dismissed')", name="ck_item_responses_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    lost_item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"), index=True)
    responder_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    found_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("items.id"))
    image_storage_key: Mapped[str | None] = mapped_column(String(40))
    message: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(30), default="new", server_default="new")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
