"""per-company acquired on date

Adds `organizations.acquired_on`, set once by `link_operating_company` when an operating company
becomes a child of the search fund that acquired it, and cleared alongside `parent_organization_id`
whenever that link is undone. Fixes a related latent bug in the same code path: a fund acquiring a
second company (CCV/sponsor structures) was overwriting `search_funds.search_end_date` with the
second company's date instead of keeping the date the search actually ended (the first
acquisition) — each company now carries its own true acquisition date instead.

Revision ID: 2059c14b3530
Revises: 248f520adb56
Create Date: 2026-10-01 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "2059c14b3530"
down_revision: str | Sequence[str] | None = "248f520adb56"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("organizations", sa.Column("acquired_on", sa.Date(), nullable=True))
    op.create_check_constraint(
        "ck_organizations_acquired_on_requires_parent",
        "organizations",
        "acquired_on IS NULL OR parent_organization_id IS NOT NULL",
    )


def downgrade() -> None:
    op.drop_constraint("ck_organizations_acquired_on_requires_parent", "organizations", type_="check")
    op.drop_column("organizations", "acquired_on")
