"""Search Fund API.

A search fund is the parent; its acquired operating company (if any) is the child. The link is
stored on the child: the operating company's `parent_organization_id` points at the search fund's
organization. For now it is single-child only (a partial unique index on `organizations`) — the
traditional single-acquisition model, not a CCV/sponsor structure with several portfolio companies
under one fund.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.session import get_db_session
from app.models import (
    Investment,
    LifecyclePeriod,
    Opportunity,
    Organization,
    OrganizationRole,
    OrganizationType,
    Person,
    PersonLifecycleStage,
    SearchFund,
    SearchPhase,
    SearchType,
)
from app.schemas.search_funds import (
    SearcherRead,
    SearchFundBulkDeleteRequest,
    SearchFundBulkDeleteResponse,
    SearchFundCreate,
    SearchFundRead,
    SearchFundUpdate,
)

router = APIRouter(prefix="/search-funds", tags=["search-funds"])


def operating_company_of(organization: Organization) -> Organization | None:
    """The fund's child. Requires `organization.children` to be loaded."""
    return next(
        (
            child
            for child in organization.children
            if child.organization_type == OrganizationType.OPERATING_COMPANY
        ),
        None,
    )


async def search_fund_read(session: AsyncSession, organization_id: UUID) -> SearchFundRead:
    search_fund = await get_search_fund_or_404(organization_id, session)
    searchers = await load_searchers(session, [organization_id])
    investors = await load_investors(session, [organization_id])
    return serialize_search_fund(
        search_fund, searchers.get(organization_id, []), investors.get(organization_id, [])
    )


async def get_search_fund_or_404(organization_id: UUID, session: AsyncSession) -> SearchFund:
    query = (
        select(SearchFund)
        .where(SearchFund.organization_id == organization_id)
        .options(selectinload(SearchFund.organization).selectinload(Organization.children))
    )
    search_fund = await session.scalar(query)
    if search_fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search fund not found")
    return search_fund


async def validate_operating_company(
    operating_company_id: UUID, session: AsyncSession, *, fund_organization_id: UUID | None
) -> Organization:
    """Confirms an organization can become this search fund's child and returns it.

    It must exist, be typed as an operating company, and not already be the child of a *different*
    parent. `fund_organization_id` is this fund's own organization id (None while creating), so
    re-saving the same link isn't rejected.
    """
    organization = await session.get(Organization, operating_company_id)
    if organization is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="operating_company_id does not reference an existing organization",
        )
    if organization.organization_type != OrganizationType.OPERATING_COMPANY:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="operating_company_id must reference an organization of type operating_company",
        )
    if (
        organization.parent_organization_id is not None
        and organization.parent_organization_id != fund_organization_id
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That operating company is already linked to another search fund",
        )
    return organization


async def set_operating_company(
    session: AsyncSession, fund_organization: Organization, operating_company: Organization | None
) -> None:
    """Makes `operating_company` the fund's only child, or detaches the current one if None."""
    current = operating_company_of(fund_organization)
    if current is not None and (operating_company is None or current.id != operating_company.id):
        current.parent_organization_id = None
        # Free the single-child slot before assigning the replacement.
        await session.flush()
    if operating_company is not None:
        operating_company.parent_organization_id = fund_organization.id


async def load_searchers(
    session: AsyncSession, organization_ids: list[UUID]
) -> dict[UUID, list[SearcherRead]]:
    """Everyone with a searcher period at each fund, current or past, once per person."""
    if not organization_ids:
        return {}
    rows = await session.execute(
        select(LifecyclePeriod.organization_id, Person.id, Person.first_name, Person.last_name)
        .join(Person, Person.id == LifecyclePeriod.person_id)
        .where(
            LifecyclePeriod.stage == PersonLifecycleStage.SEARCHER,
            LifecyclePeriod.organization_id.in_(organization_ids),
        )
        .order_by(Person.last_name, Person.first_name)
    )
    searchers: dict[UUID, list[SearcherRead]] = {}
    for organization_id, person_id, first_name, last_name in rows.all():
        fund_searchers = searchers.setdefault(organization_id, [])
        if all(existing.person_id != person_id for existing in fund_searchers):
            fund_searchers.append(SearcherRead(person_id=person_id, name=f"{first_name} {last_name}"))
    return searchers


async def load_investors(
    session: AsyncSession, organization_ids: list[UUID]
) -> dict[UUID, list[str]]:
    """Names of the organizations that have invested in each fund."""
    if not organization_ids:
        return {}
    rows = await session.execute(
        select(Investment.recipient_organization_id, Organization.name)
        .join(Organization, Organization.id == Investment.investor_organization_id)
        .where(Investment.recipient_organization_id.in_(organization_ids))
        .order_by(Organization.name)
    )
    investors: dict[UUID, list[str]] = {}
    for organization_id, name in rows.all():
        fund_investors = investors.setdefault(organization_id, [])
        if name not in fund_investors:
            fund_investors.append(name)
    return investors


def serialize_search_fund(
    search_fund: SearchFund, searchers: list[SearcherRead], investors: list[str]
) -> SearchFundRead:
    organization = search_fund.organization
    operating_company = operating_company_of(organization)
    return SearchFundRead(
        organization_id=search_fund.organization_id,
        name=organization.name,
        website=organization.website,
        industry=organization.industry,
        headquarters=organization.headquarters,
        status=organization.status,
        search_type=search_fund.search_type,
        phase=search_fund.phase,
        search_start_date=search_fund.search_start_date,
        search_end_date=search_fund.search_end_date,
        target_geographies=search_fund.target_geographies,
        target_industries=search_fund.target_industries,
        target_revenue_min=search_fund.target_revenue_min,
        target_revenue_max=search_fund.target_revenue_max,
        target_ebitda_min=search_fund.target_ebitda_min,
        target_ebitda_max=search_fund.target_ebitda_max,
        gap_search_fund=search_fund.gap_search_fund,
        commitment_status=search_fund.commitment_status,
        operating_company_id=operating_company.id if operating_company else None,
        operating_company_name=operating_company.name if operating_company else None,
        searchers=searchers,
        investors=investors,
        created_at=search_fund.created_at,
        updated_at=search_fund.updated_at,
    )


@router.post("", response_model=SearchFundRead, status_code=status.HTTP_201_CREATED)
async def create_search_fund(
    payload: SearchFundCreate, session: AsyncSession = Depends(get_db_session)
) -> SearchFundRead:
    operating_company = None
    if payload.operating_company_id is not None:
        operating_company = await validate_operating_company(
            payload.operating_company_id, session, fund_organization_id=None
        )

    organization = Organization(
        name=payload.name,
        organization_type=OrganizationType.SEARCH_FUND,
        website=str(payload.website) if payload.website else None,
        industry=payload.industry,
        headquarters=payload.headquarters,
    )
    session.add(organization)
    await session.flush()

    search_fund = SearchFund(
        organization_id=organization.id,
        search_type=payload.search_type,
        phase=payload.phase,
        search_start_date=payload.search_start_date,
        search_end_date=payload.search_end_date,
        target_geographies=payload.target_geographies,
        target_industries=payload.target_industries,
        target_revenue_min=payload.target_revenue_min,
        target_revenue_max=payload.target_revenue_max,
        target_ebitda_min=payload.target_ebitda_min,
        target_ebitda_max=payload.target_ebitda_max,
        gap_search_fund=payload.gap_search_fund,
        commitment_status=payload.commitment_status,
    )
    session.add(search_fund)
    if operating_company is not None:
        operating_company.parent_organization_id = organization.id
    new_organization_id = organization.id
    await session.commit()
    session.expire_all()
    return await search_fund_read(session, new_organization_id)


@router.get("", response_model=list[SearchFundRead])
async def list_search_funds(
    phase: SearchPhase | None = Query(default=None),
    search_type: SearchType | None = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> list[SearchFundRead]:
    query = select(SearchFund).options(
        selectinload(SearchFund.organization).selectinload(Organization.children)
    )
    if phase is not None:
        query = query.where(SearchFund.phase == phase)
    if search_type is not None:
        query = query.where(SearchFund.search_type == search_type)
    result = await session.scalars(query)
    funds = sorted(result.all(), key=lambda fund: fund.organization.name)
    organization_ids = [fund.organization_id for fund in funds]
    searchers = await load_searchers(session, organization_ids)
    investors = await load_investors(session, organization_ids)
    return [
        serialize_search_fund(
            fund, searchers.get(fund.organization_id, []), investors.get(fund.organization_id, [])
        )
        for fund in funds
    ]


@router.get("/{organization_id}", response_model=SearchFundRead)
async def read_search_fund(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> SearchFundRead:
    return await search_fund_read(session, organization_id)


@router.patch("/{organization_id}", response_model=SearchFundRead)
async def update_search_fund(
    organization_id: UUID,
    payload: SearchFundUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> SearchFundRead:
    search_fund = await get_search_fund_or_404(organization_id, session)
    changes = payload.model_dump(exclude_unset=True, mode="json")

    organization_fields = {"name", "website", "industry", "headquarters", "status"}
    organization_changes = {key: changes.pop(key) for key in organization_fields if key in changes}

    # These columns are NOT NULL, so an explicit null means "no change".
    for required_field in ("phase", "gap_search_fund"):
        if changes.get(required_field, "") is None:
            changes.pop(required_field)
    change_operating_company = "operating_company_id" in changes
    new_operating_company_id = changes.pop("operating_company_id", None)
    new_operating_company = None
    if new_operating_company_id is not None:
        new_operating_company = await validate_operating_company(
            UUID(new_operating_company_id), session, fund_organization_id=organization_id
        )

    for field, value in organization_changes.items():
        setattr(search_fund.organization, field, value)
    for field, value in changes.items():
        setattr(search_fund, field, value)
    if change_operating_company:
        await set_operating_company(session, search_fund.organization, new_operating_company)

    await session.commit()
    session.expire_all()
    return await search_fund_read(session, organization_id)


async def delete_search_funds(session: AsyncSession, organization_ids: list[UUID]) -> int:
    """Deletes the given search funds and their organization rows. Does not commit.

    A fund that people, roles, opportunities or investments still point at is refused with a 409
    (and nothing is deleted): those records are history the CRM keeps, not something to cascade.
    The fund's operating company survives; it just stops pointing at the fund.
    """
    result = await session.scalars(
        select(SearchFund)
        .where(SearchFund.organization_id.in_(organization_ids))
        .options(selectinload(SearchFund.organization).selectinload(Organization.children))
    )
    funds = list(result.all())
    if not funds:
        return 0

    fund_organization_ids = [fund.organization_id for fund in funds]
    fund_ids = [fund.id for fund in funds]
    referenced: set[UUID] = set()
    for query in (
        select(LifecyclePeriod.organization_id).where(
            LifecyclePeriod.organization_id.in_(fund_organization_ids)
        ),
        select(OrganizationRole.organization_id).where(
            OrganizationRole.organization_id.in_(fund_organization_ids)
        ),
        select(Investment.recipient_organization_id).where(
            Investment.recipient_organization_id.in_(fund_organization_ids)
        ),
        select(Investment.investor_organization_id).where(
            Investment.investor_organization_id.in_(fund_organization_ids)
        ),
        select(SearchFund.organization_id)
        .join(Opportunity, Opportunity.search_fund_id == SearchFund.id)
        .where(SearchFund.id.in_(fund_ids)),
    ):
        referenced.update((await session.scalars(query)).all())
    if referenced:
        names = sorted(fund.organization.name for fund in funds if fund.organization_id in referenced)
        subject = names[0] if len(names) == 1 else f"{len(names)} of these search funds ({', '.join(names)})"
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Can't delete {subject}: people or other records are still linked to it. "
                "Move or remove those first."
            ),
        )

    for fund in funds:
        for child in fund.organization.children:
            child.parent_organization_id = None
    await session.flush()
    for fund in funds:
        await session.delete(fund)
    await session.flush()
    for fund in funds:
        await session.delete(fund.organization)
    await session.flush()
    return len(funds)


@router.delete("/bulk", response_model=SearchFundBulkDeleteResponse)
async def bulk_delete_search_funds(
    payload: SearchFundBulkDeleteRequest, session: AsyncSession = Depends(get_db_session)
) -> SearchFundBulkDeleteResponse:
    deleted_count = await delete_search_funds(session, payload.organization_ids)
    await session.commit()
    return SearchFundBulkDeleteResponse(deleted_count=deleted_count)


@router.delete("/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_search_fund(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    if await delete_search_funds(session, [organization_id]) == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search fund not found")
    await session.commit()
