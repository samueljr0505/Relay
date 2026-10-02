from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.api.errors import organization_http_error
from app.db.session import get_db_session
from app.models import Organization, OrganizationRole, OrganizationType, SearchFund
from app.schemas.organizations import (
    OrganizationCreate,
    OrganizationRead,
    OrganizationRoleRead,
    OrganizationUpdate,
)
from app.services.details import set_organization_industry
from app.services.organizations import (
    OrganizationRuleError,
    delete_organizations,
    validate_parent,
)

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
    try:
        await validate_parent(
            session,
            organization_id=None,
            organization_type=payload.organization_type,
            parent_id=payload.parent_organization_id,
        )
    except OrganizationRuleError as error:
        raise organization_http_error(error) from error

    organization_data = payload.model_dump()
    industry = organization_data.pop("industry")
    if organization_data["website"] is not None:
        organization_data["website"] = str(organization_data["website"])
    organization = Organization(**organization_data)
    session.add(organization)
    await set_organization_industry(session, organization, industry)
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
    if "parent_organization_id" in changes or "organization_type" in changes:
        # Check the parent and type the organization will end up with, not just what was sent.
        new_parent = changes.get("parent_organization_id", organization.parent_organization_id)
        try:
            await validate_parent(
                session,
                organization_id=organization.id,
                organization_type=OrganizationType(
                    changes.get("organization_type", organization.organization_type)
                ),
                parent_id=UUID(str(new_parent)) if new_parent else None,
            )
        except OrganizationRuleError as error:
            raise organization_http_error(error) from error
    change_industry = "industry" in changes
    industry = changes.pop("industry", None)
    for field, value in changes.items():
        setattr(organization, field, value)
    if change_industry:
        await set_organization_industry(session, organization, industry)
    await session.commit()
    await session.refresh(organization)
    return organization


@router.get("/{organization_id}/roles", response_model=list[OrganizationRoleRead])
async def list_organization_roles(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[OrganizationRoleRead]:
    """Who has a non-lifecycle affiliation here (e.g. board member, advisor) — see
    `PersonRoleCreate`, which is the only way these are created, from the Person record."""
    await get_organization_or_404(organization_id, session)
    result = await session.scalars(
        select(OrganizationRole)
        .where(OrganizationRole.organization_id == organization_id)
        .options(joinedload(OrganizationRole.person))
        .order_by(OrganizationRole.starts_at.desc().nullslast())
    )
    return [
        OrganizationRoleRead(
            id=role.id,
            person_id=role.person_id,
            person_name=f"{role.person.first_name} {role.person.last_name}",
            role_type=role.role_type,
            title=role.title,
            starts_at=role.starts_at,
            ends_at=role.ends_at,
        )
        for role in result.all()
    ]


@router.delete("/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    await get_organization_or_404(organization_id, session)
    try:
        await delete_organizations(session, [organization_id])
    except OrganizationRuleError as error:
        raise organization_http_error(error) from error
    await session.commit()
