"""Lifecycle rules for people: which stage a person is in, and how they move between stages.

Every write to `person_lifecycle_periods` goes through this module so the invariants hold:

- A person always has exactly one current period.
- Periods are append-only history. A transition closes the current period and opens a new one;
  it never rewrites an old period's stage or organization.
- Only the moves in `ALLOWED_TRANSITIONS` are legal.
- Searcher periods point at a search fund; operator and exited-operator periods point at an
  operating company; prospect periods point at nothing.
- When a searcher becomes an operator, the operating company is linked to that search fund as
  its child (`parent_organization_id`), so the company always knows which fund acquired it.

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

from app.models import (
    Interaction,
    InteractionType,
    LifecycleCorrection,
    LifecyclePeriod,
    Organization,
    OrganizationType,
    Person,
    SearchFund,
    SearchPhase,
)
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
    # Whichever Team Member the CRM was "acting as" when this was recorded.
    actor_id: UUID | None = None
    # The date genuinely isn't known (an acquisition recorded without one): leave the period
    # dates empty rather than defaulting them to today.
    date_unknown: bool = False
    # Set only when the move is one searcher being promoted as part of an acquisition that is being
    # recorded right now, so it is logged as part of that acquisition.
    part_of_acquisition: bool = False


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


async def _search_fund_for(session: AsyncSession, organization_id: UUID) -> SearchFund | None:
    return await session.scalar(
        select(SearchFund).where(SearchFund.organization_id == organization_id)
    )


async def log_lifecycle_activity(
    session: AsyncSession,
    person_id: UUID,
    organizations: list[Organization],
    summary: str,
    actor_id: UUID | None,
) -> None:
    """A lightweight, real activity record for a lifecycle event. One record, linked to every
    organization it concerns (an acquisition: the fund and the company), so it shows up in the
    person's and each organization's Activity feed without being copied. Never fabricated: only
    written when there's an actual person involved. Does not commit."""
    session.add(
        Interaction(
            person_id=person_id,
            organizations=organizations,
            interaction_type=InteractionType.NOTE,
            summary=summary,
            logged_by_id=actor_id,
        )
    )


async def _promote_fellow_searchers(
    session: AsyncSession,
    search_fund_id: UUID,
    operating_company_id: UUID,
    effective_on: date | None,
    *,
    exclude_person_id: UUID | None,
    actor_id: UUID | None,
) -> None:
    """A fund cannot own a company while one of its searchers is still just searching — once it's
    acquired, every current searcher there becomes an operator of that company together. Moves
    everyone but `exclude_person_id` (already being transitioned by the caller). Does not commit.
    """
    query = select(LifecyclePeriod.person_id).where(
        LifecyclePeriod.is_current.is_(True),
        LifecyclePeriod.stage == Stage.SEARCHER,
        LifecyclePeriod.organization_id == search_fund_id,
    )
    if exclude_person_id is not None:
        query = query.where(LifecyclePeriod.person_id != exclude_person_id)
    fellow_ids = (await session.scalars(query)).all()
    for person_id in fellow_ids:
        fellow = await lock_person_for_lifecycle(session, person_id)
        if fellow is None:
            continue
        await transition(
            session,
            fellow,
            Transition(
                stage=Stage.OPERATOR,
                organization_id=operating_company_id,
                effective_on=effective_on,
                actor_id=actor_id,
                date_unknown=effective_on is None,
                part_of_acquisition=True,
            ),
        )


async def link_operating_company(
    session: AsyncSession,
    search_fund_id: UUID,
    operating_company: Organization,
    effective_on: date | None,
    *,
    exclude_person_id: UUID | None = None,
    actor_id: UUID | None = None,
) -> bool:
    """Makes `operating_company` a child of the search fund, marks the fund Acquired, and moves
    every other current searcher at that fund to Operator there too (see
    `_promote_fellow_searchers`). Does not commit.

    Linking the same pair again is a no-op — including the promotion, since nothing changed. A
    company that already has a different parent is refused rather than overwritten: it was
    acquired by that fund, and silently re-parenting would rewrite history. A fund may acquire
    several operating companies over time (CCV/sponsor structures) — see `OwnershipRelationship`
    for each one's ownership stake.

    `effective_on` is the deal close date when it is known. When it isn't, it stays unknown (None)
    everywhere it would have been recorded — the company's `acquired_on`, the fund's
    `search_end_date`, and the promoted searchers' period dates — instead of being faked as today.

    Returns whether an acquisition was actually recorded (False when the pair was already linked).
    """
    if operating_company.parent_organization_id == search_fund_id:
        return False
    if operating_company.parent_organization_id is not None:
        raise LifecycleError(
            f"{operating_company.name} is already linked to another parent organization.",
            status_code=409,
        )
    operating_company.parent_organization_id = search_fund_id
    operating_company.acquired_on = effective_on
    search_fund = await _search_fund_for(session, search_fund_id)
    if search_fund is not None:
        search_fund.phase = SearchPhase.ACQUIRED
        # Only the *first* acquisition ends the search — a fund with several companies (CCV/sponsor
        # structures) keeps the date its search actually ended, not whichever company was linked
        # most recently. Each company's own `acquired_on` (set above) still has its own true date.
        if search_fund.search_end_date is None and effective_on is not None:
            search_fund.search_end_date = effective_on
    await _promote_fellow_searchers(
        session,
        search_fund_id,
        operating_company.id,
        effective_on,
        exclude_person_id=exclude_person_id,
        actor_id=actor_id,
    )
    return True


async def record_acquisition(
    session: AsyncSession,
    search_fund_id: UUID,
    operating_company: Organization,
    effective_on: date | None,
    *,
    actor_id: UUID | None = None,
) -> None:
    """The one entry point for "this search fund acquired this operating company".

    Every way of recording an acquisition ends up here or in `link_operating_company`, which this
    validates for and then calls: the fund-side "add portfolio company", creating a company that was
    already acquired, and (via `transition`) a searcher becoming an operator. Linking the pair,
    marking the fund Acquired, promoting its searchers, keeping their lifecycle history and logging
    the activity all happen inside the caller's transaction, so a failure anywhere leaves nothing
    behind. Does not commit.
    """
    fund = await session.get(Organization, search_fund_id)
    if fund is None or fund.organization_type != OrganizationType.SEARCH_FUND:
        raise LifecycleError("Search fund not found.", status_code=404)
    if operating_company.organization_type != OrganizationType.OPERATING_COMPANY:
        raise LifecycleError(f"{operating_company.name} is not an operating company.")
    await link_operating_company(
        session, search_fund_id, operating_company, effective_on, actor_id=actor_id
    )


async def detach_operating_company(
    session: AsyncSession, search_fund_id: UUID, operating_company: Organization
) -> None:
    """Explicitly undoes an acquisition link: the company stops pointing at the fund and loses its
    acquisition date, and the fund returns to Searching once it has no companies left. Unlike
    `unlink_operating_company` (the undo of one person's transition, which keeps the company linked
    while another operator remains) this is unconditional. No lifecycle history is touched — people
    who operated the company keep their periods. Does not commit."""
    if operating_company.parent_organization_id != search_fund_id:
        return
    operating_company.parent_organization_id = None
    operating_company.acquired_on = None
    await session.flush()
    remaining = await session.scalar(
        select(Organization.id).where(
            Organization.parent_organization_id == search_fund_id,
            Organization.organization_type == OrganizationType.OPERATING_COMPANY,
        )
    )
    search_fund = await _search_fund_for(session, search_fund_id)
    if search_fund is not None and search_fund.phase == SearchPhase.ACQUIRED and remaining is None:
        search_fund.phase = SearchPhase.SEARCHING
        search_fund.search_end_date = None


async def unlink_operating_company(
    session: AsyncSession,
    search_fund_id: UUID,
    operating_company_id: UUID,
    *,
    excluding_person_id: UUID | None = None,
) -> None:
    """Removes the link created by `link_operating_company`, if it is still in place, and — only
    once the fund has no operating companies left — returns it to Searching, the mirror image of
    the phase change `link_operating_company` made.

    If another current operator of `operating_company_id` remains besides `excluding_person_id`
    (two fellow searchers who were promoted together, one now being undone), the company stays
    linked — undoing one person's mistaken transition shouldn't sever the other's real acquisition.
    """
    still_has_other_operator = await session.scalar(
        select(LifecyclePeriod.id).where(
            LifecyclePeriod.is_current.is_(True),
            LifecyclePeriod.stage == Stage.OPERATOR,
            LifecyclePeriod.organization_id == operating_company_id,
            LifecyclePeriod.person_id != excluding_person_id
            if excluding_person_id is not None
            else True,
        )
    )
    if still_has_other_operator is None:
        operating_company = await session.get(Organization, operating_company_id)
        if (
            operating_company is not None
            and operating_company.parent_organization_id == search_fund_id
        ):
            operating_company.parent_organization_id = None
            operating_company.acquired_on = None
            await session.flush()
    remaining = await session.scalar(
        select(Organization.id).where(
            Organization.parent_organization_id == search_fund_id,
            Organization.organization_type == OrganizationType.OPERATING_COMPANY,
        )
    )
    search_fund = await _search_fund_for(session, search_fund_id)
    if search_fund is not None and search_fund.phase == SearchPhase.ACQUIRED and remaining is None:
        search_fund.phase = SearchPhase.SEARCHING
        search_fund.search_end_date = None


async def conclude_search(
    session: AsyncSession,
    search_fund_id: UUID,
    effective_on: date | None,
    *,
    note: str | None = None,
    actor_id: UUID | None = None,
) -> None:
    """The counterpart to `link_operating_company` for a search that ends without an acquisition:
    every current searcher at the fund returns to the prospect pool (already a valid move — see
    ALLOWED_TRANSITIONS) and the fund moves to Closed. Concluded is not Acquired: this never
    touches or requires an operating company. When the end date isn't known it stays empty, here
    and on every searcher's closed period, rather than becoming today. Does not commit.
    """
    search_fund = await _search_fund_for(session, search_fund_id)
    if search_fund is None:
        raise LifecycleError("Search fund not found.", status_code=404)
    searcher_ids = (
        await session.scalars(
            select(LifecyclePeriod.person_id).where(
                LifecyclePeriod.is_current.is_(True),
                LifecyclePeriod.stage == Stage.SEARCHER,
                LifecyclePeriod.organization_id == search_fund_id,
            )
        )
    ).all()
    for person_id in searcher_ids:
        person = await lock_person_for_lifecycle(session, person_id)
        if person is None:
            continue
        await transition(
            session,
            person,
            Transition(
                stage=Stage.PROSPECT,
                effective_on=effective_on,
                note=note,
                actor_id=actor_id,
                date_unknown=effective_on is None,
            ),
        )
    search_fund.phase = SearchPhase.CLOSED
    search_fund.search_end_date = effective_on


async def correct_conclusion_date(
    session: AsyncSession, search_fund_id: UUID, effective_on: date
) -> None:
    """Records (or corrects) the date a concluded search ended. Does not commit.

    The date carries through to the searchers the conclusion returned to the prospect pool: their
    closing searcher period and opening prospect period, when they held the old date. Anyone who
    left on another date, or with the date unknown, is left alone: an unknown date can't be told
    apart from someone who left on their own, and their dates can be set from their record.
    """
    search_fund = await _search_fund_for(session, search_fund_id)
    if search_fund is None:
        raise LifecycleError("Search fund not found.", status_code=404)
    if search_fund.phase != SearchPhase.CLOSED:
        raise LifecycleError(
            "Only a concluded search has a conclusion date. An acquired fund's search ended with "
            "its acquisition.",
            status_code=409,
        )
    if effective_on > datetime.now(UTC).date():
        raise LifecycleError(f"The conclusion date {effective_on} is in the future.")
    if search_fund.search_start_date and effective_on < search_fund.search_start_date:
        raise LifecycleError(
            f"The conclusion date {effective_on} is before the search began "
            f"({search_fund.search_start_date})."
        )

    previous_date = search_fund.search_end_date
    if previous_date is not None and effective_on != previous_date:
        searcher_periods = (
            await session.scalars(
                select(LifecyclePeriod).where(
                    LifecyclePeriod.stage == Stage.SEARCHER,
                    LifecyclePeriod.organization_id == search_fund_id,
                    LifecyclePeriod.ended_on == previous_date,
                )
            )
        ).all()
        for searcher_period in searcher_periods:
            person = await lock_person_for_lifecycle(session, searcher_period.person_id)
            if person is None:
                continue
            prospect_period = next(
                (p for p in person.lifecycle_periods if p.sequence == searcher_period.sequence + 1),
                None,
            )
            if (
                prospect_period is None
                or prospect_period.stage != Stage.PROSPECT
                or prospect_period.started_on != previous_date
            ):
                continue
            name = f"{person.first_name} {person.last_name}"
            if searcher_period.started_on is not None and effective_on < searcher_period.started_on:
                raise LifecycleError(
                    f"{name} began searching on {searcher_period.started_on}, after {effective_on}."
                )
            if prospect_period.ended_on is not None and effective_on > prospect_period.ended_on:
                raise LifecycleError(
                    f"{name} moved on from the prospect pool on {prospect_period.ended_on}, "
                    f"before {effective_on}."
                )
            searcher_period.ended_on = effective_on
            prospect_period.started_on = effective_on

    search_fund.search_end_date = effective_on
    await session.flush()


async def build_initial_periods(
    session: AsyncSession, initial: InitialLifecycle
) -> list[LifecyclePeriod]:
    """Returns the periods for a brand-new person, oldest first. The last one is current.

    What the Add Person form knows is turned into history:

    - operator with a search fund -> closed searcher period, then current operator, and the
      operating company is linked to the search fund as its child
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

    if initial.search_fund_id is not None and organization is not None:
        # An operator's start is the closest fact the form has to the acquisition date. An exited
        # operator's date is when they left, so when the company was acquired is simply unknown.
        # Neither is ever replaced with today.
        await link_operating_company(
            session,
            initial.search_fund_id,
            organization,
            initial.started_on if initial.stage == Stage.OPERATOR else None,
        )

    chain: list[tuple[Stage, UUID | None]] = []
    if initial.search_fund_id is not None:
        chain.append((Stage.SEARCHER, initial.search_fund_id))
    if initial.stage == Stage.EXITED_OPERATOR:
        chain.append((Stage.OPERATOR, initial.organization_id))
    chain.append((initial.stage, initial.organization_id))

    # Only the current period's start is known from the form. The period right before it ended
    # that same day (as in `transition`); the earlier ones are history with unknown dates.
    return [
        LifecyclePeriod(
            sequence=index,
            stage=stage,
            organization_id=organization_id,
            prospect_score=initial.prospect_score if stage == Stage.PROSPECT else None,
            started_on=initial.started_on if index == len(chain) else None,
            ended_on=initial.started_on if index == len(chain) - 1 else None,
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
        .options(selectinload(Person.lifecycle_periods).joinedload(LifecyclePeriod.organization))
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
    effective_on: date | None
    if move.date_unknown:
        effective_on = None
    else:
        effective_on = move.effective_on or datetime.now(UTC).date()
        if current.started_on is not None and effective_on < current.started_on:
            raise LifecycleError(
                f"The transition date {effective_on} is before the current stage began "
                f"({current.started_on})."
            )
        if effective_on > datetime.now(UTC).date():
            raise LifecycleError(f"The transition date {effective_on} is in the future.")

    acquisition_recorded = False
    if (
        current.stage == Stage.SEARCHER
        and move.stage == Stage.OPERATOR
        and current.organization_id is not None
        and organization is not None
    ):
        recorded = await link_operating_company(
            session,
            current.organization_id,
            organization,
            effective_on,
            exclude_person_id=person.id,
            actor_id=move.actor_id,
        )
        acquisition_recorded = recorded or move.part_of_acquisition
        if acquisition_recorded:
            fund = await session.get(Organization, current.organization_id)
            await log_lifecycle_activity(
                session,
                person.id,
                [fund, organization] if fund is not None else [organization],
                f"Acquisition recorded: acquired {organization.name}. "
                f"{person.first_name} {person.last_name} transitioned from Searcher to Operator.",
                move.actor_id,
            )
    elif (
        current.stage == Stage.SEARCHER
        and move.stage == Stage.PROSPECT
        and current.organization_id is not None
    ):
        summary = f"{person.first_name} {person.last_name} returned to the prospect pool; the search ended without an acquisition."
        if move.note:
            summary = f"{summary} {move.note}"
        fund = await session.get(Organization, current.organization_id)
        await log_lifecycle_activity(
            session, person.id, [fund] if fund is not None else [], summary, move.actor_id
        )

    created_by_acquisition = (
        current.stage == Stage.SEARCHER
        and move.stage == Stage.OPERATOR
        and organization is not None
        and acquisition_recorded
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
        created_by_id=move.actor_id,
        created_by_acquisition=created_by_acquisition,
    )
    person.lifecycle_periods.append(period)
    await session.flush()
    return period


async def undo_last_transition(
    session: AsyncSession, person: Person, actor_id: UUID | None = None
) -> LifecyclePeriod:
    """Deletes the current period and reopens the one before it. Does not commit.

    This is for correcting a mistaken transition, which is the only time history is removed. The
    period itself is deleted outright rather than kept as a closed row — leaving it in the real
    history would misrepresent a mistake as a stage the person genuinely passed through. A
    `LifecycleCorrection` row is written first so the fact a correction happened, and who made it,
    is not simply lost.
    """
    current = _require_current(person)
    previous = next(
        (period for period in person.lifecycle_periods if period.sequence == current.sequence - 1),
        None,
    )
    if previous is None:
        raise LifecycleError("There is no earlier stage to return to.", status_code=409)

    if (
        previous.stage == Stage.SEARCHER
        and current.stage == Stage.OPERATOR
        and previous.organization_id is not None
        and current.organization_id is not None
    ):
        await unlink_operating_company(
            session,
            previous.organization_id,
            current.organization_id,
            excluding_person_id=person.id,
        )

    organization_name = current.organization.name if current.organization else None
    session.add(
        LifecycleCorrection(
            person_id=person.id,
            reversed_stage=current.stage,
            reversed_organization_name=organization_name,
            restored_stage=previous.stage,
            performed_by_id=actor_id,
        )
    )

    person.lifecycle_periods.remove(current)
    await session.flush()
    previous.is_current = True
    previous.ended_on = None
    await session.flush()
    return previous


async def correct_period_dates(
    session: AsyncSession,
    person: Person,
    period_id: UUID,
    *,
    fields: set[str],
    started_on: date | None,
    ended_on: date | None,
) -> LifecyclePeriod:
    """Fills in or corrects when one stretch of a person's history began and/or ended.

    Only the fields named in `fields` change; `None` for one of them means "unknown". A stage
    change is one date shared by two periods (the end of one is the start of the next), so the
    neighbouring period's matching date moves with it instead of leaving a gap or an overlap. The
    stage, the organization and the order of the history never change. Does not commit.
    """
    period = next((p for p in person.lifecycle_periods if p.id == period_id), None)
    if period is None:
        raise LifecycleError("That lifecycle period was not found.", status_code=404)
    name = f"{person.first_name} {person.last_name}"
    today = datetime.now(UTC).date()

    new_start = started_on if "started_on" in fields else period.started_on
    new_end = ended_on if "ended_on" in fields else period.ended_on
    for label, value in (("start", new_start), ("end", new_end)):
        if value is not None and value > today:
            raise LifecycleError(f"The {label} date {value} is in the future.")
    if period.is_current and new_end is not None:
        raise LifecycleError(
            f"{name}'s {period.stage.value.replace('_', ' ')} stage has not ended yet. "
            "Move them to another stage to end it."
        )
    if new_start is not None and new_end is not None and new_end < new_start:
        raise LifecycleError(f"The end date {new_end} is before the start date {new_start}.")

    previous = next(
        (p for p in person.lifecycle_periods if p.sequence == period.sequence - 1), None
    )
    following = next(
        (p for p in person.lifecycle_periods if p.sequence == period.sequence + 1), None
    )

    if "started_on" in fields and new_start != period.started_on:
        if period.created_by_acquisition and period.organization_id is not None:
            company = await session.get(Organization, period.organization_id)
            if company is not None and company.acquired_on is not None:
                raise LifecycleError(
                    f"This stage began with the acquisition of {company.name}. Correct the "
                    "acquisition date on the company instead.",
                    status_code=409,
                )
        if previous is not None:
            if (
                new_start is not None
                and previous.started_on is not None
                and new_start < previous.started_on
            ):
                raise LifecycleError(
                    f"{name}'s earlier stage began on {previous.started_on}, after {new_start}."
                )
            if previous.ended_on == period.started_on:
                previous.ended_on = new_start
    if "ended_on" in fields and new_end != period.ended_on and following is not None:
        if following.created_by_acquisition and following.organization_id is not None:
            company = await session.get(Organization, following.organization_id)
            if company is not None and company.acquired_on is not None:
                raise LifecycleError(
                    f"This stage ended with the acquisition of {company.name}. Correct the "
                    "acquisition date on the company instead.",
                    status_code=409,
                )
        if new_end is not None and following.ended_on is not None and following.ended_on < new_end:
            raise LifecycleError(
                f"{name}'s next stage ended on {following.ended_on}, before {new_end}."
            )
        if following.started_on == period.ended_on:
            following.started_on = new_end

    period.started_on = new_start
    period.ended_on = new_end
    await session.flush()
    return period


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
    "conclude_search",
    "correct_conclusion_date",
    "correct_period_dates",
    "detach_operating_company",
    "link_operating_company",
    "log_lifecycle_activity",
    "record_acquisition",
    "lock_person_for_lifecycle",
    "transition",
    "undo_last_transition",
    "unlink_operating_company",
    "update_current_prospect_score",
]
