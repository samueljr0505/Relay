"""team members and person leads

Endurance leads stop being a list of names inside `people.endurance_leads` and become real rows:
`team_members` (one per Endurance employee) linked to people through `person_leads`.

The four people the Add Person form offers are seeded, any other name already stored on a person
is added too, and existing leads are copied across before the old column is dropped.

Revision ID: 9ae5794fc817
Revises: 27d9c38a79d2
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "9ae5794fc817"
down_revision: str | Sequence[str] | None = "27d9c38a79d2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


ROSTER = ("Alex Vance", "Claire Sterling", "Jordan Reed", "Sarah Jenkins")


def upgrade() -> None:
    op.create_table(
        "team_members",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(150), nullable=False),
        sa.Column("email", sa.String(320), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute("CREATE UNIQUE INDEX uq_team_members_name_lower ON team_members (lower(name))")
    op.create_table(
        "person_leads",
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("team_member_id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("person_id", "team_member_id"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["team_member_id"], ["team_members.id"], ondelete="RESTRICT"),
    )
    op.create_index("ix_person_leads_team_member_id", "person_leads", ["team_member_id"])

    for name in ROSTER:
        op.execute(
            sa.text("INSERT INTO team_members (id, name) VALUES (gen_random_uuid(), :name)")
            .bindparams(name=name)
        )
    op.execute(
        """
        INSERT INTO team_members (id, name)
        SELECT gen_random_uuid(), stored.name
        FROM (
            SELECT DISTINCT ON (lower(trim(lead))) trim(lead) AS name
            FROM people p, jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.endurance_leads) = 'array' THEN p.endurance_leads ELSE '[]'::jsonb END) AS lead
            WHERE trim(lead) <> ''
            ORDER BY lower(trim(lead)), trim(lead)
        ) stored
        WHERE NOT EXISTS (SELECT 1 FROM team_members t WHERE lower(t.name) = lower(stored.name))
        """
    )
    op.execute(
        """
        INSERT INTO person_leads (person_id, team_member_id)
        SELECT DISTINCT p.id, t.id
        FROM people p, jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.endurance_leads) = 'array' THEN p.endurance_leads ELSE '[]'::jsonb END) AS lead
        JOIN team_members t ON lower(t.name) = lower(trim(lead))
        """
    )
    op.drop_column("people", "endurance_leads")


def downgrade() -> None:
    op.add_column("people", sa.Column("endurance_leads", postgresql.JSONB(), nullable=True))
    op.execute(
        """
        UPDATE people p SET endurance_leads = leads.names
        FROM (
            SELECT pl.person_id, jsonb_agg(t.name ORDER BY t.name) AS names
            FROM person_leads pl JOIN team_members t ON t.id = pl.team_member_id
            GROUP BY pl.person_id
        ) leads
        WHERE leads.person_id = p.id
        """
    )
    op.drop_index("ix_person_leads_team_member_id", table_name="person_leads")
    op.drop_table("person_leads")
    op.execute("DROP INDEX uq_team_members_name_lower")
    op.drop_table("team_members")
