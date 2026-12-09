"""Pydantic schemas: the shape of data coming IN and going OUT of the API."""
import re
import uuid
from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

from app.config import settings

DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
Password = Annotated[str, Field(min_length=10, max_length=128)]


def _check_display_name(value: str) -> str:
    if any(ord(ch) < 32 for ch in value):
        raise ValueError("Name contains invalid characters")
    return value


class RegisterIn(BaseModel):
    display_name: DisplayName
    email: EmailStr
    password: Password
    # We ask the person to confirm their age instead of storing a birth date
    # (collect only what is needed, PRD 7.7).
    age_confirmed: bool

    _name = field_validator("display_name")(_check_display_name)

    @field_validator("age_confirmed")
    @classmethod
    def must_confirm_age(cls, value: bool) -> bool:
        if not value:
            raise ValueError(f"You must be at least {settings.min_age} years old to register")
        return value


class LoginIn(BaseModel):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=128)]


class TokenIn(BaseModel):
    token: Annotated[str, Field(min_length=10, max_length=200)]


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: Annotated[str, Field(min_length=10, max_length=200)]
    new_password: Password


class ChangePasswordIn(BaseModel):
    current_password: Annotated[str, Field(min_length=1, max_length=128)]
    new_password: Password


class DeleteAccountIn(BaseModel):
    password: Annotated[str, Field(min_length=1, max_length=128)] | None = None
    permanent: bool = False


class UpdateProfileIn(BaseModel):
    display_name: DisplayName | None = None
    preferred_language: Annotated[str, Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$")] | None = None
    preferred_timezone: Annotated[str, Field(max_length=64)] | None = None
    notification_preferences: dict[str, bool] | None = None

    _name = field_validator("display_name")(
        lambda v: _check_display_name(v) if v is not None else v
    )

    @field_validator("preferred_timezone")
    @classmethod
    def valid_timezone(cls, value: str | None) -> str | None:
        if value is None:
            return value
        # Only real IANA names like "Asia/Kolkata" are allowed.
        if not re.fullmatch(r"[A-Za-z0-9_+\-/]+", value):
            raise ValueError("Invalid time zone")
        try:
            ZoneInfo(value)
        except Exception as exc:
            raise ValueError("Unknown time zone") from exc
        return value


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    display_name: str
    email: str
    email_verified: bool
    role: str
    preferred_language: str
    preferred_timezone: str
    avatar_storage_key: str | None = None
    notification_preferences: dict = {}
    oauth_provider: str | None = None
    created_at: datetime


class MessageOut(BaseModel):
    message: str
