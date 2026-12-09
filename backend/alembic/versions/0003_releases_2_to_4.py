"""releases 2 to 4 tables and columns

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-08 21:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # --- Organizations (Release 4) ---
    op.create_table(
        "organizations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("type", sa.String(length=20), server_default="other", nullable=False),
        sa.Column("country_code", sa.String(length=2), nullable=False),
        sa.Column("city", sa.String(length=100), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("type IN ('campus','office','venue','transport','other')", name="ck_orgs_type"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_organizations_slug"), "organizations", ["slug"], unique=True)

    op.create_table(
        "organization_members",
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(length=20), server_default="member", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("role IN ('admin','staff','member')", name="ck_org_members_role"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("organization_id", "user_id"),
    )

    op.create_table(
        "platform_settings",
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
        sa.Column("updated_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["updated_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("key"),
    )

    # --- Users extensions ---
    op.add_column("users", sa.Column("oauth_provider", sa.String(length=30), nullable=True))
    op.add_column("users", sa.Column("oauth_sub", sa.String(length=120), nullable=True))
    op.add_column("users", sa.Column("avatar_storage_key", sa.String(length=40), nullable=True))
    op.add_column(
        "users",
        sa.Column("notification_preferences", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
    )
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "user_blocks",
        sa.Column("blocker_user_id", sa.Uuid(), nullable=False),
        sa.Column("blocked_user_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["blocked_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["blocker_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("blocker_user_id", "blocked_user_id"),
    )

    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("type", sa.String(length=40), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("link", sa.String(length=300), nullable=True),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_notifications_created_at"), "notifications", ["created_at"], unique=False)
    op.create_index(op.f("ix_notifications_user_id"), "notifications", ["user_id"], unique=False)

    # --- Items extensions ---
    op.add_column("items", sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column("items", sa.Column("longitude", sa.Float(), nullable=True))
    op.add_column("items", sa.Column("organization_id", sa.Uuid(), nullable=True))
    op.add_column("items", sa.Column("qr_token", sa.String(length=32), nullable=True))
    op.add_column("items", sa.Column("reward_note", sa.String(length=200), nullable=True))
    op.add_column("items", sa.Column("image_embedding", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("items", sa.Column("risk_score", sa.Float(), server_default="0", nullable=False))
    op.add_column(
        "items",
        sa.Column("risk_flags", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False),
    )
    op.create_foreign_key("fk_items_organization_id", "items", "organizations", ["organization_id"], ["id"])
    op.create_index(op.f("ix_items_organization_id"), "items", ["organization_id"], unique=False)
    op.create_unique_constraint("uq_items_qr_token", "items", ["qr_token"])

    op.add_column("item_responses", sa.Column("image_storage_key", sa.String(length=40), nullable=True))

    # --- Handovers & Conversations extensions ---
    op.add_column("handovers", sa.Column("otp_code_hash", sa.String(length=64), nullable=True))
    op.add_column("handovers", sa.Column("otp_expires_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("handovers", sa.Column("otp_verified_at", sa.DateTime(timezone=True), nullable=True))

    op.alter_column("conversations", "related_claim_id", existing_type=sa.Uuid(), nullable=True)
    op.add_column("conversations", sa.Column("participant_a_id", sa.Uuid(), nullable=True))
    op.add_column("conversations", sa.Column("participant_b_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_conversations_participant_a", "conversations", "users", ["participant_a_id"], ["id"])
    op.create_foreign_key("fk_conversations_participant_b", "conversations", "users", ["participant_b_id"], ["id"])
    op.create_index(op.f("ix_conversations_participant_a_id"), "conversations", ["participant_a_id"], unique=False)
    op.create_index(op.f("ix_conversations_participant_b_id"), "conversations", ["participant_b_id"], unique=False)
    op.create_index(op.f("ix_conversations_related_item_id"), "conversations", ["related_item_id"], unique=False)

    # --- Discovery tables ---
    op.create_table(
        "locations",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("parent_id", sa.Integer(), nullable=True),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("country_code", sa.String(length=2), nullable=False),
        sa.Column("timezone", sa.String(length=64), server_default="UTC", nullable=False),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.CheckConstraint("type IN ('country','region','city')", name="ck_locations_type"),
        sa.ForeignKeyConstraint(["parent_id"], ["locations.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_locations_country_code"), "locations", ["country_code"], unique=False)

    op.create_table(
        "saved_items",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["item_id"], ["items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "item_id"),
    )

    op.create_table(
        "saved_searches",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("search_parameters", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_saved_searches_user_id"), "saved_searches", ["user_id"], unique=False)

    op.create_table(
        "matches",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("source_item_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_item_id", sa.Uuid(), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("reasons", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False),
        sa.Column("match_type", sa.String(length=20), server_default="metadata", nullable=False),
        sa.Column("status", sa.String(length=24), server_default="suggested", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("status IN ('suggested','dismissed','reported_incorrect')", name="ck_matches_status"),
        sa.ForeignKeyConstraint(["candidate_item_id"], ["items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_item_id"], ["items.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_matches_candidate_item_id"), "matches", ["candidate_item_id"], unique=False)
    op.create_index(op.f("ix_matches_source_item_id"), "matches", ["source_item_id"], unique=False)
    op.create_index("uq_matches_pair", "matches", ["source_item_id", "candidate_item_id"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_matches_pair", table_name="matches")
    op.drop_index(op.f("ix_matches_source_item_id"), table_name="matches")
    op.drop_index(op.f("ix_matches_candidate_item_id"), table_name="matches")
    op.drop_table("matches")
    op.drop_index(op.f("ix_saved_searches_user_id"), table_name="saved_searches")
    op.drop_table("saved_searches")
    op.drop_table("saved_items")
    op.drop_index(op.f("ix_locations_country_code"), table_name="locations")
    op.drop_table("locations")

    op.drop_index(op.f("ix_conversations_related_item_id"), table_name="conversations")
    op.drop_index(op.f("ix_conversations_participant_b_id"), table_name="conversations")
    op.drop_index(op.f("ix_conversations_participant_a_id"), table_name="conversations")
    op.drop_constraint("fk_conversations_participant_b", "conversations", type_="foreignkey")
    op.drop_constraint("fk_conversations_participant_a", "conversations", type_="foreignkey")
    op.drop_column("conversations", "participant_b_id")
    op.drop_column("conversations", "participant_a_id")
    op.alter_column("conversations", "related_claim_id", existing_type=sa.Uuid(), nullable=False)

    op.drop_column("handovers", "otp_verified_at")
    op.drop_column("handovers", "otp_expires_at")
    op.drop_column("handovers", "otp_code_hash")

    op.drop_column("item_responses", "image_storage_key")

    op.drop_constraint("uq_items_qr_token", "items", type_="unique")
    op.drop_index(op.f("ix_items_organization_id"), table_name="items")
    op.drop_constraint("fk_items_organization_id", "items", type_="foreignkey")
    op.drop_column("items", "risk_flags")
    op.drop_column("items", "risk_score")
    op.drop_column("items", "image_embedding")
    op.drop_column("items", "reward_note")
    op.drop_column("items", "qr_token")
    op.drop_column("items", "organization_id")
    op.drop_column("items", "longitude")
    op.drop_column("items", "latitude")

    op.drop_index(op.f("ix_notifications_user_id"), table_name="notifications")
    op.drop_index(op.f("ix_notifications_created_at"), table_name="notifications")
    op.drop_table("notifications")
    op.drop_table("user_blocks")

    op.drop_column("users", "deleted_at")
    op.drop_column("users", "notification_preferences")
    op.drop_column("users", "avatar_storage_key")
    op.drop_column("users", "oauth_sub")
    op.drop_column("users", "oauth_provider")

    op.drop_table("platform_settings")
    op.drop_table("organization_members")
    op.drop_index(op.f("ix_organizations_slug"), table_name="organizations")
    op.drop_table("organizations")
