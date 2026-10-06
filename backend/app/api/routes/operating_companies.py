"""Operating Companies: the list view for every acquired/target company, with real aggregated data
(parent search fund, current operators, investors, board members) — no separately-maintained
counters, same principle as the Search Funds list.
"""

from collections import defaultdict
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.errors import organization_http_error
from app.db.session import get_db_session
from app.models import (
    Investment,
    LifecyclePeriod,
    Organization,
    OrganizationRole,
    OrganizationType,
    Person,
    PersonLifecycleStage,
    RoleType,
)
from app.schemas.operating_companies import (
    OperatingCompanyBulkDeleteRequest,
    OperatingCompanyBulkDeleteResponse,
    OperatingCompanyListItem,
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

    role_rows = await session.execute(
        select(OrganizationRole.organization_id, OrganizationRole.person_id).where(
            OrganizationRole.organization_id.in_(company_ids),
            OrganizationRole.role_type == RoleType.BOARD_MEMBER,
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
