"""Opportunities: a search fund's target-company deal pipeline — one row per company a fund is
pursuing (Sourced -> Contacted -> ... -> Closed/Passed). This is independent of an actual
acquisition (see `link_operating_company`/portfolio companies): closing an opportunity here is a
fact about this one deal, not the fund's lifecycle phase, which still only changes through the
dedicated Record Acquisition / Conclude Search actions.

Like the rest of the search-fund API, routes take the fund's `organization_id` (its public id) in
the URL; `SearchFund.id` is an internal key opportunities are actually foreign-keyed to, and never
appears outside this module.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.db.session import get_db_session
from app.models import Opportunity, Organization, OrganizationType, Person, SearchFund
from app.schemas.opportunities import OpportunityCreate, OpportunityRead, OpportunityUpdate

router = APIRouter(tags=["opportunities"])


def serialize_opportunity(opportunity: Opportunity) -> OpportunityRead:
    return OpportunityRead(
        id=opportunity.id,
        search_fund_organization_id=opportunity.search_fund.organization_id,
        target_company_id=opportunity.target_company_id,
        target_company_name=opportunity.target_company.name,
        owner_person_id=opportunity.owner_person_id,
        owner_person_name=(
            f"{opportunity.owner.first_name} {opportunity.owner.last_name}"
            if opportunity.owner
            else None
        ),
        stage=opportunity.stage,
        source=opportunity.source,
        proprietary=opportunity.proprietary,
        purchase_price=opportunity.purchase_price,
        ebitda=opportunity.ebitda,
        sde=opportunity.sde,
        purchase_multiple=opportunity.purchase_multiple,
        target_close_date=opportunity.target_close_date,
        notes=opportunity.notes,
        created_at=opportunity.created_at,
        updated_at=opportunity.updated_at,
    )


async def require_search_fund(organization_id: UUID, session: AsyncSession) -> SearchFund:
    search_fund = await session.scalar(
        select(SearchFund).where(SearchFund.organization_id == organization_id)
    )
    if search_fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search fund not found")
    return search_fund


async def require_target_company(organization_id: UUID, session: AsyncSession) -> None:
    organization = await session.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(status_code=422, detail="target_company_id not found.")
    if organization.organization_type != OrganizationType.OPERATING_COMPANY:
        raise HTTPException(
            status_code=422, detail=f"{organization.name} is not an operating company."
        )


async def require_owner(person_id: UUID, session: AsyncSession) -> None:
    if await session.get(Person, person_id) is None:
        raise HTTPException(status_code=422, detail="owner_person_id not found.")


def _opportunity_query():
    return select(Opportunity).options(
        joinedload(Opportunity.target_company),
        joinedload(Opportunity.owner),
        joinedload(Opportunity.search_fund),
    )


async def load_opportunity(opportunity_id: UUID, session: AsyncSession) -> Opportunity | None:
    return await session.scalar(
        _opportunity_query()
        .where(Opportunity.id == opportunity_id)
        .execution_options(populate_existing=True)
    )


@router.get("/search-funds/{organization_id}/opportunities", response_model=list[OpportunityRead])
async def list_opportunities(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[OpportunityRead]:
    search_fund = await require_search_fund(organization_id, session)
    result = await session.scalars(
        _opportunity_query()
        .where(Opportunity.search_fund_id == search_fund.id)
        .order_by(Opportunity.created_at.desc())
    )
    return [serialize_opportunity(opportunity) for opportunity in result.all()]


@router.post(
    "/search-funds/{organization_id}/opportunities",
    response_model=OpportunityRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_opportunity(
    organization_id: UUID,
    payload: OpportunityCreate,
    session: AsyncSession = Depends(get_db_session),
) -> OpportunityRead:
    search_fund = await require_search_fund(organization_id, session)
    await require_target_company(payload.target_company_id, session)
    if payload.owner_person_id is not None:
        await require_owner(payload.owner_person_id, session)
    opportunity = Opportunity(
        search_fund_id=search_fund.id,
        target_company_id=payload.target_company_id,
        owner_person_id=payload.owner_person_id,
        stage=payload.stage,
        source=payload.source,
        proprietary=payload.proprietary,
        purchase_price=payload.purchase_price,
        ebitda=payload.ebitda,
        sde=payload.sde,
        purchase_multiple=payload.purchase_multiple,
        target_close_date=payload.target_close_date,
        notes=payload.notes,
    )
    session.add(opportunity)
    await session.commit()
    loaded = await load_opportunity(opportunity.id, session)
    assert loaded is not None
    return serialize_opportunity(loaded)


@router.patch("/opportunities/{opportunity_id}", response_model=OpportunityRead)
async def update_opportunity(
    opportunity_id: UUID,
    payload: OpportunityUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> OpportunityRead:
    opportunity = await session.get(Opportunity, opportunity_id)
    if opportunity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Opportunity not found")
    changes = payload.model_dump(exclude_unset=True)
    if "target_company_id" in changes:
        if changes["target_company_id"] is None:
            raise HTTPException(status_code=422, detail="target_company_id cannot be cleared.")
        await require_target_company(changes["target_company_id"], session)
    if "owner_person_id" in changes and changes["owner_person_id"] is not None:
        await require_owner(changes["owner_person_id"], session)
    for field, value in changes.items():
        setattr(opportunity, field, value)
    await session.commit()
    loaded = await load_opportunity(opportunity.id, session)
    assert loaded is not None
    return serialize_opportunity(loaded)


@router.delete("/opportunities/{opportunity_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_opportunity(
    opportunity_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    opportunity = await session.get(Opportunity, opportunity_id)
    if opportunity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Opportunity not found")
    await session.delete(opportunity)
    await session.commit()
