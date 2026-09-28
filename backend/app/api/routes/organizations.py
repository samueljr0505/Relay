from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.models import Organization, OrganizationType, SearchFund
from app.schemas.organizations import OrganizationCreate, OrganizationRead, OrganizationUpdate

router = APIRouter(prefix="/organizations", tags=["organizations"])


async def get_organization_or_404(
    organization_id: UUID, session: AsyncSession
) -> Organization:
    organization = await session.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    return organization


@router.post("", response_model=OrganizationRead, status_code=status.HTTP_201_CREATED)
async def create_organization(
    payload: OrganizationCreate, session: AsyncSession = Depends(get_db_session)
) -> Organization:
    if payload.parent_organization_id:
        parent = await get_organization_or_404(payload.parent_organization_id, session)

    organization_data = payload.model_dump()
    if organization_data["website"] is not None:
        organization_data["website"] = str(organization_data["website"])
    organization = Organization(**organization_data)
    session.add(organization)
    if organization.organization_type == OrganizationType.SEARCH_FUND:
        # Every search fund gets its detail row; search_type stays unset until recorded.
        await session.flush()
        session.add(SearchFund(organization_id=organization.id))
    await session.commit()
    await session.refresh(organization)
    return organization


@router.get("", response_model=list[OrganizationRead])
async def list_organizations(
    organization_type: str | None = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> list[Organization]:
    query = select(Organization)
    if organization_type:
        query = query.where(Organization.organization_type == organization_type)
    result = await session.scalars(query.order_by(Organization.name))
    return list(result.all())


@router.get("/{organization_id}", response_model=OrganizationRead)
async def read_organization(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> Organization:
    return await get_organization_or_404(organization_id, session)


@router.patch("/{organization_id}", response_model=OrganizationRead)
async def update_organization(
    organization_id: UUID,
    payload: OrganizationUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    organization = await get_organization_or_404(organization_id, session)
    changes = payload.model_dump(exclude_unset=True, mode="json")
    if "parent_organization_id" in changes and changes["parent_organization_id"]:
        await get_organization_or_404(changes["parent_organization_id"], session)
    for field, value in changes.items():
        setattr(organization, field, value)
    await session.commit()
    await session.refresh(organization)
    return organization


@router.delete("/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    organization = await get_organization_or_404(organization_id, session)
    await session.execute(delete(SearchFund).where(SearchFund.organization_id == organization_id))
    await session.delete(organization)
    await session.commit()
