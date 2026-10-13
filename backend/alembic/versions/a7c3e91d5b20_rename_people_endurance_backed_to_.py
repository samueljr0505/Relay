"""rename people.endurance_backed to backed_by_home_firm

Revision ID: a7c3e91d5b20
Revises: 3b24070173dd
Create Date: 2026-10-13 13:34:56.050911

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'a7c3e91d5b20'
down_revision: Union[str, Sequence[str], None] = '3b24070173dd'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("people", "endurance_backed", new_column_name="backed_by_home_firm")


def downgrade() -> None:
    op.alter_column("people", "backed_by_home_firm", new_column_name="endurance_backed")
