# Importing every model here makes sure Alembic "sees" all tables.
from app.models.claim import (  # noqa: F401
    ACTIVE_CLAIM_STATUSES, Claim, ClaimEvent, Conversation, Handover, Message,
)
from app.models.discovery import (  # noqa: F401
    Location, Match, SavedItem, SavedSearch,
)
from app.models.item import (  # noqa: F401
    Category, Item, ItemImage, ItemResponse, PrivateItemDetail,
)
from app.models.moderation import Appeal, AuditLog, Flag  # noqa: F401
from app.models.organization import (  # noqa: F401
    Organization, OrganizationMember, PlatformSetting,
)
from app.models.user import AuthToken, Notification, RefreshToken, User, UserBlock  # noqa: F401
