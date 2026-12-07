"""drop the profile banner key from users

The banner left the profile with the sidebar design (docs/specs/2026-12-01-profile-sidebar.md) and
the code no longer reads or writes it. Run this only after the backend without banner code is the
only one answering: an older container still selects the column. The files themselves stay in R2
under `banners/` and are deleted by hand (the database never deletes files).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_column("users", "banner_key")


def downgrade() -> None:
    # The column comes back empty: the keys it held are gone.
    op.add_column("users", sa.Column("banner_key", sa.Text(), nullable=True))
