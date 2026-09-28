"""industries and search fund targets

- `industries`: one shared list, used for a company's sector (`organizations.industry_id`) and for
  the industries a search fund is targeting.
- `search_fund_target_industries` / `search_fund_target_geographies`: what used to be two JSON
  lists on `search_funds`.
- `search_fund_criteria`: the four revenue/EBITDA range columns, one row per fund that has any.
- `organizations.metadata_json`, an unused catch-all, is dropped. The upgrade refuses to run if
  any row still has data in it.

Revision ID: 4b294354b4aa
Revises: 9a005095cb93
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "4b294354b4aa"
down_revision: str | Sequence[str] | None = "9a005095cb93"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    in_use = op.get_bind().execute(
        sa.text("SELECT count(*) FROM organizations WHERE metadata_json IS NOT NULL")
    ).scalar()
    if in_use:
        raise RuntimeError(
            f"{in_use} organizations still have data in metadata_json; move it to real columns "
            "before running this migration."
        )

    op.create_table(
        "industries",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(150), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute("CREATE UNIQUE INDEX uq_industries_name_lower ON industries (lower(name))")
    op.add_column("organizations", sa.Column("industry_id", sa.Uuid(), nullable=True))
    op.create_index("ix_organizations_industry_id", "organizations", ["industry_id"])
    op.create_foreign_key(
        "fk_organizations_industry_id_industries",
        "organizations",
        "industries",
        ["industry_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_table(
        "search_fund_target_industries",
        sa.Column("search_fund_id", sa.Uuid(), nullable=False),
        sa.Column("industry_id", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("search_fund_id", "industry_id"),
        sa.ForeignKeyConstraint(["search_fund_id"], ["search_funds.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["industry_id"], ["industries.id"], ondelete="RESTRICT"),
    )
    op.create_index(
        "ix_search_fund_target_industries_industry_id", "search_fund_target_industries", ["industry_id"]
    )
    op.create_table(
        "search_fund_target_geographies",
        sa.Column("search_fund_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(150), nullable=False),
        sa.PrimaryKeyConstraint("search_fund_id", "name"),
        sa.ForeignKeyConstraint(["search_fund_id"], ["search_funds.id"], ondelete="CASCADE"),
    )
    op.create_table(
        "search_fund_criteria",
        sa.Column("search_fund_id", sa.Uuid(), nullable=False),
        sa.Column("revenue_min", sa.Numeric(14, 2), nullable=True),
        sa.Column("revenue_max", sa.Numeric(14, 2), nullable=True),
        sa.Column("ebitda_min", sa.Numeric(14, 2), nullable=True),
        sa.Column("ebitda_max", sa.Numeric(14, 2), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("search_fund_id"),
        sa.ForeignKeyConstraint(["search_fund_id"], ["search_funds.id"], ondelete="CASCADE"),
    )

    op.execute(
        """
        INSERT INTO industries (id, name)
        SELECT gen_random_uuid(), name FROM (
            SELECT DISTINCT ON (lower(trim(industry))) trim(industry) AS name FROM (
                SELECT industry FROM organizations
                UNION ALL
                SELECT industry FROM search_funds sf, jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(sf.target_industries) = 'array'
                         THEN sf.target_industries ELSE '[]'::jsonb END) AS industry
            ) found
            WHERE industry IS NOT NULL AND trim(industry) <> ''
            ORDER BY lower(trim(industry)), trim(industry)
        ) unique_industries
        """
    )
    op.execute(
        """
        UPDATE organizations o SET industry_id = i.id
        FROM industries i WHERE lower(i.name) = lower(trim(o.industry))
        """
    )
    op.execute(
        """
        INSERT INTO search_fund_target_industries (search_fund_id, industry_id)
        SELECT DISTINCT sf.id, i.id
        FROM search_funds sf, jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(sf.target_industries) = 'array'
                 THEN sf.target_industries ELSE '[]'::jsonb END) AS name
        JOIN industries i ON lower(i.name) = lower(trim(name))
        """
    )
    op.execute(
        """
        INSERT INTO search_fund_target_geographies (search_fund_id, name)
        SELECT DISTINCT sf.id, trim(name)
        FROM search_funds sf, jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(sf.target_geographies) = 'array'
                 THEN sf.target_geographies ELSE '[]'::jsonb END) AS name
        WHERE trim(name) <> ''
        """
    )
    op.execute(
        """
        INSERT INTO search_fund_criteria (search_fund_id, revenue_min, revenue_max, ebitda_min, ebitda_max)
        SELECT id, target_revenue_min, target_revenue_max, target_ebitda_min, target_ebitda_max
        FROM search_funds
        WHERE target_revenue_min IS NOT NULL OR target_revenue_max IS NOT NULL
           OR target_ebitda_min IS NOT NULL OR target_ebitda_max IS NOT NULL
        """
    )

    op.drop_column("organizations", "industry")
    op.drop_column("organizations", "metadata_json")
    for column in (
        "target_geographies",
        "target_industries",
        "target_revenue_min",
        "target_revenue_max",
        "target_ebitda_min",
        "target_ebitda_max",
    ):
        op.drop_column("search_funds", column)


def downgrade() -> None:
    op.add_column("organizations", sa.Column("industry", sa.String(150), nullable=True))
    op.add_column("organizations", sa.Column("metadata_json", postgresql.JSONB(), nullable=True))
    op.add_column("search_funds", sa.Column("target_geographies", postgresql.JSONB(), nullable=True))
    op.add_column("search_funds", sa.Column("target_industries", postgresql.JSONB(), nullable=True))
    for column in ("target_revenue_min", "target_revenue_max", "target_ebitda_min", "target_ebitda_max"):
        op.add_column("search_funds", sa.Column(column, sa.Numeric(14, 2), nullable=True))

    op.execute("UPDATE organizations o SET industry = i.name FROM industries i WHERE i.id = o.industry_id")
    op.execute(
        """
        UPDATE search_funds sf SET target_industries = t.names
        FROM (SELECT ti.search_fund_id, jsonb_agg(i.name ORDER BY i.name) AS names
              FROM search_fund_target_industries ti JOIN industries i ON i.id = ti.industry_id
              GROUP BY ti.search_fund_id) t
        WHERE t.search_fund_id = sf.id
        """
    )
    op.execute(
        """
        UPDATE search_funds sf SET target_geographies = g.names
        FROM (SELECT search_fund_id, jsonb_agg(name ORDER BY name) AS names
              FROM search_fund_target_geographies GROUP BY search_fund_id) g
        WHERE g.search_fund_id = sf.id
        """
    )
    op.execute(
        """
        UPDATE search_funds sf SET target_revenue_min = c.revenue_min, target_revenue_max = c.revenue_max,
            target_ebitda_min = c.ebitda_min, target_ebitda_max = c.ebitda_max
        FROM search_fund_criteria c WHERE c.search_fund_id = sf.id
        """
    )

    op.drop_table("search_fund_criteria")
    op.drop_table("search_fund_target_geographies")
    op.drop_index("ix_search_fund_target_industries_industry_id", table_name="search_fund_target_industries")
    op.drop_table("search_fund_target_industries")
    op.drop_constraint("fk_organizations_industry_id_industries", "organizations", type_="foreignkey")
    op.drop_index("ix_organizations_industry_id", table_name="organizations")
    op.drop_column("organizations", "industry_id")
    op.execute("DROP INDEX uq_industries_name_lower")
    op.drop_table("industries")
