"""search fund operating company parent child

A search fund is the parent of its acquired operating company: the operating company's
`parent_organization_id` points at the search fund's organization. This adds the database rules
for that link, using the existing `organizations.parent_organization_id` column:

- each parent may have at most one operating-company child (single acquisition only, no CCV yet)
- an organization cannot be its own parent

Revision ID: 13c26988d14d
Revises: 7b3e41c9a2d5
Create Date: 2026-09-28 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "13c26988d14d"
down_revision: str | Sequence[str] | None = "7b3e41c9a2d5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "uq_organizations_one_operating_company_per_parent",
        "organizations",
        ["parent_organization_id"],
        unique=True,
        postgresql_where=sa.text("organization_type = 'OPERATING_COMPANY'"),
    )
    op.create_check_constraint(
        "ck_organizations_not_own_parent",
        "organizations",
        "parent_organization_id IS NULL OR parent_organization_id <> id",
    )


def downgrade() -> None:
    op.drop_constraint("ck_organizations_not_own_parent", "organizations", type_="check")
    op.drop_index("uq_organizations_one_operating_company_per_parent", table_name="organizations")
