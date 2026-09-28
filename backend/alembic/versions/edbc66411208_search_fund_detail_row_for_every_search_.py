"""search fund detail row for every search fund

Every organization typed SEARCH_FUND now gets a `search_funds` detail row. The UI creates search
funds by name only, so `search_type` (traditional, self-funded, ...) is not known at that point:
it becomes nullable, where NULL means "not recorded yet".

Backfills a detail row for existing SEARCH_FUND organizations that never got one.

Revision ID: edbc66411208
Revises: 13c26988d14d
Create Date: 2026-09-28 13:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "edbc66411208"
down_revision: str | Sequence[str] | None = "13c26988d14d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column("search_funds", "search_type", nullable=True)
    op.execute(
        """
        INSERT INTO search_funds (id, organization_id, search_type, phase)
        SELECT gen_random_uuid(), o.id, NULL, 'PRE_SEARCH'
        FROM organizations o
        WHERE o.organization_type = 'SEARCH_FUND'
          AND NOT EXISTS (SELECT 1 FROM search_funds sf WHERE sf.organization_id = o.id)
        """
    )


def downgrade() -> None:
    # Rows created here have no search_type, so they cannot satisfy NOT NULL again. Rows the
    # API created with a type are kept.
    op.execute("DELETE FROM search_funds WHERE search_type IS NULL")
    op.alter_column("search_funds", "search_type", nullable=False)
