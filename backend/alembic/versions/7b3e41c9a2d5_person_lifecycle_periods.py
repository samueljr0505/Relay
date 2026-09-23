"""person lifecycle periods

Moves a person's lifecycle stage off the `people` row and into an append-only history table,
`person_lifecycle_periods`, where exactly one row per person is current.

Backfill, per person, from the legacy columns and their searcher/operator organization roles:

    legacy lifecycle_stage   periods created (oldest first; last is current)
    ----------------------   ------------------------------------------------
    prospect                 prospect(score)
    searcher                 searcher @ their search fund
    operator                 [searcher @ fund, closed] -> operator @ company
    exited_operator          [searcher @ fund, closed] -> operator @ company, closed -> exited

A non-prospect with a legacy prospect_score also gets a leading, closed prospect period so the
score is not lost. Searcher/operator roles consumed by the backfill are removed from
`organization_roles`; that table now holds only non-lifecycle affiliations.

The upgrade refuses to run, and changes nothing, if any person cannot be mapped (a searcher with
no search fund, an operator with no company, or a stage outside the four above). It prints the
people to fix first.

Revision ID: 7b3e41c9a2d5
Revises: d6c18b8bdb9a
Create Date: 2026-09-23 14:00:00.000000

"""

from collections import defaultdict
from collections.abc import Sequence
from datetime import date
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "7b3e41c9a2d5"
down_revision: str | Sequence[str] | None = "d6c18b8bdb9a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "person_lifecycle_periods"
STAGES = ("PROSPECT", "SEARCHER", "OPERATOR", "EXITED_OPERATOR")
lifecycle_stage_enum = postgresql.ENUM(*STAGES, name="lifecyclestage", create_type=False)


def upgrade() -> None:
    lifecycle_stage_enum.create(op.get_bind(), checkfirst=False)
    op.create_table(
        TABLE,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("person_id", sa.Uuid(), nullable=False),
        sa.Column("sequence", sa.SmallInteger(), nullable=False),
        sa.Column("stage", lifecycle_stage_enum, nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("prospect_score", sa.SmallInteger(), nullable=True),
        sa.Column("started_on", sa.Date(), nullable=True),
        sa.Column("ended_on", sa.Date(), nullable=True),
        sa.Column("is_current", sa.Boolean(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["person_id"], ["people.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="RESTRICT"),
        sa.UniqueConstraint(
            "person_id", "sequence", name="uq_person_lifecycle_periods_person_sequence"
        ),
        sa.CheckConstraint("sequence >= 1", name="ck_person_lifecycle_periods_sequence_positive"),
        sa.CheckConstraint(
            "(stage = 'PROSPECT') = (organization_id IS NULL)",
            name="ck_person_lifecycle_periods_organization_matches_stage",
        ),
        sa.CheckConstraint(
            "prospect_score IS NULL OR (stage = 'PROSPECT' AND prospect_score BETWEEN 0 AND 5)",
            name="ck_person_lifecycle_periods_prospect_score_only_for_prospects",
        ),
        sa.CheckConstraint(
            "ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on",
            name="ck_person_lifecycle_periods_ended_after_started",
        ),
        sa.CheckConstraint(
            "NOT (is_current AND ended_on IS NOT NULL)",
            name="ck_person_lifecycle_periods_current_has_no_end",
        ),
    )
    op.create_index(f"ix_{TABLE}_person_id", TABLE, ["person_id"])
    op.create_index(f"ix_{TABLE}_organization_id", TABLE, ["organization_id"])
    op.create_index(
        "uq_person_lifecycle_periods_one_current",
        TABLE,
        ["person_id"],
        unique=True,
        postgresql_where=sa.text("is_current"),
    )
    op.create_index(
        "ix_person_lifecycle_periods_current_stage",
        TABLE,
        ["stage"],
        postgresql_where=sa.text("is_current"),
    )

    _backfill()

    # Dropping the columns also drops ix_people_lifecycle_stage and people_prospect_score_range,
    # which the pre-Alembic SQL scripts created on some databases.
    op.drop_column("people", "lifecycle_stage")
    op.drop_column("people", "prospect_score")


def _latest(roles: list[sa.Row]) -> sa.Row | None:
    """The most recent role: latest start date, then latest created."""
    if not roles:
        return None
    return max(roles, key=lambda role: (role.starts_at or date.min, role.created_at))


def _ordered(started_on: date | None, ended_on: date | None) -> date | None:
    """Drops an end date that would precede the start, which legacy data does not prevent."""
    if started_on and ended_on and ended_on < started_on:
        return None
    return ended_on


def _backfill() -> None:
    bind = op.get_bind()
    people = bind.execute(
        sa.text("SELECT id, first_name, last_name, lifecycle_stage, prospect_score FROM people")
    ).all()
    roles_by_person: dict[object, dict[str, list[sa.Row]]] = defaultdict(lambda: defaultdict(list))
    for role in bind.execute(
        sa.text(
            "SELECT id, person_id, organization_id, role_type::text AS role_type, starts_at, "
            "ends_at, created_at FROM organization_roles "
            "WHERE role_type IN ('SEARCHER', 'OPERATOR')"
        )
    ).all():
        roles_by_person[role.person_id][role.role_type].append(role)

    periods: list[dict] = []
    consumed_role_ids: list[object] = []
    problems: list[str] = []

    for person in people:
        stage = (person.lifecycle_stage or "").lower()
        searcher = _latest(roles_by_person[person.id]["SEARCHER"])
        operator = _latest(roles_by_person[person.id]["OPERATOR"])
        label = f"{person.first_name} {person.last_name} ({person.id})"

        if stage == "searcher" and searcher is None:
            problems.append(f"{label}: searcher with no search fund role")
            continue
        if stage in ("operator", "exited_operator") and operator is None:
            problems.append(f"{label}: {stage} with no operating company role")
            continue
        if stage not in ("prospect", "searcher", "operator", "exited_operator"):
            problems.append(f"{label}: unsupported lifecycle_stage {person.lifecycle_stage!r}")
            continue

        # (stage, organization_id, prospect_score, started_on, ended_on, note)
        chain: list[tuple[str, object, int | None, date | None, date | None, str | None]] = []
        if stage == "prospect":
            chain.append(("PROSPECT", None, person.prospect_score, None, None, None))
        else:
            if person.prospect_score is not None:
                chain.append(
                    (
                        "PROSPECT",
                        None,
                        person.prospect_score,
                        None,
                        None,
                        "Backfilled from the legacy prospect_score column.",
                    )
                )
            if searcher is not None:
                consumed_role_ids.append(searcher.id)
                searcher_end = searcher.ends_at or (operator.starts_at if operator else None)
                chain.append(
                    (
                        "SEARCHER",
                        searcher.organization_id,
                        None,
                        searcher.starts_at,
                        _ordered(searcher.starts_at, searcher_end),
                        None,
                    )
                )
            if operator is not None:
                consumed_role_ids.append(operator.id)
                chain.append(
                    (
                        "OPERATOR",
                        operator.organization_id,
                        None,
                        operator.starts_at,
                        _ordered(operator.starts_at, operator.ends_at),
                        None,
                    )
                )
            if stage == "exited_operator":
                chain.append(
                    (
                        "EXITED_OPERATOR",
                        operator.organization_id,
                        None,
                        operator.ends_at,
                        None,
                        None,
                    )
                )

        for index, (period_stage, organization_id, score, started_on, ended_on, note) in enumerate(
            chain, start=1
        ):
            is_current = index == len(chain)
            periods.append(
                {
                    "id": uuid4(),
                    "person_id": person.id,
                    "sequence": index,
                    "stage": period_stage,
                    "organization_id": organization_id,
                    "prospect_score": score,
                    "started_on": started_on,
                    "ended_on": None if is_current else ended_on,
                    "is_current": is_current,
                    "note": note,
                }
            )

    if problems:
        raise RuntimeError(
            "Cannot backfill person_lifecycle_periods; fix these people first "
            "(attach the missing organization role or correct lifecycle_stage), then rerun:\n  "
            + "\n  ".join(problems)
        )

    if periods:
        period_table = sa.table(
            TABLE,
            sa.column("id", sa.Uuid()),
            sa.column("person_id", sa.Uuid()),
            sa.column("sequence", sa.SmallInteger()),
            sa.column("stage", lifecycle_stage_enum),
            sa.column("organization_id", sa.Uuid()),
            sa.column("prospect_score", sa.SmallInteger()),
            sa.column("started_on", sa.Date()),
            sa.column("ended_on", sa.Date()),
            sa.column("is_current", sa.Boolean()),
            sa.column("note", sa.Text()),
        )
        op.bulk_insert(period_table, periods)
    if consumed_role_ids:
        bind.execute(
            sa.text("DELETE FROM organization_roles WHERE id = ANY(:ids)"),
            {"ids": consumed_role_ids},
        )


def downgrade() -> None:
    op.add_column(
        "people",
        sa.Column(
            "lifecycle_stage", sa.String(length=50), nullable=False, server_default="prospect"
        ),
    )
    op.add_column("people", sa.Column("prospect_score", sa.Integer(), nullable=True))
    op.alter_column("people", "lifecycle_stage", server_default=None)

    op.execute(
        f"""
        UPDATE people SET lifecycle_stage = lower(p.stage::text)
        FROM {TABLE} p
        WHERE p.person_id = people.id AND p.is_current
        """
    )
    op.execute(
        f"""
        UPDATE people SET prospect_score = scored.prospect_score
        FROM (
            SELECT DISTINCT ON (person_id) person_id, prospect_score
            FROM {TABLE}
            WHERE prospect_score IS NOT NULL
            ORDER BY person_id, sequence DESC
        ) scored
        WHERE scored.person_id = people.id
        """
    )
    # Exited periods restate the operator period's company, so only searcher and operator
    # periods become roles again.
    op.execute(
        f"""
        INSERT INTO organization_roles
            (id, person_id, organization_id, role_type, starts_at, ends_at, created_at, updated_at)
        SELECT gen_random_uuid(), person_id, organization_id, stage::text::roletype,
               started_on, ended_on, created_at, updated_at
        FROM {TABLE}
        WHERE stage IN ('SEARCHER', 'OPERATOR')
        """
    )

    op.drop_table(TABLE)
    lifecycle_stage_enum.drop(op.get_bind(), checkfirst=False)
