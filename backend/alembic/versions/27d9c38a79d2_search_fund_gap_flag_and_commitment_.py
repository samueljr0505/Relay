"""search fund gap flag and commitment status

Adds two Endurance-specific fields to `search_funds`:

- `gap_search_fund`: Yes/No classification. What qualifies as a GAP fund is Endurance's own
  definition; the database only stores the flag.
- `commitment_status`: Endurance's relationship to the fund (qualified, accepted, committed,
  invested, passed, rejected). NULL means no decision recorded yet.

Revision ID: 27d9c38a79d2
Revises: edbc66411208
Create Date: 2026-09-28 15:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "27d9c38a79d2"
down_revision: str | Sequence[str] | None = "edbc66411208"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STATUSES = ("QUALIFIED", "ACCEPTED", "COMMITTED", "INVESTED", "PASSED", "REJECTED")
commitment_status_enum = postgresql.ENUM(*STATUSES, name="commitmentstatus", create_type=False)


def upgrade() -> None:
    commitment_status_enum.create(op.get_bind(), checkfirst=False)
    op.add_column(
        "search_funds",
        sa.Column("gap_search_fund", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    op.add_column("search_funds", sa.Column("commitment_status", commitment_status_enum, nullable=True))


def downgrade() -> None:
    op.drop_column("search_funds", "commitment_status")
    op.drop_column("search_funds", "gap_search_fund")
    commitment_status_enum.drop(op.get_bind(), checkfirst=False)
