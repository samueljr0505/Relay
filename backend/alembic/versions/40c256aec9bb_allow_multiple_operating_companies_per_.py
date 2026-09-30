"""allow multiple operating companies per search fund

Revision ID: 40c256aec9bb
Revises: 1dccd9d6cc9a
Create Date: 2026-09-30 10:49:10.007182

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '40c256aec9bb'
down_revision: Union[str, Sequence[str], None] = '1dccd9d6cc9a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Was a belt-and-suspenders backstop for the "one operating company per fund" rule, which the
    # app layer (app.services.organizations.validate_parent) also enforced. Dropping both lets a
    # search fund own several portfolio companies (CCV/sponsor structures).
    op.drop_index(
        "uq_organizations_one_operating_company_per_parent",
        table_name="organizations",
    )


def downgrade() -> None:
    op.create_index(
        "uq_organizations_one_operating_company_per_parent",
        "organizations",
        ["parent_organization_id"],
        unique=True,
        postgresql_where=sa.text("organization_type = 'OPERATING_COMPANY'"),
    )
