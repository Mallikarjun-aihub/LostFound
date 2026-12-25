"""Schemas for reports, claims, messages, moderation."""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Text = Annotated[str, StringConstraints(strip_whitespace=True)]


def _no_control_chars(value: str | None) -> str | None:
    if value is not None and any(ord(c) < 32 and c not in "\n\r\t" for c in value):
        raise ValueError("Text contains invalid characters")
    return value


def _blank_to_none(value):
    if isinstance(value, str) and not value.strip():
        return None
    return value


# ---------- reference ----------
class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    parent_id: int | None
    is_high_risk: bool
    is_blocked: bool


# ---------- items ----------
class ItemFields(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=2000)]
    category_id: int
    event_at: datetime
    country_code: Annotated[str, Field(pattern=r"^[A-Za-z]{2}$")] = "XX"
    region: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    city: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    approximate_location: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    venue: Annotated[str, StringConstraints(strip_whitespace=True, max_length=150)] | None = None
    latitude: Annotated[float, Field(ge=-90.0, le=90.0)] | None = None
    longitude: Annotated[float, Field(ge=-180.0, le=180.0)] | None = None
    organization_id: uuid.UUID | None = None
    reward_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    private_details: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    verification_questions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=200)]
    ] = Field(default_factory=list, max_length=3)

    @field_validator("region", "approximate_location", "venue", "private_details", mode="before")
    @classmethod
    def blanks(cls, v):
        return _blank_to_none(v)

    @field_validator("title", "description", "region", "city", "approximate_location", "venue", "private_details")
    @classmethod
    def clean(cls, v):
        return _no_control_chars(v)

    @field_validator("country_code")
    @classmethod
    def upper(cls, v: str) -> str:
        return v.upper()

    @field_validator("event_at")
    @classmethod
    def sensible_date(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        now = datetime.now(timezone.utc)
        if v > now + timedelta(days=1):
            raise ValueError("The date cannot be in the future")
        if v < now - timedelta(days=365 * 5):
            raise ValueError("The date is too far in the past")
        return v.astimezone(timezone.utc)


class ItemCreate(ItemFields):
    report_type: Literal["LOST", "FOUND"]


class ItemUpdate(BaseModel):
    """Every field optional: only what is sent is changed."""
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120)] | None = None
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=2000)] | None = None
    category_id: int | None = None
    event_at: datetime | None = None
    country_code: Annotated[str, Field(pattern=r"^[A-Za-z]{2}$")] | None = None
    region: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    city: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)] | None = None
    approximate_location: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    venue: Annotated[str, StringConstraints(strip_whitespace=True, max_length=150)] | None = None
    latitude: Annotated[float, Field(ge=-90.0, le=90.0)] | None = None
    longitude: Annotated[float, Field(ge=-180.0, le=180.0)] | None = None
    organization_id: uuid.UUID | None = None
    reward_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    private_details: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    verification_questions: list[
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=200)]
    ] | None = Field(default=None, max_length=3)

    _a = field_validator("region", "approximate_location", "venue", "private_details", mode="before")(
        lambda v: _blank_to_none(v)
    )
    _b = field_validator("title", "description", "region", "city", "approximate_location", "venue", "private_details")(
        lambda v: _no_control_chars(v)
    )

    @field_validator("country_code")
    @classmethod
    def upper(cls, v):
        return v.upper() if v else v

    @field_validator("event_at")
    @classmethod
    def sensible_date(cls, v):
        return ItemFields.sensible_date(v) if v else v


class ImageOut(BaseModel):
    id: uuid.UUID
    url: str
    thumb_url: str
    width: int
    height: int


class PrivateOut(BaseModel):
    details: str | None
    verification_questions: list[str]


class ItemOut(BaseModel):
    id: uuid.UUID
    report_type: str
    title: str
    description: str
    category: CategoryOut
    event_at: datetime
    country_code: str
    region: str | None
    city: str
    approximate_location: str | None
    venue: str | None
    latitude: float | None = None
    longitude: float | None = None
    organization_id: uuid.UUID | None = None
    qr_token: str | None = None
    reward_note: str | None = None
    risk_score: float | None = None
    risk_flags: list[str] | None = None
    status: str
    status_reason: str | None  # only filled for the owner and moderators
    created_at: datetime
    updated_at: datetime
    published_at: datetime | None
    expires_at: datetime | None
    resolved_at: datetime | None
    images: list[ImageOut]
    is_mine: bool
    private: PrivateOut | None  # ONLY for the owner and moderators
    active_claims: int | None


class ItemSummary(BaseModel):
    id: uuid.UUID
    report_type: str
    title: str
    category_name: str
    city: str
    country_code: str
    event_at: datetime
    status: str
    created_at: datetime
    thumb_url: str | None
    is_mine: bool
    latitude: float | None = None
    longitude: float | None = None
    distance_km: float | None = None
    qr_token: str | None = None


T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class ReasonIn(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None


# ---------- finder responses ----------
class ResponseIn(BaseModel):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=1000)]
    found_item_id: uuid.UUID | None = None

    _c = field_validator("message")(lambda v: _no_control_chars(v))


class ResponseOut(BaseModel):
    id: uuid.UUID
    message: str
    status: str
    created_at: datetime
    responder_display_name: str
    found_item: ItemSummary | None
    image_url: str | None = None


class ResponseAction(BaseModel):
    action: Literal["request_found_report", "dismiss"]


# ---------- claims ----------
class ClaimCreate(BaseModel):
    answers: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]]
    message: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None

    _d = field_validator("message", mode="before")(lambda v: _blank_to_none(v))
    _e = field_validator("message")(lambda v: _no_control_chars(v))


class ClaimDecision(BaseModel):
    decision: Literal["approve", "reject", "request_info"]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None

    _f = field_validator("note", mode="before")(lambda v: _blank_to_none(v))


class ClaimRespond(BaseModel):
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class ClaimEventOut(BaseModel):
    event_type: str
    note: str | None
    actor_role: str  # finder | claimant | moderator | system
    created_at: datetime


class HandoverOut(BaseModel):
    status: str
    finder_confirmed_at: datetime | None
    claimant_confirmed_at: datetime | None
    completed_at: datetime | None
    otp_pending: bool = False
    otp_verified_at: datetime | None = None
    otp_code: str | None = None


class ClaimItemRef(BaseModel):
    id: uuid.UUID
    title: str
    report_type: str
    status: str
    thumb_url: str | None


class ClaimOut(BaseModel):
    id: uuid.UUID
    status: str
    answers: list[dict]
    message: str | None
    decision_reason: str | None
    created_at: datetime
    updated_at: datetime
    claimant_display_name: str
    item: ClaimItemRef
    viewer_role: str  # finder | claimant | moderator
    events: list[ClaimEventOut]
    handover: HandoverOut | None
    conversation_id: uuid.UUID | None


class ClaimSummary(BaseModel):
    id: uuid.UUID
    status: str
    created_at: datetime
    updated_at: datetime
    claimant_display_name: str
    item: ClaimItemRef


# ---------- messages ----------
class MessageIn(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]

    _g = field_validator("body")(lambda v: _no_control_chars(v))


class MessageOut(BaseModel):
    id: uuid.UUID
    body: str
    created_at: datetime
    mine: bool
    sender_role: str


class ConversationSummary(BaseModel):
    id: uuid.UUID
    claim_id: uuid.UUID | None = None
    item_id: uuid.UUID | None = None
    other_user_id: uuid.UUID | None = None
    item_title: str
    other_display_name: str
    my_role: str
    last_message: str | None
    last_message_at: datetime | None
    unread: int
    read_only: bool


# ---------- moderation ----------
FLAG_REASONS = ("spam", "scam", "inappropriate", "sensitive_data", "prohibited_item", "harassment", "other")


class FlagIn(BaseModel):
    target_type: Literal["item", "user", "claim", "message", "item_response"]
    target_id: str = Field(min_length=1, max_length=64)
    reason: Literal["spam", "scam", "inappropriate", "sensitive_data", "prohibited_item", "harassment", "other"]
    details: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None

    _h = field_validator("details", mode="before")(lambda v: _blank_to_none(v))


class AppealIn(BaseModel):
    item_id: uuid.UUID
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=1000)]


class FlagReview(BaseModel):
    status: Literal["resolved", "dismissed"]
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]


class ItemModeration(BaseModel):
    action: Literal["hide", "restore", "remove"]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class UserStatusIn(BaseModel):
    account_status: Literal["active", "suspended"]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class UserRoleIn(BaseModel):
    role: Literal["user", "moderator", "admin"]


class AppealReview(BaseModel):
    status: Literal["accepted", "rejected"]
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]
