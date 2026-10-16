"""Operating Companies: the list view for every acquired/target company, with real aggregated data
(parent search fund, current operators, investors, board members) — no separately-maintained
counters, same principle as the Search Funds list.
"""

from collections import defaultdict
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.api.errors import organization_http_error
from app.api.deps import acting_team_member_id, get_db_session
from app.models import (
    Investment,
    LifecyclePeriod,
    Opportunity,
    Organization,
    OrganizationRole,
    OrganizationType,
    Person,
    PersonLifecycleStage,
    RoleType,
    SearchFund,
)
from app.schemas.operating_companies import (
    AcquisitionDateUpdate,
    ExitDateUpdate,
    CompanyOpportunityRead,
    OperatingCompanyExitRequest,
    OperatingCompanyReactivateRequest,
    OperatingCompanyCreate,
    OperatingCompanyBulkDeleteRequest,
    OperatingCompanyBulkExitRequest,
    OperatingCompanyBulkReactivateRequest,
    OperatingCompanyBulkResult,
    OperatingCompanyBulkSectorRequest,
    OperatingCompanyBulkDeleteResponse,
    OperatingCompanyListItem,
    OperatorAddRequest,
    OperatorDatesUpdate,
    OperatorPeriodRead,
    OperatorRead,
    TimelineEventRead,
)
from app.schemas.organizations import OrganizationRead
from app.services.details import set_organization_industry
from app.services.lifecycle import LifecycleError, record_acquisition
from app.services.company_timeline import build_company_timeline
from app.services.operating_company_events import (
    add_operator,
    bulk_exit_operating_companies,
    bulk_reactivate_operating_companies,
    correct_acquisition_date,
    correct_exit_date,
    correct_operator_dates,
    exit_operating_company,
    reactivate_operating_company,
    undo_acquisition,
)
from app.services.organizations import OrganizationRuleError, delete_organizations
from app.services.sectors import SECTORS, InvalidSectorError, normalize_sector

router = APIRouter(tags=["operating-companies"])


@router.get("/operating-companies/sectors", response_model=list[str])
async def list_sectors() -> list[str]:
    """The controlled Sector list the Add/Edit Company forms offer."""
    return list(SECTORS)


@router.post(
    "/operating-companies", response_model=OrganizationRead, status_code=status.HTTP_201_CREATED
)
async def create_operating_company(
    payload: OperatingCompanyCreate,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    """Creates a company and, when a search fund is named, records the acquisition in the same
    transaction through the one acquisition workflow (link, fund phase, searchers promoted, history
    and activity kept). If any step fails nothing at all is saved."""
    try:
        sector = normalize_sector(payload.sector)
    except InvalidSectorError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    if payload.acquired_on is not None and payload.search_fund_id is None:
        raise HTTPException(
            status_code=422, detail="An acquisition date needs a search fund that acquired it."
        )
    if payload.acquired_on is not None and payload.acquired_on > datetime.now(UTC).date():
        raise HTTPException(status_code=422, detail="The acquisition date is in the future.")

    company = Organization(
        name=payload.name.strip(),
        organization_type=OrganizationType.OPERATING_COMPANY,
        website=str(payload.website) if payload.website else None,
        industry_detail=(payload.industry_detail or "").strip() or None,
        headquarters_city=payload.headquarters_city,
        headquarters_state_region=payload.headquarters_state_region,
        headquarters_country=payload.headquarters_country,
        status=payload.status,
    )
    session.add(company)
    await set_organization_industry(session, company, sector)
    await session.flush()
    if payload.search_fund_id is not None:
        try:
            await record_acquisition(
                session,
                payload.search_fund_id,
                company,
                payload.acquired_on,
                actor_id=actor_id,
            )
        except LifecycleError as error:
            await session.rollback()
            raise HTTPException(status_code=error.status_code, detail=error.message) from error
    await session.commit()
    await session.refresh(company)
    return company


@router.get("/operating-companies", response_model=list[OperatingCompanyListItem])
async def list_operating_companies(
    session: AsyncSession = Depends(get_db_session),
) -> list[OperatingCompanyListItem]:
    companies = list(
        (
            await session.scalars(
                select(Organization)
                .where(Organization.organization_type == OrganizationType.OPERATING_COMPANY)
                .order_by(Organization.name)
            )
        ).all()
    )
    if not companies:
        return []
    company_ids = [company.id for company in companies]

    parent_ids = {
        company.parent_organization_id for company in companies if company.parent_organization_id
    }
    parent_names: dict[UUID, str] = {}
    if parent_ids:
        rows = await session.execute(
            select(Organization.id, Organization.name).where(Organization.id.in_(parent_ids))
        )
        parent_names = dict(rows.all())

    operator_rows = await session.execute(
        select(LifecyclePeriod.organization_id, Person.id, Person.first_name, Person.last_name)
        .join(Person, Person.id == LifecyclePeriod.person_id)
        .where(
            LifecyclePeriod.stage == PersonLifecycleStage.OPERATOR,
            LifecyclePeriod.is_current.is_(True),
            LifecyclePeriod.organization_id.in_(company_ids),
        )
        .order_by(Person.last_name, Person.first_name)
    )
    operators_by_company: dict[UUID, list[OperatorRead]] = defaultdict(list)
    for organization_id, person_id, first_name, last_name in operator_rows.all():
        operators_by_company[organization_id].append(
            OperatorRead(person_id=person_id, name=f"{first_name} {last_name}")
        )

    investor_rows = await session.execute(
        select(
            Investment.recipient_organization_id,
            Investment.investor_organization_id,
            Organization.name,
            Organization.is_home_firm,
        )
        .join(Organization, Organization.id == Investment.investor_organization_id)
        .where(Investment.recipient_organization_id.in_(company_ids))
    )
    investors_by_company: dict[UUID, dict[UUID, str]] = defaultdict(dict)
    home_firm_backed_companies: set[UUID] = set()
    for recipient_id, investor_id, investor_name, is_home_firm in investor_rows.all():
        investors_by_company[recipient_id][investor_id] = investor_name
        if is_home_firm:
            home_firm_backed_companies.add(recipient_id)

    # Only seats that haven't ended: a former board member is history, not part of the board.
    role_rows = await session.execute(
        select(
            OrganizationRole.organization_id,
            OrganizationRole.person_id,
            Person.first_name,
            Person.last_name,
        )
        .join(Person, Person.id == OrganizationRole.person_id)
        .where(
            OrganizationRole.organization_id.in_(company_ids),
            OrganizationRole.role_type == RoleType.BOARD_MEMBER,
            or_(
                OrganizationRole.ends_at.is_(None),
                OrganizationRole.ends_at > datetime.now(UTC).date(),
            ),
        )
    )
    board_members_by_company: dict[UUID, dict[UUID, str]] = defaultdict(dict)
    for organization_id, person_id, first_name, last_name in role_rows.all():
        board_members_by_company[organization_id][person_id] = f"{first_name} {last_name}"

    return [
        OperatingCompanyListItem(
            organization_id=company.id,
            name=company.name,
            industry=company.industry,
            industry_detail=company.industry_detail,
            website=company.website,
            headquarters_display=company.headquarters_display,
            status=company.status,
            parent_organization_id=company.parent_organization_id,
            parent_organization_name=parent_names.get(company.parent_organization_id)
            if company.parent_organization_id
            else None,
            acquired_on=company.acquired_on,
            exited_on=company.exited_on,
            operators=operators_by_company.get(company.id, []),
            # A distinct count of investor organizations, whether or not an amount is known.
            investor_count=len(investors_by_company.get(company.id, {})),
            investors=sorted(investors_by_company.get(company.id, {}).values()),
            backed_by_home_firm=company.id in home_firm_backed_companies,
            board_member_count=len(board_members_by_company.get(company.id, {})),
            board_members=sorted(board_members_by_company.get(company.id, {}).values()),
            created_at=company.created_at,
            updated_at=company.updated_at,
        )
        for company in companies
    ]


async def require_operating_company(organization_id: UUID, session: AsyncSession) -> Organization:
    company = await session.get(Organization, organization_id)
    if company is None or company.organization_type != OrganizationType.OPERATING_COMPANY:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Operating company not found"
        )
    return company


async def commit_event(
    session: AsyncSession, company: Organization, event, *args, **kwargs
) -> Organization:
    """Runs one of the company events in this request's transaction: all of it is saved, or — if a
    rule is broken — none of it."""
    try:
        await event(session, company, *args, **kwargs)
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    await session.commit()
    await session.refresh(company)
    return company


@router.patch("/operating-companies/{organization_id}/acquisition", response_model=OrganizationRead)
async def update_acquisition_date(
    organization_id: UUID,
    payload: AcquisitionDateUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    """Fills in or corrects the date an acquired company was bought."""
    company = await require_operating_company(organization_id, session)
    return await commit_event(session, company, correct_acquisition_date, payload.acquired_on)


@router.delete(
    "/operating-companies/{organization_id}/acquisition", response_model=OrganizationRead
)
async def undo_company_acquisition(
    organization_id: UUID,
    remove_ownership: bool = False,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    """Undoes a mistaken acquisition: searchers it promoted return to searching, the company is
    unlinked, and the fund goes back to Searching if it was its only company. The fund's recorded
    ownership stake is kept unless `remove_ownership` is true."""
    company = await require_operating_company(organization_id, session)
    return await commit_event(
        session, company, undo_acquisition, actor_id, remove_ownership=remove_ownership
    )


@router.post("/operating-companies/{organization_id}/exit", response_model=OrganizationRead)
async def exit_company(
    organization_id: UUID,
    payload: OperatingCompanyExitRequest,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    """Marks the company Exited with an exit date, optionally ending its operators and board seats
    together — all or nothing."""
    company = await require_operating_company(organization_id, session)
    return await commit_event(
        session,
        company,
        exit_operating_company,
        payload.exited_on,
        end_operators=payload.end_operators,
        end_board_seats=payload.end_board_seats,
        actor_id=actor_id,
    )


@router.patch("/operating-companies/{organization_id}/exit", response_model=OrganizationRead)
async def update_exit_date(
    organization_id: UUID,
    payload: ExitDateUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    """Fills in or corrects the date an exited company exited."""
    company = await require_operating_company(organization_id, session)
    return await commit_event(session, company, correct_exit_date, payload.exited_on)


@router.post("/operating-companies/{organization_id}/reactivate", response_model=OrganizationRead)
async def reactivate_company(
    organization_id: UUID,
    payload: OperatingCompanyReactivateRequest | None = None,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> Organization:
    company = await require_operating_company(organization_id, session)
    options = payload or OperatingCompanyReactivateRequest()
    return await commit_event(
        session,
        company,
        reactivate_operating_company,
        restore_roles=options.restore_roles,
        actor_id=actor_id,
    )


@router.get(
    "/operating-companies/{organization_id}/operators", response_model=list[OperatorPeriodRead]
)
async def list_operator_history(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[OperatorPeriodRead]:
    """Everyone who has operated this company, current first — one row per stretch as an operator,
    so someone who left and came back appears twice. Dates are null when never recorded."""
    await require_operating_company(organization_id, session)
    rows = await session.execute(
        select(
            LifecyclePeriod.id,
            Person.id,
            Person.first_name,
            Person.last_name,
            LifecyclePeriod.started_on,
            LifecyclePeriod.ended_on,
            LifecyclePeriod.is_current,
        )
        .join(Person, Person.id == LifecyclePeriod.person_id)
        .where(
            LifecyclePeriod.stage == PersonLifecycleStage.OPERATOR,
            LifecyclePeriod.organization_id == organization_id,
        )
        .order_by(
            LifecyclePeriod.is_current.desc(),
            LifecyclePeriod.started_on.desc().nullslast(),
            Person.last_name,
            Person.first_name,
        )
    )
    return [
        OperatorPeriodRead(
            period_id=period_id,
            person_id=person_id,
            name=f"{first_name} {last_name}",
            started_on=started_on,
            ended_on=ended_on,
            is_current=is_current,
        )
        for period_id, person_id, first_name, last_name, started_on, ended_on, is_current in rows.all()
    ]


@router.post(
    "/operating-companies/{organization_id}/operators",
    response_model=list[OperatorPeriodRead],
    status_code=status.HTTP_201_CREATED,
)
async def add_company_operator(
    organization_id: UUID,
    payload: OperatorAddRequest,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> list[OperatorPeriodRead]:
    """Adds an existing person as an operator. Only that relationship is recorded; a searcher is
    refused unless the request explicitly confirms the acquisition it implies."""
    company = await require_operating_company(organization_id, session)
    await commit_event(
        session,
        company,
        add_operator,
        payload.person_id,
        payload.started_on,
        record_acquisition=payload.record_acquisition,
        actor_id=actor_id,
    )
    return await list_operator_history(organization_id, session)


@router.patch(
    "/operating-companies/{organization_id}/operator-periods/{period_id}",
    response_model=list[OperatorPeriodRead],
)
async def update_operator_dates(
    organization_id: UUID,
    period_id: UUID,
    payload: OperatorDatesUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> list[OperatorPeriodRead]:
    """Corrects when someone started and/or stopped operating this company; returns the refreshed
    operator history. The person's neighbouring lifecycle periods move with it."""
    company = await require_operating_company(organization_id, session)
    await commit_event(
        session,
        company,
        correct_operator_dates,
        period_id,
        fields=set(payload.model_fields_set),
        started_on=payload.started_on,
        ended_on=payload.ended_on,
    )
    return await list_operator_history(organization_id, session)


@router.get(
    "/operating-companies/{organization_id}/timeline", response_model=list[TimelineEventRead]
)
async def company_timeline(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[TimelineEventRead]:
    """Everything that happened to this company, newest first, with undated events last."""
    company = await require_operating_company(organization_id, session)
    return await build_company_timeline(session, company)


@router.get(
    "/operating-companies/{organization_id}/opportunities",
    response_model=list[CompanyOpportunityRead],
)
async def list_company_opportunities(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[CompanyOpportunityRead]:
    """Which search funds are tracking this company as an acquisition target, newest first."""
    await require_operating_company(organization_id, session)
    result = await session.scalars(
        select(Opportunity)
        .where(Opportunity.target_company_id == organization_id)
        .options(
            joinedload(Opportunity.search_fund).joinedload(SearchFund.organization),
            joinedload(Opportunity.owner),
        )
        .order_by(Opportunity.created_at.desc())
    )
    return [
        CompanyOpportunityRead(
            id=opportunity.id,
            search_fund_organization_id=opportunity.search_fund.organization_id,
            search_fund_name=opportunity.search_fund.organization.name,
            stage=opportunity.stage,
            source=opportunity.source,
            proprietary=opportunity.proprietary,
            owner_person_id=opportunity.owner_person_id,
            owner_person_name=(
                f"{opportunity.owner.first_name} {opportunity.owner.last_name}"
                if opportunity.owner
                else None
            ),
            purchase_price=opportunity.purchase_price,
            target_close_date=opportunity.target_close_date,
            created_at=opportunity.created_at,
        )
        for opportunity in result.all()
    ]


async def load_operating_companies(
    organization_ids: list[UUID], session: AsyncSession
) -> list[Organization]:
    """The distinct operating companies for `organization_ids`, in the order given; a missing or
    non-company id fails the whole request."""
    unique_ids = list(dict.fromkeys(organization_ids))
    found = {
        company.id: company
        for company in (
            await session.scalars(
                select(Organization).where(
                    Organization.id.in_(unique_ids),
                    Organization.organization_type == OrganizationType.OPERATING_COMPANY,
                )
            )
        ).all()
    }
    if len(found) != len(unique_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="An operating company was not found."
        )
    return [found[organization_id] for organization_id in unique_ids]


@router.post("/operating-companies/bulk-exit", response_model=OperatingCompanyBulkResult)
async def bulk_exit_companies(
    payload: OperatingCompanyBulkExitRequest,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> OperatingCompanyBulkResult:
    """Marks every selected company Exited with the same date — all of them, or none."""
    companies = await load_operating_companies(payload.organization_ids, session)
    try:
        await bulk_exit_operating_companies(
            session,
            companies,
            payload.exited_on,
            end_operators=payload.end_operators,
            end_board_seats=payload.end_board_seats,
            actor_id=actor_id,
        )
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    await session.commit()
    return OperatingCompanyBulkResult(updated_count=len(companies))


@router.post("/operating-companies/bulk-reactivate", response_model=OperatingCompanyBulkResult)
async def bulk_reactivate_companies(
    payload: OperatingCompanyBulkReactivateRequest,
    actor_id: UUID = Depends(acting_team_member_id),
    session: AsyncSession = Depends(get_db_session),
) -> OperatingCompanyBulkResult:
    """Puts every selected exited company back to Active — all of them, or none."""
    companies = await load_operating_companies(payload.organization_ids, session)
    try:
        await bulk_reactivate_operating_companies(
            session, companies, restore_roles=payload.restore_roles, actor_id=actor_id
        )
    except LifecycleError as error:
        await session.rollback()
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    await session.commit()
    return OperatingCompanyBulkResult(updated_count=len(companies))


@router.patch("/operating-companies/bulk", response_model=OperatingCompanyBulkResult)
async def bulk_set_sector(
    payload: OperatingCompanyBulkSectorRequest, session: AsyncSession = Depends(get_db_session)
) -> OperatingCompanyBulkResult:
    """Sets (or, with null, clears) the sector on every selected company — all or none."""
    try:
        sector = normalize_sector(payload.sector)
    except InvalidSectorError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    companies = await load_operating_companies(payload.organization_ids, session)
    for company in companies:
        await set_organization_industry(session, company, sector)
    await session.commit()
    return OperatingCompanyBulkResult(updated_count=len(companies))


@router.delete("/operating-companies/bulk", response_model=OperatingCompanyBulkDeleteResponse)
async def bulk_delete_operating_companies(
    payload: OperatingCompanyBulkDeleteRequest, session: AsyncSession = Depends(get_db_session)
) -> OperatingCompanyBulkDeleteResponse:
    """All-or-nothing, like the Search Funds bulk delete: if any of them is still referenced by
    people, investments, roles or ownership, nothing is deleted. Ids that are not operating
    companies are ignored."""
    company_ids = list(
        (
            await session.scalars(
                select(Organization.id).where(
                    Organization.id.in_(payload.organization_ids),
                    Organization.organization_type == OrganizationType.OPERATING_COMPANY,
                )
            )
        ).all()
    )
    try:
        deleted_count = await delete_organizations(session, company_ids)
    except OrganizationRuleError as error:
        raise organization_http_error(error) from error
    await session.commit()
    return OperatingCompanyBulkDeleteResponse(deleted_count=deleted_count)
