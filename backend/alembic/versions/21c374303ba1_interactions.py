"""interactions

One row per email, call, meeting or note with a person. A person's last contact is the latest
`occurred_at`, calculated when read and never stored.

Revision ID: 21c374303ba1
Revises: 2f965e44d1ec
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "21c374303ba1"
down_revision: str | Sequence[str] | None = "2f965e44d1ec"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


interaction_type = postgresql.ENUM(
    "EMAIL", "CALL", "MEETING", "NOTE", "OTHER", name="interactiontype", create_type=False
)


def upgrade() -> None:
    interaction_type.create(op.get_bind(), checkfirst=False)
    op.create_table(
        "interactions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("interaction_type", interaction_type, nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("logged_by_id", sa.Uuid(), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["logged_by_id"], ["team_members.id"], ondelete="SET NULL"),
    )
    op.create_index("ix_interactions_person_occurred", "interactions", ["person_id", "occurred_at"])
    op.create_index("ix_interactions_organization_id", "interactions", ["organization_id"])
    op.create_index("ix_interactions_logged_by_id", "interactions", ["logged_by_id"])


def downgrade() -> None:
    op.drop_index("ix_interactions_logged_by_id", table_name="interactions")
    op.drop_index("ix_interactions_organization_id", table_name="interactions")
    op.drop_index("ix_interactions_person_occurred", table_name="interactions")
    op.drop_table("interactions")
    interaction_type.drop(op.get_bind(), checkfirst=False)
