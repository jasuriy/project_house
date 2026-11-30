"""add the profile photo and banner keys to users

Author details, Part D (docs/specs/2026-11-30-author-details-part-d.md). Both are keys of files in
R2, nullable and empty for everyone at first. avatar_url keeps its GitHub address or site path;
the uploaded photo wins over it when set. Additive only: the Part C code keeps working with the
new columns (it never reads them).

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-30
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

IMAGE_COLUMNS = ("avatar_key", "banner_key")


def upgrade() -> None:
    for name in IMAGE_COLUMNS:
        op.add_column("users", sa.Column(name, sa.Text(), nullable=True))


def downgrade() -> None:
    for name in reversed(IMAGE_COLUMNS):
        op.drop_column("users", name)
