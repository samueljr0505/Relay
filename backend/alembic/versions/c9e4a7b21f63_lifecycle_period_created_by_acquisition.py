"""mark the lifecycle periods an acquisition created

Undoing or re-dating an acquisition used to find "the people it promoted" by looking for current
operators whose previous period was a Searcher at the fund. That also matched a searcher who was
promoted later, when the fund already owned the company. `created_by_acquisition` records which
Operator periods the acquisition itself created so those are the only ones it reverses or re-dates.

Existing rows are backfilled with the rule the old behaviour used: an Operator period that follows
a Searcher period at the company's parent fund and starts on the company's acquisition date (both
unknown counts as a match). Nothing else changes.

Revision ID: c9e4a7b21f63
Revises: a7c3e91d5b20
Create Date: 2026-10-13 00:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c9e4a7b21f63"
down_revision: str | Sequence[str] | None = "a7c3e91d5b20"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "person_lifecycle_periods",
        sa.Column(
            "created_by_acquisition", sa.Boolean(), server_default=sa.false(), nullable=False
        ),
    )
    op.execute(
        """
        UPDATE person_lifecycle_periods AS operator
        SET created_by_acquisition = true
        FROM person_lifecycle_periods AS searcher, organizations AS company
        WHERE operator.stage = 'OPERATOR'
          AND searcher.person_id = operator.person_id
          AND searcher.sequence = operator.sequence - 1
          AND searcher.stage = 'SEARCHER'
          AND company.id = operator.organization_id
          AND company.parent_organization_id = searcher.organization_id
          AND operator.started_on IS NOT DISTINCT FROM company.acquired_on
        """
    )


def downgrade() -> None:
    op.drop_column("person_lifecycle_periods", "created_by_acquisition")
