"""Interactions: the emails, calls, meetings and notes logged against people and organizations."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, status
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
    OrganizationInteractionCreate,
)

router = APIRouter(tags=["interactions"])


def serialize_interaction(interaction: Interaction) -> InteractionRead:
    return InteractionRead(
        id=interaction.id,
        person_id=interaction.person_id,
        person_name=(
            f"{interaction.person.first_name} {interaction.person.last_name}"
            if interaction.person
            else None
        ),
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


async def acting_team_member(
    x_acting_team_member: UUID | None = Header(default=None),
    session: AsyncSession = Depends(get_db_session),
) -> TeamMember:
    """The CRM user a request is made as, from the `X-Acting-Team-Member` header.

    The CRM has no login yet, so this is the identity it has: the Team Member the browser is acting
    as. It is the one place "who is logging this" comes from — never a field in a payload — so
    swapping in real authentication later changes this function and nothing else.
    """
    if x_acting_team_member is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Choose who you are acting as before logging an activity.",
        )
    member = await session.get(TeamMember, x_acting_team_member)
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The team member you are acting as was not found.",
        )
    return member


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
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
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


async def save_interaction(
    payload: InteractionCreate,
    *,
    person_id: UUID | None,
    organization_ids: list[UUID],
    logged_by: TeamMember,
    session: AsyncSession,
) -> InteractionRead:
    """Creates the one interaction record, linked to the person (if any) and every organization."""
    interaction = Interaction(
        person_id=person_id,
        organizations=await resolve_organizations(organization_ids, session),
        interaction_type=payload.interaction_type,
        occurred_at=payload.occurred_at or datetime.now(UTC),
        summary=payload.summary,
        logged_by_id=logged_by.id,
    )
    session.add(interaction)
    await session.commit()
    loaded = await load_interaction(interaction.id, session)
    assert loaded is not None
    return serialize_interaction(loaded)


@router.post(
    "/people/{person_id}/interactions",
    response_model=InteractionRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_interaction(
    person_id: UUID,
    payload: InteractionCreate,
    logged_by: TeamMember = Depends(acting_team_member),
    session: AsyncSession = Depends(get_db_session),
) -> InteractionRead:
    await require_person(person_id, session)
    return await save_interaction(
        payload,
        person_id=person_id,
        organization_ids=payload.organization_ids,
        logged_by=logged_by,
        session=session,
    )


@router.post(
    "/organizations/{organization_id}/interactions",
    response_model=InteractionRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_organization_interaction(
    organization_id: UUID,
    payload: OrganizationInteractionCreate,
    logged_by: TeamMember = Depends(acting_team_member),
    session: AsyncSession = Depends(get_db_session),
) -> InteractionRead:
    """Logs an activity from an organization's page. It is about this organization whether or not
    a person is chosen; choosing one makes the same record part of that person's activity too."""
    await require_organization(organization_id, session)
    if payload.person_id is not None:
        await require_person(payload.person_id, session)
    return await save_interaction(
        payload,
        person_id=payload.person_id,
        organization_ids=[organization_id, *payload.organization_ids],
        logged_by=logged_by,
        session=session,
    )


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
        resolved = await resolve_organizations(organization_ids, session)
        if interaction.person_id is None and not resolved:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="An activity needs a person or an organization to be about.",
            )
        interaction.organizations = resolved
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
