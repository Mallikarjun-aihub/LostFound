from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # --- Required: the app refuses to start without these ---
    database_url: str
    secret_key: str  # signs login (JWT) tokens

    # --- Optional: sensible defaults for development ---
    frontend_url: str = "http://localhost:5173"
    environment: str = "development"  # set to "production" on the server

    # Minimum age is an OPEN DECISION in the PRD (section 22). 16 is a placeholder.
    min_age: int = 16

    access_token_minutes: int = 15
    refresh_token_days: int = 30
    verify_email_hours: int = 24
    reset_password_minutes: int = 60

    # Reports, uploads and expiry (all configurable, PRD 6.4)
    upload_dir: str = "uploads"
    max_upload_mb: int = 5
    max_images_per_item: int = 5
    item_expiry_days: int = 90
    reopen_window_days: int = 30

    # Cookies must be "secure" (HTTPS only) in production.
    cookie_secure: bool = False

    # Email: "console" prints emails in the terminal (dev). "smtp" sends real mail.
    email_backend: str = "console"
    # Disabled by default for frictionless onboarding; set True to enforce email verification.
    require_email_verification: bool = False
    # By default only account verification & password reset send emails; set True to also email claims/messages.
    email_notifications_enabled: bool = False
    email_from: str = "Lost & Found <no-reply@localhost>"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""

    # Storage: "local" (disk) or "s3" (S3-compatible / Cloudinary)
    storage_backend: str = "local"
    s3_bucket: str = ""
    s3_endpoint_url: str = ""
    s3_access_key: str = ""
    s3_secret_key: str = ""

    # Optional Redis for distributed rate limiting & caching
    redis_url: str = ""

    # Optional OAuth (Google sign-in)
    google_client_id: str = ""
    google_client_secret: str = ""

    # Data retention (days before deactivated accounts are permanently purged)
    data_retention_days: int = 90

    # extra="ignore": other lines in .env won't crash the app.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("database_url")
    @classmethod
    def normalize_database_url(cls, value: str) -> str:
        if value.startswith("postgres://"):
            return "postgresql+psycopg://" + value[len("postgres://"):]
        if value.startswith("postgresql://"):
            return "postgresql+psycopg://" + value[len("postgresql://"):]
        return value

    @field_validator("secret_key")
    @classmethod
    def secret_key_must_be_long(cls, value: str) -> str:
        if len(value) < 32:
            raise ValueError("SECRET_KEY must be at least 32 characters")
        return value


settings = Settings()
