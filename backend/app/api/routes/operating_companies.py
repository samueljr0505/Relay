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
    RoleType,
    SearchFund,
)
from app.schemas.operating_companies import (
    CompanyOpportunityRead,
    OperatingCompanyBulkDeleteRequest,
    OperatingCompanyBulkDeleteResponse,
    OperatingCompanyListItem,
    OperatorPeriodRead,
    OperatorRead,
)
from app.services.organizations import OrganizationRuleError, delete_organizations

router = APIRouter(tags=["operating-companies"])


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
        )
        .join(Organization, Organization.id == Investment.investor_organization_id)
        .where(Investment.recipient_organization_id.in_(company_ids))
    )
    investors_by_company: dict[UUID, set[UUID]] = defaultdict(set)
    endurance_backed_companies: set[UUID] = set()
    for recipient_id, investor_id, investor_name in investor_rows.all():
        investors_by_company[recipient_id].add(investor_id)
        if investor_name.strip().lower().startswith("endurance"):
            endurance_backed_companies.add(recipient_id)

    # Only seats that haven't ended: a former board member is history, not part of the board.
    role_rows = await session.execute(
        select(OrganizationRole.organization_id, OrganizationRole.person_id).where(
            OrganizationRole.organization_id.in_(company_ids),
            OrganizationRole.role_type == RoleType.BOARD_MEMBER,
            or_(
                OrganizationRole.ends_at.is_(None),
                OrganizationRole.ends_at >= datetime.now(UTC).date(),
            ),
        )
    )
    board_members_by_company: dict[UUID, set[UUID]] = defaultdict(set)
    for organization_id, person_id in role_rows.all():
        board_members_by_company[organization_id].add(person_id)

    return [
        OperatingCompanyListItem(
            organization_id=company.id,
            name=company.name,
            industry=company.industry,
            website=company.website,
            headquarters_display=company.headquarters_display,
            status=company.status,
            parent_organization_id=company.parent_organization_id,
            parent_organization_name=parent_names.get(company.parent_organization_id)
            if company.parent_organization_id
            else None,
            acquired_on=company.acquired_on,
            operators=operators_by_company.get(company.id, []),
            investor_count=len(investors_by_company.get(company.id, set())),
            endurance_backed=company.id in endurance_backed_companies,
            board_member_count=len(board_members_by_company.get(company.id, set())),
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
            person_id=person_id,
            name=f"{first_name} {last_name}",
            started_on=started_on,
            ended_on=ended_on,
            is_current=is_current,
        )
        for person_id, first_name, last_name, started_on, ended_on, is_current in rows.all()
    ]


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
