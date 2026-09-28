"""person employment

Jobs a person held outside the ETA lifecycle (consulting, banking, and so on), one row per job.
`employer_name` is always set; `organization_id` links to the CRM record when the employer is
also an organization.

Revision ID: 2e78c3d25967
Revises: 4b294354b4aa
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "2e78c3d25967"
down_revision: str | Sequence[str] | None = "4b294354b4aa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "person_employment",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("employer_name", sa.String(250), nullable=False),
        sa.Column("title", sa.String(150), nullable=True),
        sa.Column("starts_on", sa.Date(), nullable=True),
        sa.Column("ends_on", sa.Date(), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="SET NULL"),
        sa.CheckConstraint(
            "ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on",
            name="ck_person_employment_ended_after_started",
        ),
    )
    op.create_index("ix_person_employment_person_id", "person_employment", ["person_id"])
    op.create_index("ix_person_employment_organization_id", "person_employment", ["organization_id"])


def downgrade() -> None:
    op.drop_index("ix_person_employment_organization_id", table_name="person_employment")
    op.drop_index("ix_person_employment_person_id", table_name="person_employment")
    op.drop_table("person_employment")
