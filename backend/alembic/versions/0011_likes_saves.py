"""add likes and saves

One row per person and project (the key is the pair). Likes are counted for everyone; saves are
private to the person. Both go with their user or project (CASCADE). Additive only: the code
before this step never reads the new tables.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("likes", "saves")


def upgrade() -> None:
    for table in TABLES:
        op.create_table(
            table,
            sa.Column("user_id", sa.Uuid(), nullable=False),
            sa.Column("project_id", sa.Uuid(), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(
                ["user_id"], ["users.id"], name=f"fk_{table}_user_id_users", ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(
                ["project_id"],
                ["projects.id"],
                name=f"fk_{table}_project_id_projects",
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("user_id", "project_id", name=f"pk_{table}"),
        )
    op.create_index("ix_likes_project_id", "likes", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_likes_project_id", table_name="likes")
    for table in reversed(TABLES):
        op.drop_table(table)
