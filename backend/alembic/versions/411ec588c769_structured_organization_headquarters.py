"""structured organization headquarters

Adds optional city/state-region/country columns to `organizations`, alongside the existing
free-text `headquarters`. This is additive only: no backfill parses the existing free-text values
into the new columns (that isn't a safe thing to infer automatically), so old records keep showing
their free-text headquarters until someone fills in the structured fields. See
`Organization.headquarters_display` for the fallback.

Revision ID: 411ec588c769
Revises: 1785ee5843e5
Create Date: 2026-10-01 00:31:45.355232

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "411ec588c769"
down_revision: str | Sequence[str] | None = "1785ee5843e5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("organizations", sa.Column("headquarters_city", sa.String(100), nullable=True))
    op.add_column("organizations", sa.Column("headquarters_state_region", sa.String(100), nullable=True))
    op.add_column("organizations", sa.Column("headquarters_country", sa.String(100), nullable=True))


def downgrade() -> None:
    op.drop_column("organizations", "headquarters_country")
    op.drop_column("organizations", "headquarters_state_region")
    op.drop_column("organizations", "headquarters_city")
