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
from app.models import Organization, OrganizationType, SearchFund, SearchPhase, SearchType
from app.schemas.search_funds import SearchFundCreate, SearchFundRead, SearchFundUpdate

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


def serialize_search_fund(search_fund: SearchFund) -> SearchFundRead:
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
        operating_company_id=operating_company.id if operating_company else None,
        operating_company_name=operating_company.name if operating_company else None,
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
    )
    session.add(search_fund)
    if operating_company is not None:
        operating_company.parent_organization_id = organization.id
    new_organization_id = organization.id
    await session.commit()
    session.expire_all()
    return serialize_search_fund(await get_search_fund_or_404(new_organization_id, session))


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
    return [serialize_search_fund(fund) for fund in funds]


@router.get("/{organization_id}", response_model=SearchFundRead)
async def read_search_fund(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> SearchFundRead:
    return serialize_search_fund(await get_search_fund_or_404(organization_id, session))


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
    return serialize_search_fund(await get_search_fund_or_404(organization_id, session))


@router.delete("/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_search_fund(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    search_fund = await get_search_fund_or_404(organization_id, session)
    organization = search_fund.organization
    # The child survives the fund; it just stops pointing at it.
    await set_operating_company(session, organization, None)
    await session.delete(search_fund)
    await session.flush()
    await session.delete(organization)
    await session.commit()
