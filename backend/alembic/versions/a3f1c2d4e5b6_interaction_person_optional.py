"""interactions no longer require a person

An activity can be about an operating company or search fund alone, so `interactions.person_id`
becomes nullable. Every existing interaction already has a person and keeps it.

Revision ID: a3f1c2d4e5b6
Revises: 66bc99948c9d
Create Date: 2026-10-12 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a3f1c2d4e5b6"
down_revision: str | Sequence[str] | None = "66bc99948c9d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("interactions", "person_id", existing_type=sa.Uuid(), nullable=True)


def downgrade() -> None:
    # Organization-only activities have no person to fall back to; they cannot be kept.
    op.execute("DELETE FROM interactions WHERE person_id IS NULL")
    op.alter_column("interactions", "person_id", existing_type=sa.Uuid(), nullable=False)
