"""What every route can depend on: a database session confined to the signed-in person's workspace,
and the team member they act as.

Both come from the verified sign-in (`app.auth.principal`), never from anything the client sends.
"""

from uuid import UUID

from fastapi import Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.principal import Principal, SignedInRequest, current_principal, signed_in_request
from app.models import TeamMember


async def get_db_session(
    signed_in: SignedInRequest = Depends(signed_in_request),
) -> AsyncSession:
    """The request's session, confined to the signed-in person's workspace. The same session that
    sign-in used, so a request takes one database connection."""
    return signed_in.session


async def acting_team_member(
    principal: Principal = Depends(current_principal),
    session: AsyncSession = Depends(get_db_session),
) -> TeamMember:
    """The team member the signed-in person acts as: whoever records something is attributed to it.

    It is the one place "who did this" comes from, never a field in a payload, so no one can record
    something as someone else.
    """
    member = await session.get(TeamMember, principal.team_member_id)
    if member is None:  # The membership's foreign key makes this unreachable short of a race.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your team member record is missing.")
    return member


async def acting_team_member_id(principal: Principal = Depends(current_principal)) -> UUID:
    """`acting_team_member`'s ID, for services that record who acted without loading the row."""
    return principal.team_member_id


async def require_workspace_admin(
    principal: Principal = Depends(current_principal),
) -> Principal:
    """For changes only the workspace's admins may make, such as inviting people."""
    if not principal.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a workspace admin can do this.")
    return principal


__all__ = [
    "acting_team_member",
    "acting_team_member_id",
    "get_db_session",
    "require_workspace_admin",
]
