"""Ownership stakes: how much of an acquired operating company its search fund actually owns.

`Organization.parent_organization_id` already records *that* a fund acquired a company (set by the
acquisition workflow on the Person side). This is the separate, optional fact of *how much* — one
row per stake, with an effective date range so a stake that changes over time (a follow-on
investment, a buyout of a co-investor) is history, not an overwrite. Recording it requires the
company to already be a child of the owner, so an ownership stake can never be claimed for a
company that fund never actually acquired.
"""

from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.db.session import get_db_session
from app.models import Organization, OrganizationType, OwnershipRelationship
from app.schemas.ownership import (
    OwnershipRelationshipCreate,
    OwnershipRelationshipRead,
    OwnershipRelationshipUpdate,
)

router = APIRouter(tags=["ownership"])


def serialize_ownership(record: OwnershipRelationship) -> OwnershipRelationshipRead:
    return OwnershipRelationshipRead(
        id=record.id,
        owner_organization_id=record.owner_organization_id,
        owner_organization_name=record.owner_organization.name,
        owned_organization_id=record.owned_organization_id,
        owned_organization_name=record.owned_organization.name,
        ownership_type=record.ownership_type,
        ownership_percentage=record.ownership_percentage,
        effective_from=record.effective_from,
        effective_to=record.effective_to,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


async def require_organization(organization_id: UUID, session: AsyncSession) -> None:
    if (
        await session.scalar(select(Organization.id).where(Organization.id == organization_id))
        is None
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")


async def require_owned_company(
    owner_organization_id: UUID, owned_organization_id: UUID, session: AsyncSession
) -> None:
    """The owned organization must be an operating company this owner actually acquired."""
    organization = await session.get(Organization, owned_organization_id)
    if organization is None:
        raise HTTPException(status_code=422, detail="owned_organization_id not found.")
    if organization.organization_type != OrganizationType.OPERATING_COMPANY:
        raise HTTPException(
            status_code=422, detail=f"{organization.name} is not an operating company."
        )
    if organization.parent_organization_id != owner_organization_id:
        raise HTTPException(
            status_code=422,
            detail=f"{organization.name} was not acquired by this organization.",
        )


async def open_stakes(
    session: AsyncSession,
    owner_organization_id: UUID,
    owned_organization_id: UUID,
    *,
    excluding: UUID | None = None,
) -> list[OwnershipRelationship]:
    """The stakes in force now (no end date) between this owner and company."""
    query = select(OwnershipRelationship).where(
        OwnershipRelationship.owner_organization_id == owner_organization_id,
        OwnershipRelationship.owned_organization_id == owned_organization_id,
        OwnershipRelationship.effective_to.is_(None),
    )
    if excluding is not None:
        query = query.where(OwnershipRelationship.id != excluding)
    return list((await session.scalars(query)).all())


async def load_ownership(ownership_id: UUID, session: AsyncSession) -> OwnershipRelationship | None:
    return await session.scalar(
        select(OwnershipRelationship)
        .where(OwnershipRelationship.id == ownership_id)
        .options(
            joinedload(OwnershipRelationship.owned_organization),
            joinedload(OwnershipRelationship.owner_organization),
        )
        .execution_options(populate_existing=True)
    )


@router.get(
    "/organizations/{owner_organization_id}/ownership",
    response_model=list[OwnershipRelationshipRead],
)
async def list_ownership(
    owner_organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[OwnershipRelationshipRead]:
    await require_organization(owner_organization_id, session)
    result = await session.scalars(
        select(OwnershipRelationship)
        .where(OwnershipRelationship.owner_organization_id == owner_organization_id)
        .options(
            joinedload(OwnershipRelationship.owned_organization),
            joinedload(OwnershipRelationship.owner_organization),
        )
        .order_by(OwnershipRelationship.effective_from.desc().nullslast())
    )
    return [serialize_ownership(record) for record in result.all()]


@router.get(
    "/organizations/{owned_organization_id}/ownership-history",
    response_model=list[OwnershipRelationshipRead],
)
async def list_ownership_history(
    owned_organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[OwnershipRelationshipRead]:
    """Every stake anyone has held in this organization, newest first — the owned company's view
    of the same rows `list_ownership` returns from the owner's side, so a stake that changed hands
    or size over time reads as history even after the company's parent has changed."""
    await require_organization(owned_organization_id, session)
    result = await session.scalars(
        select(OwnershipRelationship)
        .where(OwnershipRelationship.owned_organization_id == owned_organization_id)
        .options(
            joinedload(OwnershipRelationship.owned_organization),
            joinedload(OwnershipRelationship.owner_organization),
        )
        .order_by(OwnershipRelationship.effective_from.desc().nullslast())
    )
    return [serialize_ownership(record) for record in result.all()]


@router.post(
    "/organizations/{owner_organization_id}/ownership",
    response_model=OwnershipRelationshipRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_ownership(
    owner_organization_id: UUID,
    payload: OwnershipRelationshipCreate,
    session: AsyncSession = Depends(get_db_session),
) -> OwnershipRelationshipRead:
    await require_organization(owner_organization_id, session)
    await require_owned_company(owner_organization_id, payload.owned_organization_id, session)
    current = await open_stakes(session, owner_organization_id, payload.owned_organization_id)
    if payload.replaces_current:
        if payload.effective_from is None:
            raise HTTPException(
                status_code=422,
                detail="A stake that replaces the current one needs a start date.",
            )
        close_on = payload.effective_from - timedelta(days=1)
        for stake in current:
            if stake.effective_from and close_on < stake.effective_from:
                raise HTTPException(
                    status_code=422,
                    detail="The new stake must start after the current one did "
                    f"({stake.effective_from.isoformat()}).",
                )
        for stake in current:
            stake.effective_to = close_on
    elif current and payload.effective_to is None:
        raise HTTPException(
            status_code=409,
            detail="This company already has a current stake. Edit it, or record a new stake "
            "that replaces it.",
        )
    record = OwnershipRelationship(
        owner_organization_id=owner_organization_id,
        owned_organization_id=payload.owned_organization_id,
        ownership_type=payload.ownership_type,
        ownership_percentage=payload.ownership_percentage,
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
    )
    session.add(record)
    await session.commit()
    loaded = await load_ownership(record.id, session)
    assert loaded is not None
    return serialize_ownership(loaded)


@router.patch("/ownership/{ownership_id}", response_model=OwnershipRelationshipRead)
async def update_ownership(
    ownership_id: UUID,
    payload: OwnershipRelationshipUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> OwnershipRelationshipRead:
    record = await session.get(OwnershipRelationship, ownership_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Ownership record not found"
        )
    changes = payload.model_dump(exclude_unset=True)
    if "effective_to" in changes and changes["effective_to"] is None:
        # Re-opening a closed stake must not leave the company with two current ones.
        if await open_stakes(
            session, record.owner_organization_id, record.owned_organization_id, excluding=record.id
        ):
            raise HTTPException(
                status_code=409,
                detail="This company already has a current stake. Close it before re-opening this one.",
            )
    for field, value in changes.items():
        setattr(record, field, value)
    await session.commit()
    loaded = await load_ownership(record.id, session)
    assert loaded is not None
    return serialize_ownership(loaded)


@router.delete("/ownership/{ownership_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_ownership(
    ownership_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    record = await session.get(OwnershipRelationship, ownership_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Ownership record not found"
        )
    await session.delete(record)
    await session.commit()
