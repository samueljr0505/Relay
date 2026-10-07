"""operating company data integrity and multi organization activity

Three related changes, grouped because they all serve the Operating Company page:

* `organizations.industry_detail` — the optional free-text description beneath a company's
  controlled sector. Nothing is backfilled; it starts empty.
* Constraints the application already enforced, now enforced by the database too: an investment's
  amount cannot be negative and its ownership percentage must be between 0 and 100; a role cannot
  end before it starts; and a person can hold only one open (no end date) seat of a given type at
  an organization. Checked against existing data first — none of it violates them.
* `interaction_organizations` — an interaction used to point at a single organization, so one
  meeting about a company on behalf of its fund could only appear in one of their feeds. It now
  links to any number of organizations. Every existing link is copied across before the old
  `interactions.organization_id` column is dropped, so no association is lost.

Revision ID: 704c5773b3fd
Revises: 4c8ac0578cb0
Create Date: 2026-10-06 18:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "704c5773b3fd"
down_revision: str | Sequence[str] | None = "4c8ac0578cb0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("organizations", sa.Column("industry_detail", sa.String(500), nullable=True))

    op.create_check_constraint(
        "ck_investments_amount_not_negative", "investments", "amount IS NULL OR amount >= 0"
    )
    op.create_check_constraint(
        "ck_investments_ownership_percentage_range",
        "investments",
        "ownership_percentage IS NULL OR (ownership_percentage >= 0 AND ownership_percentage <= 100)",
    )
    op.create_check_constraint(
        "ck_organization_roles_ended_after_started",
        "organization_roles",
        "starts_at IS NULL OR ends_at IS NULL OR ends_at >= starts_at",
    )
    op.create_index(
        "uq_organization_roles_one_open",
        "organization_roles",
        ["person_id", "organization_id", "role_type"],
        unique=True,
        postgresql_where=sa.text("ends_at IS NULL"),
    )

    op.create_table(
        "interaction_organizations",
        sa.Column("interaction_id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(["interaction_id"], ["interactions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("interaction_id", "organization_id"),
    )
    op.create_index(
        "ix_interaction_organizations_organization_id",
        "interaction_organizations",
        ["organization_id"],
    )
    op.execute(
        """
        INSERT INTO interaction_organizations (interaction_id, organization_id)
        SELECT id, organization_id FROM interactions WHERE organization_id IS NOT NULL
        """
    )
    op.drop_index("ix_interactions_organization_id", table_name="interactions")
    op.drop_column("interactions", "organization_id")


def downgrade() -> None:
    op.add_column(
        "interactions",
        sa.Column("organization_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        "interactions_organization_id_fkey",
        "interactions",
        "organizations",
        ["organization_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_interactions_organization_id", "interactions", ["organization_id"])
    # The old column held one organization per interaction, so an interaction about several keeps
    # only one of them (the lowest id) when downgrading — the extra links cannot be represented.
    op.execute(
        """
        UPDATE interactions
        SET organization_id = linked.organization_id
        FROM (
            SELECT DISTINCT ON (interaction_id) interaction_id, organization_id
            FROM interaction_organizations
            ORDER BY interaction_id, organization_id
        ) AS linked
        WHERE interactions.id = linked.interaction_id
        """
    )
    op.drop_index(
        "ix_interaction_organizations_organization_id", table_name="interaction_organizations"
    )
    op.drop_table("interaction_organizations")

    op.drop_index("uq_organization_roles_one_open", table_name="organization_roles")
    op.drop_constraint(
        "ck_organization_roles_ended_after_started", "organization_roles", type_="check"
    )
    op.drop_constraint("ck_investments_ownership_percentage_range", "investments", type_="check")
    op.drop_constraint("ck_investments_amount_not_negative", "investments", type_="check")
    op.drop_column("organizations", "industry_detail")
