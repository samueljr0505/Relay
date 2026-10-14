"""Investments: a structured backing relationship between an investor organization and whatever
it invested in (a search fund, for now — see `recipient_organization_id`).

V1 records these manually. Fields are named plainly (not e.g. `source_type`/`verification_status`)
so a future AI-assisted ingestion pipeline can add real columns without a redesign, rather than
guessing at provenance semantics no one has asked for yet.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.db.session import get_db_session
from app.models import Investment, Organization, OrganizationType, TeamMember
from app.schemas.investments import InvestmentCreate, InvestmentRead, InvestmentUpdate

router = APIRouter(tags=["investments"])


def serialize_investment(investment: Investment) -> InvestmentRead:
    return InvestmentRead(
        id=investment.id,
        investor_organization_id=investment.investor_organization_id,
        investor_organization_name=investment.investor_organization.name,
        recipient_organization_id=investment.recipient_organization_id,
        investment_type=investment.investment_type,
        amount=investment.amount,
        ownership_percentage=investment.ownership_percentage,
        invested_at=investment.invested_at,
        status=investment.status,
        notes=investment.notes,
        created_by_id=investment.created_by_id,
        created_by_name=investment.created_by.name if investment.created_by else None,
        created_at=investment.created_at,
        updated_at=investment.updated_at,
    )


async def require_organization(organization_id: UUID, session: AsyncSession) -> None:
    if (
        await session.scalar(select(Organization.id).where(Organization.id == organization_id))
        is None
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")


async def require_investor_organization(organization_id: UUID, session: AsyncSession) -> None:
    organization = await session.get(Organization, organization_id)
    if organization is None:
        raise HTTPException(status_code=422, detail="investor_organization_id not found.")
    if organization.organization_type != OrganizationType.INVESTOR:
        raise HTTPException(
            status_code=422,
            detail=f"{organization.name} is not an investor organization.",
        )


async def load_investment(investment_id: UUID, session: AsyncSession) -> Investment | None:
    return await session.scalar(
        select(Investment)
        .where(Investment.id == investment_id)
        .options(joinedload(Investment.investor_organization), joinedload(Investment.created_by))
        .execution_options(populate_existing=True)
    )


@router.get("/organizations/{organization_id}/investments", response_model=list[InvestmentRead])
async def list_investments(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[InvestmentRead]:
    await require_organization(organization_id, session)
    result = await session.scalars(
        select(Investment)
        .where(Investment.recipient_organization_id == organization_id)
        .options(joinedload(Investment.investor_organization), joinedload(Investment.created_by))
        .order_by(Investment.invested_at.desc().nullslast(), Investment.created_at.desc())
    )
    return [serialize_investment(investment) for investment in result.all()]


@router.post(
    "/organizations/{organization_id}/investments",
    response_model=InvestmentRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_investment(
    organization_id: UUID,
    payload: InvestmentCreate,
    session: AsyncSession = Depends(get_db_session),
) -> InvestmentRead:
    await require_organization(organization_id, session)
    await require_investor_organization(payload.investor_organization_id, session)
    if payload.investor_organization_id == organization_id:
        raise HTTPException(status_code=422, detail="An organization cannot invest in itself.")
    if payload.created_by_id and await session.get(TeamMember, payload.created_by_id) is None:
        raise HTTPException(status_code=422, detail="created_by_id not found.")
    identical = await session.scalar(
        select(Investment.id).where(
            Investment.investor_organization_id == payload.investor_organization_id,
            Investment.recipient_organization_id == organization_id,
            Investment.investment_type.is_not_distinct_from(payload.investment_type),
            Investment.amount.is_not_distinct_from(payload.amount),
            Investment.ownership_percentage.is_not_distinct_from(payload.ownership_percentage),
            Investment.invested_at.is_not_distinct_from(payload.invested_at),
            Investment.status.is_not_distinct_from(payload.status),
        )
    )
    if identical is not None:
        raise HTTPException(
            status_code=409,
            detail="This exact investment is already recorded for this investor.",
        )
    investment = Investment(
        investor_organization_id=payload.investor_organization_id,
        recipient_organization_id=organization_id,
        investment_type=payload.investment_type,
        amount=payload.amount,
        ownership_percentage=payload.ownership_percentage,
        invested_at=payload.invested_at,
        status=payload.status,
        notes=payload.notes,
        created_by_id=payload.created_by_id,
    )
    session.add(investment)
    await session.commit()
    loaded = await load_investment(investment.id, session)
    assert loaded is not None
    return serialize_investment(loaded)


@router.patch("/investments/{investment_id}", response_model=InvestmentRead)
async def update_investment(
    investment_id: UUID, payload: InvestmentUpdate, session: AsyncSession = Depends(get_db_session)
) -> InvestmentRead:
    investment = await session.get(Investment, investment_id)
    if investment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investment not found")
    changes = payload.model_dump(exclude_unset=True)
    if "investor_organization_id" in changes:
        if changes["investor_organization_id"] is None:
            raise HTTPException(
                status_code=422, detail="investor_organization_id cannot be cleared."
            )
        await require_investor_organization(changes["investor_organization_id"], session)
        if changes["investor_organization_id"] == investment.recipient_organization_id:
            raise HTTPException(status_code=422, detail="An organization cannot invest in itself.")
    for field, value in changes.items():
        setattr(investment, field, value)
    await session.commit()
    loaded = await load_investment(investment.id, session)
    assert loaded is not None
    return serialize_investment(loaded)


@router.delete("/investments/{investment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_investment(
    investment_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    investment = await session.get(Investment, investment_id)
    if investment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Investment not found")
    await session.delete(investment)
    await session.commit()
