"""Search Fund API.

A search fund is the parent; the operating companies it has acquired are its children. The link is
stored on each child: an operating company's `parent_organization_id` points at the search fund's
organization. A fund may have several (CCV/sponsor structures) — see `OwnershipRelationship` (the
`/api/organizations/{id}/ownership` routes) for each one's ownership stake.
"""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.errors import organization_http_error
from app.api.deps import acting_team_member_id, get_db_session
from app.models import (
    CommitmentStatus,
    Investment,
    LifecyclePeriod,
    Organization,
    OrganizationType,
    OwnershipRelationship,
    Person,
    PersonLifecycleStage,
    SearchFund,
    SearchPhase,
    SearchType,
)
from app.schemas.search_funds import (
    AddPortfolioCompanyRequest,
    ConcludeSearchRequest,
    ConclusionDateUpdate,
    PortfolioCompanyRead,
    SearcherRead,
    SearchFundBulkDeleteRequest,
    SearchFundBulkDeleteResponse,
    SearchFundCreate,
    SearchFundRead,
    SearchFundUpdate,
)
from app.services.details import InvalidRangeError, set_search_fund_targets
from app.services.lifecycle import (
    LifecycleError,
    conclude_search,
    correct_conclusion_date,
    record_acquisition,
)
from app.services.organizations import OrganizationRuleError, delete_organizations

router = APIRouter(prefix="/search-funds", tags=["search-funds"])


def operating_companies_of(organization: Organization) -> list[Organization]:
    """The fund's children, oldest-named first. Requires `organization.children` to be loaded."""
    return sorted(
        (
            child
            for child in organization.children
            if child.organization_type == OrganizationType.OPERATING_COMPANY
        ),
        key=lambda company: company.name,
    )


async def search_fund_read(session: AsyncSession, organization_id: UUID) -> SearchFundRead:
    search_fund = await get_search_fund_or_404(organization_id, session)
    searchers = await load_searchers(session, [organization_id])
    investors = await load_investors(session, [organization_id])
    ownership = await load_current_ownership(session, [organization_id])
    return serialize_search_fund(
        search_fund,
        searchers.get(organization_id, []),
        investors.get(organization_id, EMPTY_INVESTOR_SUMMARY),
        ownership,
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
            fund_searchers.append(
                SearcherRead(person_id=person_id, name=f"{first_name} {last_name}")
            )
    return searchers


@dataclass
class InvestorSummary:
    """Real investor data for one fund, derived from `Investment` rows — never a second,
    independently-maintained source of truth alongside them."""

    names: list[str] = field(default_factory=list)
    count: int = 0
    # None (not 0) when no investment has a known amount, so the UI doesn't imply a total of $0.
    known_amount: Decimal | None = None
    # An investment from the workspace's own firm (`Organization.is_home_firm`).
    backed_by_home_firm: bool = False
    # The firm's own commitment status is exactly the status of its own Investment row in this
    # fund (see be21cac8a1ee) — there's no separate "our decision" field to maintain.
    commitment_status: CommitmentStatus | None = None


EMPTY_INVESTOR_SUMMARY = InvestorSummary()


async def load_investors(
    session: AsyncSession, organization_ids: list[UUID]
) -> dict[UUID, InvestorSummary]:
    """One summary per fund, built from every Investment row naming it as the recipient."""
    if not organization_ids:
        return {}
    rows = await session.execute(
        select(
            Investment.recipient_organization_id,
            Investment.investor_organization_id,
            Organization.name,
            Organization.is_home_firm,
            Investment.amount,
            Investment.status,
        )
        .join(Organization, Organization.id == Investment.investor_organization_id)
        .where(Investment.recipient_organization_id.in_(organization_ids))
        # Newest first within an investor, so the firm's own status is its latest investment's.
        .order_by(
            Organization.name,
            Investment.invested_at.desc().nullslast(),
            Investment.created_at.desc(),
        )
    )
    summaries: dict[UUID, InvestorSummary] = {}
    seen: dict[UUID, set[UUID]] = {}
    for fund_id, investor_id, name, is_home_firm, amount, investment_status in rows.all():
        summary = summaries.setdefault(fund_id, InvestorSummary())
        fund_seen = seen.setdefault(fund_id, set())
        if investor_id not in fund_seen:
            fund_seen.add(investor_id)
            summary.names.append(name)
            summary.count += 1
            if is_home_firm:
                summary.backed_by_home_firm = True
                summary.commitment_status = investment_status
        if amount is not None:
            summary.known_amount = (summary.known_amount or Decimal(0)) + amount
    return summaries


async def load_current_ownership(
    session: AsyncSession, fund_organization_ids: list[UUID]
) -> dict[UUID, OwnershipRelationship]:
    """The open (no `effective_to`) OwnershipRelationship row for each company any of these funds
    owns, most recent `effective_from` first. Keyed by the owned company's organization id."""
    if not fund_organization_ids:
        return {}
    rows = await session.scalars(
        select(OwnershipRelationship)
        .where(
            OwnershipRelationship.owner_organization_id.in_(fund_organization_ids),
            OwnershipRelationship.effective_to.is_(None),
        )
        .order_by(OwnershipRelationship.effective_from.desc().nullslast())
    )
    current: dict[UUID, OwnershipRelationship] = {}
    for record in rows.all():
        current.setdefault(record.owned_organization_id, record)
    return current


def serialize_search_fund(
    search_fund: SearchFund,
    searchers: list[SearcherRead],
    investors: InvestorSummary,
    ownership: dict[UUID, OwnershipRelationship],
) -> SearchFundRead:
    organization = search_fund.organization
    portfolio_companies = [
        PortfolioCompanyRead(
            organization_id=company.id,
            name=company.name,
            industry=company.industry,
            acquired_on=company.acquired_on,
            ownership_percentage=ownership[company.id].ownership_percentage
            if company.id in ownership
            else None,
            ownership_effective_from=ownership[company.id].effective_from
            if company.id in ownership
            else None,
        )
        for company in operating_companies_of(organization)
    ]
    return SearchFundRead(
        organization_id=search_fund.organization_id,
        name=organization.name,
        website=organization.website,
        headquarters=organization.headquarters,
        headquarters_city=organization.headquarters_city,
        headquarters_state_region=organization.headquarters_state_region,
        headquarters_country=organization.headquarters_country,
        headquarters_display=organization.headquarters_display,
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
        commitment_status=investors.commitment_status,
        portfolio_companies=portfolio_companies,
        searchers=searchers,
        investors=investors.names,
        investor_count=investors.count,
        known_investment_amount=investors.known_amount,
        backed_by_home_firm=investors.backed_by_home_firm,
        created_at=search_fund.created_at,
        updated_at=search_fund.updated_at,
    )


STILL_SEARCHING_PHASES = (SearchPhase.PRE_SEARCH, SearchPhase.SEARCHING, SearchPhase.UNDER_LOI)


@router.post("", response_model=SearchFundRead, status_code=status.HTTP_201_CREATED)
async def create_search_fund(
    payload: SearchFundCreate, session: AsyncSession = Depends(get_db_session)
) -> SearchFundRead:
    if payload.phase not in STILL_SEARCHING_PHASES:
        raise HTTPException(
            status_code=422,
            detail="A new search fund starts out searching; it becomes Acquired or Concluded "
            "through Record Acquisition or Conclude Search.",
        )
    organization = Organization(
        name=payload.name,
        organization_type=OrganizationType.SEARCH_FUND,
        website=str(payload.website) if payload.website else None,
        headquarters=payload.headquarters,
        headquarters_city=payload.headquarters_city,
        headquarters_state_region=payload.headquarters_state_region,
        headquarters_country=payload.headquarters_country,
    )
    session.add(organization)
    await session.flush()

    search_fund = SearchFund(
        organization_id=organization.id,
        search_type=payload.search_type,
        phase=payload.phase,
        search_start_date=payload.search_start_date,
        gap_search_fund=payload.gap_search_fund,
    )
    # Set targets before adding the fund to the session; see create_person for why.
    try:
        await set_search_fund_targets(
            session,
            search_fund,
            industries=payload.target_industries,
            geographies=payload.target_geographies,
            revenue_min=payload.target_revenue_min,
            revenue_max=payload.target_revenue_max,
            ebitda_min=payload.target_ebitda_min,
            ebitda_max=payload.target_ebitda_max,
        )
    except InvalidRangeError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    session.add(search_fund)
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
    ownership = await load_current_ownership(session, organization_ids)
    return [
        serialize_search_fund(
            fund,
            searchers.get(fund.organization_id, []),
            investors.get(fund.organization_id, EMPTY_INVESTOR_SUMMARY),
            ownership,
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

    organization_fields = {
        "name",
        "website",
        "headquarters",
        "headquarters_city",
        "headquarters_state_region",
        "headquarters_country",
        "status",
    }
    organization_changes = {key: changes.pop(key) for key in organization_fields if key in changes}

    # `mode="json"` stringifies date fields, which breaks a bare setattr onto a Date column
    # (asyncpg requires a real `date`, not "2025-05-07"). Read the original typed value instead.
    if "search_start_date" in changes:
        changes["search_start_date"] = payload.search_start_date

    # Target fields live in child tables; read them from the payload so numbers stay Decimals.
    provided = payload.model_fields_set
    target_fields = {
        "industries": "target_industries",
        "geographies": "target_geographies",
        "revenue_min": "target_revenue_min",
        "revenue_max": "target_revenue_max",
        "ebitda_min": "target_ebitda_min",
        "ebitda_max": "target_ebitda_max",
    }
    targets = {
        argument: getattr(payload, field)
        for argument, field in target_fields.items()
        if field in provided
    }
    for column in target_fields.values():
        changes.pop(column, None)

    # These columns are NOT NULL, so an explicit null means "no change".
    for required_field in ("phase", "gap_search_fund"):
        if changes.get(required_field, "") is None:
            changes.pop(required_field)

    # Acquired is a consequence of recording an acquisition (see lifecycle.record_acquisition),
    # not a status a generic edit should be able to declare on its own — and a generic edit can
    # never attach the operating company that would justify it, so the fund must already have one.
    if changes.get("phase") == SearchPhase.ACQUIRED.value:
        if not operating_companies_of(search_fund.organization):
            raise HTTPException(
                status_code=422,
                detail="A search fund becomes Acquired by recording an acquisition, not by editing its status directly.",
            )
    # Likewise Concluded is a consequence of the dedicated Conclude Search action (POST
    # .../conclude), which also has to move any current searchers back to the prospect pool.
    if changes.get("phase") == SearchPhase.CLOSED.value:
        raise HTTPException(
            status_code=422,
            detail="A search fund becomes Concluded through Conclude Search, not by editing its status directly.",
        )

    # Once a search has ended, in either way, it stays ended: reopening it by hand would leave the
    # searchers, the operating company and the end date describing a different outcome.
    new_phase = changes.get("phase")
    if (
        new_phase is not None
        and new_phase != search_fund.phase.value
        and search_fund.phase not in STILL_SEARCHING_PHASES
    ):
        raise HTTPException(
            status_code=422,
            detail="This search has already ended, so its status can no longer be edited.",
        )

    for column, value in organization_changes.items():
        setattr(search_fund.organization, column, value)
    for column, value in changes.items():
        setattr(search_fund, column, value)
    if targets:
        try:
            await set_search_fund_targets(session, search_fund, **targets)
        except InvalidRangeError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    await session.commit()
    session.expire_all()
    return await search_fund_read(session, organization_id)


@router.post(
    "/{organization_id}/portfolio-companies",
    response_model=SearchFundRead,
    status_code=status.HTTP_201_CREATED,
)
async def add_portfolio_company(
    organization_id: UUID,
    payload: AddPortfolioCompanyRequest,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> SearchFundRead:
    await get_search_fund_or_404(organization_id, session)  # 404s if the fund does not exist
    operating_company = await session.get(Organization, payload.operating_company_id)
    if operating_company is None:
        raise HTTPException(status_code=422, detail="operating_company_id not found.")
    if operating_company.organization_type != OrganizationType.OPERATING_COMPANY:
        raise HTTPException(
            status_code=422, detail=f"{operating_company.name} is not an operating company."
        )

    # No date given means the close date is unknown: it stays empty rather than becoming today.
    try:
        await record_acquisition(
            session,
            organization_id,
            operating_company,
            payload.effective_on,
            actor_id=actor_id,
        )
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error

    await session.commit()
    session.expire_all()
    return await search_fund_read(session, organization_id)


@router.post("/{organization_id}/conclude", response_model=SearchFundRead)
async def conclude_search_fund(
    organization_id: UUID,
    payload: ConcludeSearchRequest,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> SearchFundRead:
    search_fund = await get_search_fund_or_404(organization_id, session)
    if operating_companies_of(search_fund.organization):
        raise HTTPException(
            status_code=422,
            detail="This fund has already acquired a company; Conclude Search doesn't apply here.",
        )
    if search_fund.phase not in STILL_SEARCHING_PHASES:
        raise HTTPException(status_code=422, detail="This search has already concluded.")

    # No date given means the end date is unknown: it stays empty rather than becoming today.
    effective_on = payload.effective_on
    if effective_on is not None:
        if effective_on > datetime.now(UTC).date():
            raise HTTPException(status_code=422, detail="The conclusion date is in the future.")
        if search_fund.search_start_date and effective_on < search_fund.search_start_date:
            raise HTTPException(
                status_code=422,
                detail=f"The conclusion date {effective_on} is before the search began "
                f"({search_fund.search_start_date}).",
            )
    note_parts = [
        part
        for part in (f"Reason: {payload.reason}" if payload.reason else None, payload.notes)
        if part
    ]
    note = " — ".join(note_parts) or None
    try:
        await conclude_search(session, organization_id, effective_on, note=note, actor_id=actor_id)
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error

    await session.commit()
    session.expire_all()
    return await search_fund_read(session, organization_id)


@router.patch("/{organization_id}/conclusion", response_model=SearchFundRead)
async def update_conclusion_date(
    organization_id: UUID,
    payload: ConclusionDateUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> SearchFundRead:
    """Fills in or corrects the date a concluded search ended."""
    await get_search_fund_or_404(organization_id, session)
    try:
        await correct_conclusion_date(session, organization_id, payload.effective_on)
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    await session.commit()
    session.expire_all()
    return await search_fund_read(session, organization_id)


async def delete_search_funds(session: AsyncSession, organization_ids: list[UUID]) -> int:
    """Deletes the given search funds and their organization rows. Does not commit.

    Refused with a 409 (and nothing deleted) while people or other records still point at a fund.
    The fund's operating company survives; it just stops pointing at the fund. Ids that are not
    search funds are ignored.
    """
    fund_organization_ids = list(
        (
            await session.scalars(
                select(SearchFund.organization_id).where(
                    SearchFund.organization_id.in_(organization_ids)
                )
            )
        ).all()
    )
    try:
        return await delete_organizations(session, fund_organization_ids)
    except OrganizationRuleError as error:
        raise organization_http_error(error) from error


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
