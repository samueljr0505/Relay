"""derive search fund commitment status from investments

Drops `search_funds.commitment_status`. As noted in be21cac8a1ee, when the investor is Endurance
itself, an investment's status has always been exactly what this field was recording — so it's now
computed at read time from the Endurance `Investment` row for the fund (see
`InvestorSummary.commitment_status` in the search-funds route) instead of being a second,
independently-settable field that can drift from it. Any value that was only ever recorded here
(no matching Endurance investment) is lost — there's no safe way to backfill which investor is
"Endurance" beyond the name-matching heuristic the API already uses for `endurance_backed`.

Revision ID: 248f520adb56
Revises: 411ec588c769
Create Date: 2026-10-01 00:34:12.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "248f520adb56"
down_revision: str | Sequence[str] | None = "411ec588c769"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COMMITMENT_STATUS_ENUM = postgresql.ENUM(
    "QUALIFIED", "ACCEPTED", "COMMITTED", "INVESTED", "PASSED", "REJECTED",
    name="commitmentstatus", create_type=False,
)


def upgrade() -> None:
    op.drop_column("search_funds", "commitment_status")


def downgrade() -> None:
    op.add_column("search_funds", sa.Column("commitment_status", COMMITMENT_STATUS_ENUM, nullable=True))
