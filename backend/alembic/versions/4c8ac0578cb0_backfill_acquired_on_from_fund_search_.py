"""backfill acquired_on from fund search_end_date

`organizations.acquired_on` (added in 2059c14b3530) is only set by `link_operating_company` going
forward, so every operating company linked before that migration has it null — even though the
exact date it needs is already sitting on its parent fund's `search_end_date`, recorded by that
same original acquisition. This isn't a guess or a string parse: `search_end_date` was deliberately
set by the identical event this column exists to capture, so using it here is filling in a gap in
the record, not fabricating one. A fund with several companies linked before this existed can't
be disambiguated further (which company's own date was which is lost), so all of them get the
fund's one known date — the best available truth, matching what the lifecycle timeline already
showed for all of them.

Revision ID: 4c8ac0578cb0
Revises: 2059c14b3530
Create Date: 2026-10-01 14:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "4c8ac0578cb0"
down_revision: str | Sequence[str] | None = "2059c14b3530"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE organizations AS child
        SET acquired_on = fund.search_end_date
        FROM search_funds AS fund
        WHERE child.parent_organization_id = fund.organization_id
          AND child.organization_type = 'OPERATING_COMPANY'
          AND child.acquired_on IS NULL
          AND fund.search_end_date IS NOT NULL
        """
    )


def downgrade() -> None:
    # Not reversible: there's no way to tell a backfilled acquired_on from one a user has since
    # confirmed or edited for a specific company.
    pass
