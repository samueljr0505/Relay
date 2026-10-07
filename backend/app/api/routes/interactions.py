"""Interactions: the emails, calls, meetings and notes logged against a person."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.db.session import get_db_session
from app.models import Interaction, Organization, Person, TeamMember
from app.models.entities import interaction_organizations
from app.schemas.people_details import (
    InteractionCreate,
    InteractionOrganizationRead,
    InteractionRead,
    InteractionUpdate,
)

router = APIRouter(tags=["interactions"])


def serialize_interaction(interaction: Interaction) -> InteractionRead:
    return InteractionRead(
        id=interaction.id,
        person_id=interaction.person_id,
        person_name=f"{interaction.person.first_name} {interaction.person.last_name}",
        organizations=[
            InteractionOrganizationRead(id=organization.id, name=organization.name)
            for organization in interaction.organizations
        ],
        interaction_type=interaction.interaction_type,
        occurred_at=interaction.occurred_at,
        summary=interaction.summary,
        logged_by_id=interaction.logged_by_id,
        logged_by_name=interaction.logged_by.name if interaction.logged_by else None,
        created_at=interaction.created_at,
    )


async def require_person(person_id: UUID, session: AsyncSession) -> None:
    if await session.scalar(select(Person.id).where(Person.id == person_id)) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")


async def require_organization(organization_id: UUID, session: AsyncSession) -> None:
    if (
        await session.scalar(select(Organization.id).where(Organization.id == organization_id))
        is None
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")


INTERACTION_LOAD_OPTIONS = (
    joinedload(Interaction.person),
    selectinload(Interaction.organizations),
    joinedload(Interaction.logged_by),
)


async def resolve_organizations(
    organization_ids: list[UUID], session: AsyncSession
) -> list[Organization]:
    """The distinct organizations behind `organization_ids`, in the order given. A repeated id is
    collapsed (never two links to the same organization); an unknown one is a 422."""
    unique_ids = list(dict.fromkeys(organization_ids))
    if not unique_ids:
        return []
    found = {
        organization.id: organization
        for organization in (
            await session.scalars(select(Organization).where(Organization.id.in_(unique_ids)))
        ).all()
    }
    missing = [organization_id for organization_id in unique_ids if organization_id not in found]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="organization_ids contains an organization that was not found.",
        )
    return [found[organization_id] for organization_id in unique_ids]


async def load_interaction(interaction_id: UUID, session: AsyncSession) -> Interaction | None:
    return await session.scalar(
        select(Interaction)
        .where(Interaction.id == interaction_id)
        .options(*INTERACTION_LOAD_OPTIONS)
        .execution_options(populate_existing=True)
    )


@router.get("/people/{person_id}/interactions", response_model=list[InteractionRead])
async def list_interactions(
    person_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[InteractionRead]:
    await require_person(person_id, session)
    result = await session.scalars(
        select(Interaction)
        .where(Interaction.person_id == person_id)
        .options(*INTERACTION_LOAD_OPTIONS)
        .order_by(Interaction.occurred_at.desc(), Interaction.created_at.desc())
    )
    return [serialize_interaction(interaction) for interaction in result.all()]


@router.get("/organizations/{organization_id}/interactions", response_model=list[InteractionRead])
async def list_organization_interactions(
    organization_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[InteractionRead]:
    """Every interaction logged "about" this organization (e.g. a search fund) — the same
    records already shown on each person's own Activity tab, just filtered the other way. An
    activity linked to several organizations is one record, listed in each one's feed."""
    await require_organization(organization_id, session)
    result = await session.scalars(
        select(Interaction)
        .where(
            Interaction.id.in_(
                select(interaction_organizations.c.interaction_id).where(
                    interaction_organizations.c.organization_id == organization_id
                )
            )
        )
        .options(*INTERACTION_LOAD_OPTIONS)
        .order_by(Interaction.occurred_at.desc(), Interaction.created_at.desc())
    )
    return [serialize_interaction(interaction) for interaction in result.all()]


@router.post(
    "/people/{person_id}/interactions",
    response_model=InteractionRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_interaction(
    person_id: UUID, payload: InteractionCreate, session: AsyncSession = Depends(get_db_session)
) -> InteractionRead:
    await require_person(person_id, session)
    organizations = await resolve_organizations(payload.organization_ids, session)
    if await session.get(TeamMember, payload.logged_by_id) is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="logged_by_id not found."
        )
    interaction = Interaction(
        person_id=person_id,
        organizations=organizations,
        interaction_type=payload.interaction_type,
        occurred_at=payload.occurred_at or datetime.now(UTC),
        summary=payload.summary,
        logged_by_id=payload.logged_by_id,
    )
    session.add(interaction)
    await session.commit()
    loaded = await load_interaction(interaction.id, session)
    assert loaded is not None
    return serialize_interaction(loaded)


@router.patch("/interactions/{interaction_id}", response_model=InteractionRead)
async def update_interaction(
    interaction_id: UUID,
    payload: InteractionUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> InteractionRead:
    interaction = await session.get(Interaction, interaction_id)
    if interaction is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interaction not found")
    changes = payload.model_dump(exclude_unset=True)
    organization_ids = changes.pop("organization_ids", None)
    if organization_ids is not None:
        interaction.organizations = await resolve_organizations(organization_ids, session)
    if "logged_by_id" in changes:
        if changes["logged_by_id"] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="logged_by_id cannot be cleared.",
            )
        if await session.get(TeamMember, changes["logged_by_id"]) is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="logged_by_id not found."
            )
    for field, value in changes.items():
        setattr(interaction, field, value)
    await session.commit()
    loaded = await load_interaction(interaction.id, session)
    assert loaded is not None
    return serialize_interaction(loaded)


@router.delete("/interactions/{interaction_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_interaction(
    interaction_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    interaction = await session.get(Interaction, interaction_id)
    if interaction is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Interaction not found")
    await session.delete(interaction)
    await session.commit()
