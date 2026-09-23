"""Lifecycle rules for people: which stage a person is in, and how they move between stages.

Every write to `person_lifecycle_periods` goes through this module so the invariants hold:

- A person always has exactly one current period.
- Periods are append-only history. A transition closes the current period and opens a new one;
  it never rewrites an old period's stage or organization.
- Only the moves in `ALLOWED_TRANSITIONS` are legal.
- Searcher periods point at a search fund; operator and exited-operator periods point at an
  operating company; prospect periods point at nothing.

The database enforces the shape of a single row (check constraints, one-current partial unique
index). The rules that span rows or tables live here.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import LifecyclePeriod, Organization, OrganizationType, Person
from app.models import PersonLifecycleStage as Stage

ALLOWED_TRANSITIONS: dict[Stage, frozenset[Stage]] = {
    Stage.PROSPECT: frozenset({Stage.SEARCHER, Stage.OPERATOR}),
    # A search can end without an acquisition, which returns the person to the prospect pool.
    Stage.SEARCHER: frozenset({Stage.OPERATOR, Stage.PROSPECT}),
    Stage.OPERATOR: frozenset({Stage.EXITED_OPERATOR}),
    # Serial entrepreneurs: an exited operator can search again or run another company.
    Stage.EXITED_OPERATOR: frozenset({Stage.SEARCHER, Stage.OPERATOR}),
}

REQUIRED_ORGANIZATION_TYPE: dict[Stage, OrganizationType | None] = {
    Stage.PROSPECT: None,
    Stage.SEARCHER: OrganizationType.SEARCH_FUND,
    Stage.OPERATOR: OrganizationType.OPERATING_COMPANY,
    Stage.EXITED_OPERATOR: OrganizationType.OPERATING_COMPANY,
}


class LifecycleError(Exception):
    """A lifecycle rule was broken. `status_code` is the HTTP status the API should return."""

    def __init__(self, message: str, *, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class InitialLifecycle:
    """Where a newly created person starts.

    `search_fund_id` lets an operator or exited operator be created together with the search that
    led to the acquisition; it is recorded as an earlier, closed searcher period.
    """

    stage: Stage
    organization_id: UUID | None = None
    search_fund_id: UUID | None = None
    prospect_score: int | None = None
    started_on: date | None = None


@dataclass(frozen=True)
class Transition:
    stage: Stage
    organization_id: UUID | None = None
    prospect_score: int | None = None
    effective_on: date | None = None
    note: str | None = None


async def _load_organizations(
    session: AsyncSession, organization_ids: set[UUID]
) -> dict[UUID, Organization]:
    if not organization_ids:
        return {}
    rows = await session.scalars(select(Organization).where(Organization.id.in_(organization_ids)))
    found = {organization.id: organization for organization in rows.all()}
    missing = organization_ids - found.keys()
    if missing:
        raise LifecycleError(f"Organization not found: {', '.join(sorted(map(str, missing)))}")
    return found


def _check_stage_fields(
    stage: Stage,
    organization: Organization | None,
    prospect_score: int | None,
) -> None:
    required_type = REQUIRED_ORGANIZATION_TYPE[stage]
    if required_type is None:
        if organization is not None:
            raise LifecycleError("A prospect is not attached to an organization.")
    else:
        label = required_type.value.replace("_", " ")
        if organization is None:
            raise LifecycleError(f"A {stage.value.replace('_', ' ')} must have a {label}.")
        if organization.organization_type != required_type:
            raise LifecycleError(
                f"{organization.name} is not a {label}; "
                f"a {stage.value.replace('_', ' ')} must be attached to one."
            )
    if prospect_score is not None and stage != Stage.PROSPECT:
        raise LifecycleError("Only prospects have a prospect score.")


async def build_initial_periods(
    session: AsyncSession, initial: InitialLifecycle
) -> list[LifecyclePeriod]:
    """Returns the periods for a brand-new person, oldest first. The last one is current.

    What the Add Person form knows is turned into history:

    - operator with a search fund -> closed searcher period, then current operator
    - exited operator             -> [closed searcher], closed operator, then current exited
    """
    wanted = {
        organization_id
        for organization_id in (initial.organization_id, initial.search_fund_id)
        if organization_id is not None
    }
    organizations = await _load_organizations(session, wanted)
    organization = organizations.get(initial.organization_id) if initial.organization_id else None
    _check_stage_fields(initial.stage, organization, initial.prospect_score)

    if initial.search_fund_id is not None:
        if initial.stage not in (Stage.OPERATOR, Stage.EXITED_OPERATOR):
            raise LifecycleError("search_fund_id only applies to operators and exited operators.")
        _check_stage_fields(Stage.SEARCHER, organizations[initial.search_fund_id], None)

    chain: list[tuple[Stage, UUID | None]] = []
    if initial.search_fund_id is not None:
        chain.append((Stage.SEARCHER, initial.search_fund_id))
    if initial.stage == Stage.EXITED_OPERATOR:
        chain.append((Stage.OPERATOR, initial.organization_id))
    chain.append((initial.stage, initial.organization_id))

    return [
        LifecyclePeriod(
            sequence=index,
            stage=stage,
            organization_id=organization_id,
            prospect_score=initial.prospect_score if stage == Stage.PROSPECT else None,
            # Only the current period's start is known from the form; earlier ones are history
            # whose dates can be filled in later.
            started_on=initial.started_on if index == len(chain) else None,
            is_current=index == len(chain),
        )
        for index, (stage, organization_id) in enumerate(chain, start=1)
    ]


async def lock_person_for_lifecycle(session: AsyncSession, person_id: UUID) -> Person | None:
    """Loads a person with their periods, holding a row lock until the transaction ends.

    Two concurrent transitions for the same person would otherwise both read the same current
    period and one would fail on the one-current unique index with an opaque error.
    """
    return await session.scalar(
        select(Person)
        .where(Person.id == person_id)
        .options(selectinload(Person.lifecycle_periods))
        .with_for_update(of=Person)
    )


def _require_current(person: Person) -> LifecyclePeriod:
    current = person.current_period
    if current is None:
        # Unreachable while all writes go through this module; guards hand-edited data.
        raise LifecycleError("This person has no current lifecycle stage.", status_code=409)
    return current


async def transition(session: AsyncSession, person: Person, move: Transition) -> LifecyclePeriod:
    """Closes the person's current period and opens a new one. Does not commit."""
    current = _require_current(person)
    if move.stage == current.stage:
        raise LifecycleError(
            f"This person is already a {current.stage.value.replace('_', ' ')}.", status_code=409
        )
    if move.stage not in ALLOWED_TRANSITIONS[current.stage]:
        raise LifecycleError(
            f"Cannot move from {current.stage.value} to {move.stage.value}.", status_code=409
        )

    organizations = await _load_organizations(
        session, {move.organization_id} if move.organization_id else set()
    )
    organization = organizations.get(move.organization_id) if move.organization_id else None
    _check_stage_fields(move.stage, organization, move.prospect_score)

    # Clients should send the user's local date; the UTC date is only a fallback.
    effective_on = move.effective_on or datetime.now(UTC).date()
    if current.started_on is not None and effective_on < current.started_on:
        raise LifecycleError(
            f"The transition date {effective_on} is before the current stage began "
            f"({current.started_on})."
        )

    current.is_current = False
    current.ended_on = effective_on
    # The one-current partial unique index is not deferrable, so the close must reach the
    # database before the new current row is inserted.
    await session.flush()

    period = LifecyclePeriod(
        sequence=current.sequence + 1,
        stage=move.stage,
        organization_id=move.organization_id,
        prospect_score=move.prospect_score,
        started_on=effective_on,
        is_current=True,
        note=move.note,
    )
    person.lifecycle_periods.append(period)
    await session.flush()
    return period


async def undo_last_transition(session: AsyncSession, person: Person) -> LifecyclePeriod:
    """Deletes the current period and reopens the one before it. Does not commit.

    This is for correcting a mistaken transition, which is the only time history is removed.
    """
    current = _require_current(person)
    previous = next(
        (period for period in person.lifecycle_periods if period.sequence == current.sequence - 1),
        None,
    )
    if previous is None:
        raise LifecycleError("There is no earlier stage to return to.", status_code=409)

    person.lifecycle_periods.remove(current)
    await session.flush()
    previous.is_current = True
    previous.ended_on = None
    await session.flush()
    return previous


def update_current_prospect_score(person: Person, prospect_score: int | None) -> None:
    """Sets the score on the current prospect period. Does not commit."""
    current = _require_current(person)
    if current.stage != Stage.PROSPECT:
        if prospect_score is None:
            return
        raise LifecycleError("Only prospects have a prospect score.", status_code=409)
    current.prospect_score = prospect_score


__all__ = [
    "ALLOWED_TRANSITIONS",
    "REQUIRED_ORGANIZATION_TYPE",
    "InitialLifecycle",
    "LifecycleError",
    "Transition",
    "build_initial_periods",
    "lock_person_for_lifecycle",
    "transition",
    "undo_last_transition",
    "update_current_prospect_score",
]
