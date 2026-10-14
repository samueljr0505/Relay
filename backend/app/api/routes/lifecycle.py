"""Lifecycle history and stage transitions for a person.

Stage changes are commands, not field updates: each one closes the current period and appends a
new one in a single transaction, so the history can never disagree with the current stage.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routes.people import (
    get_person_or_404,
    lifecycle_http_error,
    serialize_period,
    serialize_person,
)
from app.db.session import get_db_session
from app.models import Person
from app.schemas.people import (
    LifecyclePeriodRead,
    LifecyclePeriodDatesUpdate,
    LifecycleTransitionCreate,
    LifecycleUndoRequest,
    PersonRead,
)
from app.services.lifecycle import (
    LifecycleError,
    Transition,
    correct_period_dates,
    lock_person_for_lifecycle,
    transition,
    undo_last_transition,
)

router = APIRouter(prefix="/people/{person_id}/lifecycle", tags=["lifecycle"])


async def lock_person_or_404(person_id: UUID, session: AsyncSession) -> Person:
    person = await lock_person_for_lifecycle(session, person_id)
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    return person


@router.get("", response_model=list[LifecyclePeriodRead])
async def read_lifecycle(
    person_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[LifecyclePeriodRead]:
    person = await get_person_or_404(person_id, session)
    return [serialize_period(period) for period in person.lifecycle_periods]


@router.post("/transitions", response_model=PersonRead, status_code=status.HTTP_201_CREATED)
async def create_transition(
    person_id: UUID,
    payload: LifecycleTransitionCreate,
    session: AsyncSession = Depends(get_db_session),
) -> PersonRead:
    person = await lock_person_or_404(person_id, session)
    try:
        await transition(
            session,
            person,
            Transition(
                stage=payload.stage,
                organization_id=payload.organization_id,
                prospect_score=payload.prospect_score,
                effective_on=payload.effective_on,
                date_unknown=payload.date_unknown,
                note=payload.note,
                actor_id=payload.actor_id,
            ),
        )
    except LifecycleError as error:
        await session.rollback()
        raise lifecycle_http_error(error) from error
    await session.commit()
    return serialize_person(await get_person_or_404(person_id, session))


@router.post("/undo", response_model=PersonRead)
async def undo_transition(
    person_id: UUID,
    payload: LifecycleUndoRequest | None = None,
    session: AsyncSession = Depends(get_db_session),
) -> PersonRead:
    """Reverts the most recent transition, for correcting a mistake. The body is optional."""
    person = await lock_person_or_404(person_id, session)
    actor_id = payload.actor_id if payload is not None else None
    try:
        await undo_last_transition(session, person, actor_id=actor_id)
    except LifecycleError as error:
        await session.rollback()
        raise lifecycle_http_error(error) from error
    await session.commit()
    return serialize_person(await get_person_or_404(person_id, session))


@router.patch("/periods/{period_id}", response_model=PersonRead)
async def update_period_dates(
    person_id: UUID,
    period_id: UUID,
    payload: LifecyclePeriodDatesUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> PersonRead:
    """Fills in or corrects an unknown or wrong date on one stage of the person's history. The
    neighbouring stage's shared date moves with it. All or nothing."""
    person = await lock_person_or_404(person_id, session)
    try:
        await correct_period_dates(
            session,
            person,
            period_id,
            fields=set(payload.model_fields_set),
            started_on=payload.started_on,
            ended_on=payload.ended_on,
        )
    except LifecycleError as error:
        await session.rollback()
        raise lifecycle_http_error(error) from error
    await session.commit()
    return serialize_person(await get_person_or_404(person_id, session))
