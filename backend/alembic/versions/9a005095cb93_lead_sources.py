"""lead sources

`people.lead_source` (free text) becomes a `lead_sources` lookup plus `people.lead_source_id`, so
"Referral" and "referral " are the same source. Existing values are copied across first.

Revision ID: 9a005095cb93
Revises: bdd43412053e
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "9a005095cb93"
down_revision: str | Sequence[str] | None = "bdd43412053e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "lead_sources",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(150), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute("CREATE UNIQUE INDEX uq_lead_sources_name_lower ON lead_sources (lower(name))")
    op.add_column("people", sa.Column("lead_source_id", sa.Uuid(), nullable=True))
    op.create_index("ix_people_lead_source_id", "people", ["lead_source_id"])
    op.create_foreign_key(
        "fk_people_lead_source_id_lead_sources",
        "people",
        "lead_sources",
        ["lead_source_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.execute(
        """
        INSERT INTO lead_sources (id, name)
        SELECT gen_random_uuid(), name FROM (
            SELECT DISTINCT ON (lower(trim(lead_source))) trim(lead_source) AS name
            FROM people WHERE lead_source IS NOT NULL AND trim(lead_source) <> ''
            ORDER BY lower(trim(lead_source)), trim(lead_source)
        ) unique_sources
        """
    )
    op.execute(
        """
        UPDATE people p SET lead_source_id = s.id
        FROM lead_sources s WHERE lower(s.name) = lower(trim(p.lead_source))
        """
    )
    op.drop_column("people", "lead_source")


def downgrade() -> None:
    op.add_column("people", sa.Column("lead_source", sa.String(150), nullable=True))
    op.execute(
        "UPDATE people p SET lead_source = s.name FROM lead_sources s WHERE s.id = p.lead_source_id"
    )
    op.drop_constraint("fk_people_lead_source_id_lead_sources", "people", type_="foreignkey")
    op.drop_index("ix_people_lead_source_id", table_name="people")
    op.drop_column("people", "lead_source_id")
    op.execute("DROP INDEX uq_lead_sources_name_lower")
    op.drop_table("lead_sources")
