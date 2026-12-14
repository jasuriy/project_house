"""add projects.youtube_id

The 11-character ID of a YouTube video used as the demo (docs/specs/2026-12-14-youtube-demo.md,
section 4). Only the ID is stored, never a URL. Additive only: the code before this step never
reads the new column, and every existing row keeps NULL.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-14
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0014"
down_revision: str | Sequence[str] | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("youtube_id", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "youtube_id")
