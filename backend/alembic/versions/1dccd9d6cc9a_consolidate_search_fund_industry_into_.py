"""consolidate search fund industry into target industries

A still-searching fund doesn't have its own single Industry — that's ambiguous with what it's
targeting. `organizations.industry_id` stays a real, useful field for operating companies (their
Sector), but for search funds specifically it duplicated `search_fund_target_industries`. This
moves any existing search-fund `industry_id` into its target industries and clears the field on
those rows, rather than losing the data. Operating companies are untouched.

Revision ID: 1dccd9d6cc9a
Revises: 5d29b259b529
Create Date: 2026-09-29 23:54:10.749615

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "1dccd9d6cc9a"
down_revision: str | Sequence[str] | None = "5d29b259b529"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        INSERT INTO search_fund_target_industries (search_fund_id, industry_id)
        SELECT sf.id, o.industry_id
        FROM organizations o
        JOIN search_funds sf ON sf.organization_id = o.id
        WHERE o.organization_type = 'SEARCH_FUND' AND o.industry_id IS NOT NULL
        ON CONFLICT DO NOTHING
        """
    )
    op.execute(
        """
        UPDATE organizations
        SET industry_id = NULL
        WHERE organization_type = 'SEARCH_FUND' AND industry_id IS NOT NULL
        """
    )


def downgrade() -> None:
    # Best-effort only: a fund's industry_id can't be recovered exactly once it has more than one
    # target industry, since we can no longer tell which one (if any) came from the old field.
    # Funds with exactly one target industry get it back; the rest are left as they are.
    op.execute(
        """
        UPDATE organizations o
        SET industry_id = single.industry_id
        FROM (
            SELECT ti.search_fund_id, min(ti.industry_id) AS industry_id
            FROM search_fund_target_industries ti
            GROUP BY ti.search_fund_id
            HAVING count(*) = 1
        ) single
        JOIN search_funds sf ON sf.id = single.search_fund_id
        WHERE o.id = sf.organization_id AND o.organization_type = 'SEARCH_FUND'
        """
    )
