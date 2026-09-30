"""merge multi-portfolio companies and investments

Revision ID: 1785ee5843e5
Revises: 40c256aec9bb, be21cac8a1ee
Create Date: 2026-09-30 14:02:47.997359

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '1785ee5843e5'
down_revision: Union[str, Sequence[str], None] = ('40c256aec9bb', 'be21cac8a1ee')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
