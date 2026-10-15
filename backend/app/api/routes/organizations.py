from datetime import UTC, date, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.api.errors import organization_http_error
from app.db.session import get_db_session
from app.models import Organization, OrganizationRole, OrganizationType, Person, SearchFund
from app.schemas.organizations import (
    InvestorMatchRead,
    OrganizationCreate,
    OrganizationRead,
    OrganizationRoleCreate,
    OrganizationRoleRead,
    OrganizationRoleUpdate,
    OrganizationUpdate,
)
from app.services.details import set_organization_industry
from app.services.investor_duplicates import find_duplicate_investors
from app.services.lifecycle import LifecycleError, detach_operating_company, record_acquisition
from app.services.organizations import (
    OrganizationRuleError,
    delete_organizations,
    validate_home_firm,
    validate_investor_type,
    validate_parent,
)
from app.services.sectors import InvalidSectorError, normalize_sector

router = APIRouter(prefix="/organizations", tags=["organizations"])


async def get_organization_or_404(organization_id: UUID, session: AsyncSession) -> Organization:
    organization = await session.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    return organization


async def acquire_through_workflow(
    session: AsyncSession, company: Organization, search_fund_id: UUID
) -> None:
    """Pointing an operating company at a search fund *is* an acquisition, so it goes through the
    same workflow as everywhere else (fund phase, promoted searchers, activity) rather than
    writing the parent link alone. The date is unknown here, so it stays unknown."""
    try:
        await record_acquisition(session, search_fund_id, company, None)
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error


@router.get("/investor-matches", response_model=list[InvestorMatchRead])
async def investor_matches(
    name: str = Query(min_length=1),
    website: str | None = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> list[Organization]:
    """Existing investors that look like the one being entered (same normalized name or website
    domain), so a duplicate can be flagged before it is created. Never merges anything."""
    return await find_duplicate_investors(session, name, website)


@router.post("", response_model=OrganizationRead, status_code=status.HTTP_201_CREATED)
async def create_organization(
    payload: OrganizationCreate, session: AsyncSession = Depends(get_db_session)
) -> Organization:
    if payload.organization_type == OrganizationType.INVESTOR and not payload.confirm_duplicate:
        matches = await find_duplicate_investors(
            session, payload.name, str(payload.website) if payload.website else None
        )
        if matches:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"An investor that looks the same already exists: {matches[0].name}. "
                    "Use that one, or confirm to create a separate organization."
                ),
            )
    try:
        validate_home_firm(
            organization_type=payload.organization_type, is_home_firm=payload.is_home_firm
        )
        await validate_parent(
            session,
            organization_id=None,
            organization_type=payload.organization_type,
            parent_id=payload.parent_organization_id,
        )
    except OrganizationRuleError as error:
        raise organization_http_error(error) from error

    organization_data = payload.model_dump(exclude={"confirm_duplicate"})
    industry = organization_data.pop("industry")
    if organization_data["website"] is not None:
        organization_data["website"] = str(organization_data["website"])
    is_company = payload.organization_type == OrganizationType.OPERATING_COMPANY
    if is_company:
        # An operating company's parent is set only by the acquisition workflow, below.
        organization_data["parent_organization_id"] = None
        try:
            industry = normalize_sector(industry)
        except InvalidSectorError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
    organization = Organization(**organization_data)
    session.add(organization)
    await set_organization_industry(session, organization, industry)
    if organization.organization_type == OrganizationType.SEARCH_FUND:
        # Every search fund gets its detail row; search_type stays unset until recorded.
        await session.flush()
        session.add(SearchFund(organization_id=organization.id))
    if is_company and payload.parent_organization_id is not None:
        await session.flush()
        await acquire_through_workflow(session, organization, payload.parent_organization_id)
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
    if "organization_type" in changes:
        try:
            await validate_investor_type(
                session,
                organization=organization,
                new_type=OrganizationType(changes["organization_type"]),
            )
        except OrganizationRuleError as error:
            raise organization_http_error(error) from error
    if "is_home_firm" in changes or "organization_type" in changes:
        try:
            validate_home_firm(
                organization_type=OrganizationType(
                    changes.get("organization_type", organization.organization_type)
                ),
                is_home_firm=changes.get("is_home_firm", organization.is_home_firm),
            )
        except OrganizationRuleError as error:
            raise organization_http_error(error) from error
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
    if (
        "status" in changes
        and organization.organization_type == OrganizationType.OPERATING_COMPANY
        and (changes["status"] == "exited") != (organization.status == "exited")
    ):
        # Exiting and reactivating are events (a date, operators, board seats), not a field edit.
        raise HTTPException(
            status_code=409,
            detail="Use Mark as Exited or Reactivate to change whether a company has exited.",
        )
    change_industry = "industry" in changes
    industry = changes.pop("industry", None)
    ends_as_company = (
        OrganizationType(changes["organization_type"])
        if "organization_type" in changes
        else organization.organization_type
    ) == OrganizationType.OPERATING_COMPANY
    if change_industry and ends_as_company:
        try:
            industry = normalize_sector(industry)
        except InvalidSectorError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
    parent_change = None
    if ends_as_company and "parent_organization_id" in changes:
        # Handled below by the acquisition workflow, not by a bare column write.
        parent_change = changes.pop("parent_organization_id")
        parent_change = UUID(str(parent_change)) if parent_change else None
    for field, value in changes.items():
        setattr(organization, field, value)
    if change_industry:
        await set_organization_industry(session, organization, industry)
    if ends_as_company and "parent_organization_id" in payload.model_fields_set:
        current_parent = organization.parent_organization_id
        if parent_change != current_parent:
            if current_parent is not None:
                await detach_operating_company(session, current_parent, organization)
            if parent_change is not None:
                await acquire_through_workflow(session, organization, parent_change)
    await session.commit()
    await session.refresh(organization)
    return organization


def role_is_current(ends_at: date | None) -> bool:
    """A seat is over from its end date onward, so ending it today takes effect today; a future end
    date leaves it current until then."""
    return ends_at is None or ends_at > datetime.now(UTC).date()


def serialize_role(role: OrganizationRole) -> OrganizationRoleRead:
    return OrganizationRoleRead(
        id=role.id,
        person_id=role.person_id,
        person_name=f"{role.person.first_name} {role.person.last_name}",
        role_type=role.role_type,
        title=role.title,
        starts_at=role.starts_at,
        ends_at=role.ends_at,
        is_current=role_is_current(role.ends_at),
    )


@router.get("/{organization_id}/roles", response_model=list[OrganizationRoleRead])
async def list_organization_roles(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[OrganizationRoleRead]:
    """Who has a non-lifecycle affiliation here (e.g. board member, advisor)."""
    await get_organization_or_404(organization_id, session)
    result = await session.scalars(
        select(OrganizationRole)
        .where(OrganizationRole.organization_id == organization_id)
        .options(joinedload(OrganizationRole.person))
        .order_by(OrganizationRole.starts_at.desc().nullslast())
    )
    return [serialize_role(role) for role in result.all()]


@router.post(
    "/{organization_id}/roles",
    response_model=OrganizationRoleRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_organization_role(
    organization_id: UUID,
    payload: OrganizationRoleCreate,
    session: AsyncSession = Depends(get_db_session),
) -> OrganizationRoleRead:
    await get_organization_or_404(organization_id, session)
    if await session.get(Person, payload.person_id) is None:
        raise HTTPException(status_code=422, detail="person_id not found.")
    if payload.starts_at and payload.ends_at and payload.ends_at < payload.starts_at:
        raise HTTPException(status_code=422, detail="A role cannot end before it starts.")
    duplicate = await session.scalar(
        select(OrganizationRole.id).where(
            OrganizationRole.organization_id == organization_id,
            OrganizationRole.person_id == payload.person_id,
            OrganizationRole.role_type == payload.role_type,
            OrganizationRole.ends_at.is_(None),
        )
    )
    if duplicate is not None and payload.ends_at is None:
        raise HTTPException(
            status_code=409, detail="This person already holds that role here with no end date."
        )
    role = OrganizationRole(
        organization_id=organization_id,
        person_id=payload.person_id,
        role_type=payload.role_type,
        title=payload.title,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
    )
    session.add(role)
    await session.commit()
    loaded = await session.scalar(
        select(OrganizationRole)
        .where(OrganizationRole.id == role.id)
        .options(joinedload(OrganizationRole.person))
        .execution_options(populate_existing=True)
    )
    assert loaded is not None
    return serialize_role(loaded)


@router.patch("/roles/{role_id}", response_model=OrganizationRoleRead)
async def update_organization_role(
    role_id: UUID,
    payload: OrganizationRoleUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> OrganizationRoleRead:
    role = await session.get(OrganizationRole, role_id)
    if role is None:
        raise HTTPException(status_code=404, detail="Role not found")
    changes = payload.model_dump(exclude_unset=True)
    starts_at = changes.get("starts_at", role.starts_at)
    ends_at = changes.get("ends_at", role.ends_at)
    if starts_at and ends_at and ends_at < starts_at:
        raise HTTPException(status_code=422, detail="A role cannot end before it starts.")
    if ends_at is None:
        # Re-opening a seat must not leave the same person with two open ones.
        other_open = await session.scalar(
            select(OrganizationRole.id).where(
                OrganizationRole.id != role.id,
                OrganizationRole.organization_id == role.organization_id,
                OrganizationRole.person_id == role.person_id,
                OrganizationRole.role_type == role.role_type,
                OrganizationRole.ends_at.is_(None),
            )
        )
        if other_open is not None:
            raise HTTPException(
                status_code=409, detail="This person already holds that role here with no end date."
            )
    for field, value in changes.items():
        setattr(role, field, value)
    await session.commit()
    loaded = await session.scalar(
        select(OrganizationRole)
        .where(OrganizationRole.id == role.id)
        .options(joinedload(OrganizationRole.person))
        .execution_options(populate_existing=True)
    )
    assert loaded is not None
    return serialize_role(loaded)


@router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization_role(
    role_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    role = await session.get(OrganizationRole, role_id)
    if role is None:
        raise HTTPException(status_code=404, detail="Role not found")
    await session.delete(role)
    await session.commit()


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
