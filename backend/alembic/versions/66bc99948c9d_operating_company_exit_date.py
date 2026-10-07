"""operating company exit date

`organizations.exited_on` records when an operating company exited, so Exited is an event with a
date rather than only a status label. It starts empty for every existing company — no exit date is
invented — and stays NULL whenever the date is unknown.

Two CHECK constraints keep it honest: it can only be set while the status is 'exited', and it
cannot precede the company's acquisition date.

Revision ID: 66bc99948c9d
Revises: 704c5773b3fd
Create Date: 2026-10-07 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "66bc99948c9d"
down_revision: str | Sequence[str] | None = "704c5773b3fd"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("organizations", sa.Column("exited_on", sa.Date(), nullable=True))
    op.create_check_constraint(
        "ck_organizations_exited_on_requires_exited_status",
        "organizations",
        "exited_on IS NULL OR status = 'exited'",
    )
    op.create_check_constraint(
        "ck_organizations_exited_after_acquired",
        "organizations",
        "acquired_on IS NULL OR exited_on IS NULL OR exited_on >= acquired_on",
    )


def downgrade() -> None:
    op.drop_constraint("ck_organizations_exited_after_acquired", "organizations", type_="check")
    op.drop_constraint(
        "ck_organizations_exited_on_requires_exited_status", "organizations", type_="check"
    )
    op.drop_column("organizations", "exited_on")
