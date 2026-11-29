"""add profile details to users: headline, bio, company, location, public email, open to work

Author details, Part B (docs/specs/2026-11-29-author-details-part-b.md). Additive only: the new
columns are nullable (open_to_work defaults to false), so the code from before this migration
keeps working against the new table.

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TEXT_COLUMNS = ("headline", "bio", "company", "location", "public_email")


def upgrade() -> None:
    for name in TEXT_COLUMNS:
        op.add_column("users", sa.Column(name, sa.Text(), nullable=True))
    op.add_column(
        "users",
        sa.Column("open_to_work", sa.Boolean(), server_default=sa.false(), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("users", "open_to_work")
    for name in reversed(TEXT_COLUMNS):
        op.drop_column("users", name)
