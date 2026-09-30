"""lifecycle actor attribution and corrections

There is no login system in this app, so "actor" means whichever Team Member the CRM was
"acting as" at the time (a per-browser convenience, not a verified identity) - see
`created_by_id` on lifecycle periods.

`lifecycle_corrections` is the audit trail for Undo: `undo_last_transition` deletes the reversed
period outright (keeping it in the real history would misrepresent a mistake as a stage the
person actually passed through), so this table is what's left to prove a correction happened and
who made it.

Revision ID: 5d29b259b529
Revises: 21c374303ba1
Create Date: 2026-09-29 10:40:31.187989

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "5d29b259b529"
down_revision: str | Sequence[str] | None = "21c374303ba1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


LIFECYCLE_STAGE_ENUM = postgresql.ENUM(
    "PROSPECT", "SEARCHER", "OPERATOR", "EXITED_OPERATOR", name="lifecyclestage", create_type=False
)


def upgrade() -> None:
    op.add_column(
        "person_lifecycle_periods", sa.Column("created_by_id", sa.Uuid(), nullable=True)
    )
    op.create_index(
        "ix_person_lifecycle_periods_created_by_id",
        "person_lifecycle_periods",
        ["created_by_id"],
    )
    op.create_foreign_key(
        "fk_person_lifecycle_periods_created_by_id_team_members",
        "person_lifecycle_periods",
        "team_members",
        ["created_by_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "lifecycle_corrections",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("reversed_stage", LIFECYCLE_STAGE_ENUM, nullable=False),
        sa.Column("reversed_organization_name", sa.String(200), nullable=True),
        sa.Column("restored_stage", LIFECYCLE_STAGE_ENUM, nullable=False),
        sa.Column("performed_by_id", sa.Uuid(), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["performed_by_id"], ["team_members.id"], ondelete="SET NULL"),
    )
    op.create_index(
        "ix_lifecycle_corrections_person_id", "lifecycle_corrections", ["person_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_lifecycle_corrections_person_id", table_name="lifecycle_corrections")
    op.drop_table("lifecycle_corrections")

    op.drop_constraint(
        "fk_person_lifecycle_periods_created_by_id_team_members",
        "person_lifecycle_periods",
        type_="foreignkey",
    )
    op.drop_index(
        "ix_person_lifecycle_periods_created_by_id", table_name="person_lifecycle_periods"
    )
    op.drop_column("person_lifecycle_periods", "created_by_id")
