"""narrow organization roles

`organization_roles` now holds side affiliations only. Searcher and operator are lifecycle stages
(`person_lifecycle_periods`), so they leave the `roletype` enum, and BOARD_MEMBER joins it. The
upgrade refuses to run if any searcher or operator role rows still exist.

Revision ID: 2f965e44d1ec
Revises: 2e78c3d25967
Create Date: 2026-09-29 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "2f965e44d1ec"
down_revision: str | Sequence[str] | None = "2e78c3d25967"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


NEW_ROLES = ("INVESTOR", "ADVISOR", "BOARD_MEMBER", "BROKER", "LENDER", "OTHER")
OLD_ROLES = ("SEARCHER", "OPERATOR", "INVESTOR", "ADVISOR", "BROKER", "LENDER", "OTHER")


def _swap_enum(values: tuple[str, ...], cast_expression: str) -> None:
    op.execute("ALTER TYPE roletype RENAME TO roletype_previous")
    postgresql.ENUM(*values, name="roletype").create(op.get_bind(), checkfirst=False)
    op.execute(
        "ALTER TABLE organization_roles ALTER COLUMN role_type TYPE roletype "
        f"USING ({cast_expression})::roletype"
    )
    op.execute("DROP TYPE roletype_previous")


def upgrade() -> None:
    lifecycle_roles = op.get_bind().execute(
        sa.text("SELECT count(*) FROM organization_roles WHERE role_type IN ('SEARCHER', 'OPERATOR')")
    ).scalar()
    if lifecycle_roles:
        raise RuntimeError(
            f"{lifecycle_roles} searcher/operator rows remain in organization_roles; "
            "record them as lifecycle periods and delete them first."
        )
    _swap_enum(NEW_ROLES, "role_type::text")


def downgrade() -> None:
    _swap_enum(OLD_ROLES, "CASE WHEN role_type::text = 'BOARD_MEMBER' THEN 'OTHER' ELSE role_type::text END")
