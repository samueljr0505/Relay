"""schools and person education

`people.mba_school`, `undergrad_school` and `graduation_year` become `schools` (one row per school,
so a school is spelled one way) plus `person_education` (one row per degree). A person can have an
MBA and an undergrad record; `graduation_year` is the MBA graduation year, so it moves to the MBA
row, which may have no school when only the year was known.

Revision ID: bdd43412053e
Revises: 9ae5794fc817
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "bdd43412053e"
down_revision: str | Sequence[str] | None = "9ae5794fc817"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


degree_type = postgresql.ENUM("MBA", "UNDERGRAD", "OTHER", name="degreetype", create_type=False)


def upgrade() -> None:
    degree_type.create(op.get_bind(), checkfirst=False)
    op.create_table(
        "schools",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute("CREATE UNIQUE INDEX uq_schools_name_lower ON schools (lower(name))")
    op.create_table(
        "person_education",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("school_id", sa.Uuid(), nullable=True),
        sa.Column("degree_type", degree_type, nullable=False),
        sa.Column("graduation_year", sa.SmallInteger(), nullable=True),
        *_timestamps(),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["school_id"], ["schools.id"], ondelete="RESTRICT"),
    )
    op.create_index("ix_person_education_person_id", "person_education", ["person_id"])
    op.create_index("ix_person_education_school_id", "person_education", ["school_id"])
    op.create_index(
        "uq_person_education_person_degree",
        "person_education",
        ["person_id", "degree_type"],
        unique=True,
        postgresql_where=sa.text("degree_type <> 'OTHER'"),
    )

    op.execute(
        """
        INSERT INTO schools (id, name)
        SELECT gen_random_uuid(), name FROM (
            SELECT DISTINCT ON (lower(trim(school))) trim(school) AS name
            FROM (SELECT mba_school AS school FROM people
                  UNION ALL SELECT undergrad_school FROM people) named
            WHERE school IS NOT NULL AND trim(school) <> ''
            ORDER BY lower(trim(school)), trim(school)
        ) unique_schools
        """
    )
    op.execute(
        """
        INSERT INTO person_education (id, person_id, school_id, degree_type, graduation_year)
        SELECT gen_random_uuid(), p.id, s.id, 'MBA', p.graduation_year
        FROM people p LEFT JOIN schools s ON lower(s.name) = lower(trim(p.mba_school))
        WHERE (p.mba_school IS NOT NULL AND trim(p.mba_school) <> '') OR p.graduation_year IS NOT NULL
        """
    )
    op.execute(
        """
        INSERT INTO person_education (id, person_id, school_id, degree_type)
        SELECT gen_random_uuid(), p.id, s.id, 'UNDERGRAD'
        FROM people p JOIN schools s ON lower(s.name) = lower(trim(p.undergrad_school))
        WHERE p.undergrad_school IS NOT NULL AND trim(p.undergrad_school) <> ''
        """
    )
    op.drop_column("people", "mba_school")
    op.drop_column("people", "undergrad_school")
    op.drop_column("people", "graduation_year")


def downgrade() -> None:
    op.add_column("people", sa.Column("mba_school", sa.String(200), nullable=True))
    op.add_column("people", sa.Column("undergrad_school", sa.String(200), nullable=True))
    op.add_column("people", sa.Column("graduation_year", sa.Integer(), nullable=True))
    op.execute(
        """
        UPDATE people p SET mba_school = s.name, graduation_year = e.graduation_year
        FROM person_education e LEFT JOIN schools s ON s.id = e.school_id
        WHERE e.person_id = p.id AND e.degree_type = 'MBA'
        """
    )
    op.execute(
        """
        UPDATE people p SET undergrad_school = s.name
        FROM person_education e JOIN schools s ON s.id = e.school_id
        WHERE e.person_id = p.id AND e.degree_type = 'UNDERGRAD'
        """
    )
    op.drop_index("uq_person_education_person_degree", table_name="person_education")
    op.drop_index("ix_person_education_school_id", table_name="person_education")
    op.drop_index("ix_person_education_person_id", table_name="person_education")
    op.drop_table("person_education")
    op.execute("DROP INDEX uq_schools_name_lower")
    op.drop_table("schools")
    degree_type.drop(op.get_bind(), checkfirst=False)
