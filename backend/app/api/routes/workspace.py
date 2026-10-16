"""The workspace a request acts in, who is signed in to it, and inviting people to it."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.api.deps import get_db_session, require_workspace_admin
from app.auth.principal import Principal, current_principal
from app.auth.workos import WorkOSClient, WorkOSError, get_workos_client
from app.models import Workspace, WorkspaceMembership

router = APIRouter(tags=["workspace"])


class WorkspaceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str


class MeRead(BaseModel):
    """The signed-in person, as this workspace knows them."""

    name: str | None
    email: str
    team_member_id: UUID
    team_member_name: str
    is_admin: bool


class MemberRead(BaseModel):
    id: UUID
    name: str | None
    email: str
    team_member_id: UUID
    team_member_name: str
    last_signed_in_at: datetime


class InvitationCreate(BaseModel):
    # WorkOS checks the address properly; this only catches obvious typos before calling it.
    email: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
        ),
    ]
    role: Literal["member", "admin"] = "member"


class InvitationRead(BaseModel):
    id: str
    email: str
    state: str
    expires_at: str


@router.get("/workspace", response_model=WorkspaceRead)
async def read_workspace(
    principal: Principal = Depends(current_principal),
    session: AsyncSession = Depends(get_db_session),
) -> Workspace:
    """The workspace this request acts in, so the UI can name the customer instead of hardcoding one."""
    workspace = await session.get(Workspace, principal.workspace_id)
    if workspace is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This workspace no longer exists.")
    return workspace


@router.get("/me", response_model=MeRead)
async def read_me(
    principal: Principal = Depends(current_principal),
    session: AsyncSession = Depends(get_db_session),
) -> MeRead:
    membership = await session.scalar(
        select(WorkspaceMembership)
        .options(joinedload(WorkspaceMembership.team_member))
        .where(WorkspaceMembership.id == principal.membership_id)
    )
    if membership is None:  # current_principal just created or found it.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Your membership no longer exists.")
    return MeRead(
        name=membership.name,
        email=membership.email,
        team_member_id=membership.team_member_id,
        team_member_name=membership.team_member.name,
        is_admin=principal.is_admin,
    )


@router.get("/workspace/members", response_model=list[MemberRead])
async def list_members(session: AsyncSession = Depends(get_db_session)) -> list[MemberRead]:
    """Everyone who has signed in to this workspace."""
    memberships = await session.scalars(
        select(WorkspaceMembership)
        .options(joinedload(WorkspaceMembership.team_member))
        .order_by(WorkspaceMembership.email)
    )
    return [
        MemberRead(
            id=membership.id,
            name=membership.name,
            email=membership.email,
            team_member_id=membership.team_member_id,
            team_member_name=membership.team_member.name,
            last_signed_in_at=membership.last_signed_in_at,
        )
        for membership in memberships
    ]


@router.post(
    "/workspace/invitations", response_model=InvitationRead, status_code=status.HTTP_201_CREATED
)
async def invite_member(
    payload: InvitationCreate,
    principal: Principal = Depends(require_workspace_admin),
    workos: WorkOSClient = Depends(get_workos_client),
) -> InvitationRead:
    """Emails an invitation to join this workspace. Only admins can invite. Accepting it creates
    the person's account and adds them to the workspace's WorkOS organization; they appear in the
    member list after their first sign-in."""
    try:
        invitation = await workos.send_invitation(
            payload.email,
            organization_id=principal.workos_organization_id,
            role_slug=payload.role,
        )
    except WorkOSError as error:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, "The invitation couldn't be sent. Try again."
        ) from error
    return InvitationRead(
        id=invitation.id,
        email=invitation.email,
        state=invitation.state,
        expires_at=invitation.expires_at,
    )
