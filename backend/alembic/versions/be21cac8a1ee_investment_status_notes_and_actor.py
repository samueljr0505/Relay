"""investment status notes and actor

`Investment` (investor org -> recipient org, e.g. a search fund) already existed but had no way
to record where a backing relationship stands, why, or who entered it. Reuses `commitmentstatus`
rather than inventing a second vocabulary: when the investor is Endurance itself, an investment's
status is exactly what `search_funds.commitment_status` has been recording all along — the Search
Funds route now derives `endurance_backed` from a real Investment row instead of relying solely on
that field. `search_funds.commitment_status` is left in place for now (not migrated into an
Investment row) since backfilling "who is Endurance" isn't safe to infer automatically.

Also relaxes `investment_type` to optional: recording "this investor backed this fund" should be
useful on its own, without forcing a type before anything else is known.

Revision ID: be21cac8a1ee
Revises: 1dccd9d6cc9a
Create Date: 2026-09-30 00:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "be21cac8a1ee"
down_revision: str | Sequence[str] | None = "1dccd9d6cc9a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COMMITMENT_STATUS_ENUM = postgresql.ENUM(
    "QUALIFIED", "ACCEPTED", "COMMITTED", "INVESTED", "PASSED", "REJECTED",
    name="commitmentstatus", create_type=False,
)


def upgrade() -> None:
    op.add_column("investments", sa.Column("status", COMMITMENT_STATUS_ENUM, nullable=True))
    op.add_column("investments", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column("investments", sa.Column("created_by_id", sa.Uuid(), nullable=True))
    op.create_index("ix_investments_created_by_id", "investments", ["created_by_id"])
    op.create_foreign_key(
        "fk_investments_created_by_id_team_members",
        "investments",
        "team_members",
        ["created_by_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.alter_column("investments", "investment_type", existing_type=sa.String(100), nullable=True)


def downgrade() -> None:
    op.alter_column("investments", "investment_type", existing_type=sa.String(100), nullable=False)
    op.drop_constraint("fk_investments_created_by_id_team_members", "investments", type_="foreignkey")
    op.drop_index("ix_investments_created_by_id", table_name="investments")
    op.drop_column("investments", "created_by_id")
    op.drop_column("investments", "notes")
    op.drop_column("investments", "status")
