"""add usernames: every username an account has ever held

Author details, Part C (docs/specs/2026-11-30-author-details-part-c.md). A name in this table
belongs to its account for good, so an old name cannot be taken by anyone else after a rename.
Every current username is copied in. Additive only: the Part B code keeps working with the new
table (it never reads it); an account made after this migration but before the new code runs has
no row until it first renames (the code adds the missing row then).

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "usernames",
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_usernames_user_id_users", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("name", name="pk_usernames"),
    )
    op.create_index("ix_usernames_user_id", "usernames", ["user_id"])
    op.execute(
        "INSERT INTO usernames (name, user_id, created_at) "
        "SELECT username, id, created_at FROM users"
    )


def downgrade() -> None:
    op.drop_index("ix_usernames_user_id", table_name="usernames")
    op.drop_table("usernames")
