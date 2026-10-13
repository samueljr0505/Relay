from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import current_workspace_id, get_db_session
from app.models import Workspace

router = APIRouter(prefix="/workspace", tags=["workspace"])


class WorkspaceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str


@router.get("", response_model=WorkspaceRead)
async def read_workspace(
    workspace_id: UUID = Depends(current_workspace_id),
    session: AsyncSession = Depends(get_db_session),
) -> Workspace:
    """The workspace this request acts in, so the UI can name the customer instead of hardcoding one."""
    workspace = await session.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This workspace no longer exists.")
    return workspace
