from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.models import TeamMember
from app.schemas.people_details import TeamMemberRead

router = APIRouter(prefix="/team-members", tags=["team-members"])


@router.get("", response_model=list[TeamMemberRead])
async def list_team_members(session: AsyncSession = Depends(get_db_session)) -> list[TeamMember]:
    """The workspace's roster, for lead pickers and "logged by" choices."""
    result = await session.scalars(
        select(TeamMember).where(TeamMember.is_active).order_by(TeamMember.name)
    )
    return list(result.all())
