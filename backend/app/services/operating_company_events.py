"""Things that happen to an operating company after it exists: its acquisition date being learned
or the acquisition being undone, and the company exiting.

Each is one transaction over several records (the company, its fund, its operators' lifecycle
periods, its board seats), so they live here rather than in a route. None of them commits; the
caller does, and rolls back on a `LifecycleError`.
"""

from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.models import (
    LifecyclePeriod,
    Organization,
    OrganizationRole,
    OrganizationType,
    OwnershipRelationship,
    Person,
    RoleType,
    SearchFund,
)
from app.models import PersonLifecycleStage as Stage
from app.services.lifecycle import (
    LifecycleError,
    Transition,
    detach_operating_company,
    lock_person_for_lifecycle,
    log_lifecycle_activity,
    transition,
    undo_last_transition,
)

EXITED = "exited"
ACTIVE = "active"


def _today() -> date:
    return datetime.now(UTC).date()


async def _current_operator_ids(session: AsyncSession, company_id: UUID) -> list[UUID]:
    return list(
        (
            await session.scalars(
                select(LifecyclePeriod.person_id).where(
                    LifecyclePeriod.is_current.is_(True),
                    LifecyclePeriod.stage == Stage.OPERATOR,
                    LifecyclePeriod.organization_id == company_id,
                )
            )
        ).all()
    )


def _full_name(person) -> str:
    return f"{person.first_name} {person.last_name}"


async def correct_acquisition_date(
    session: AsyncSession, company: Organization, acquired_on: date
) -> None:
    """Records (or corrects) the date a company was acquired.

    The date carries through to what the acquisition itself created: the fund's search end date is
    recomputed from its companies, and the Searcher -> Operator move the acquisition made for each
    promoted person (their searcher period's end and operator period's start) takes the new date
    when it was empty or held the old one. Periods that began some other way are left alone.
    """
    fund_id = company.parent_organization_id
    if fund_id is None:
        raise LifecycleError(
            f"{company.name} has not been acquired by a search fund.", status_code=409
        )
    if acquired_on > _today():
        raise LifecycleError(f"The acquisition date {acquired_on} is in the future.")
    if company.exited_on is not None and acquired_on > company.exited_on:
        raise LifecycleError(
            f"The acquisition date {acquired_on} is after the company exited ({company.exited_on})."
        )

    previous_date = company.acquired_on
    operator_periods = (
        await session.scalars(
            select(LifecyclePeriod).where(
                LifecyclePeriod.stage == Stage.OPERATOR,
                LifecyclePeriod.organization_id == company.id,
                LifecyclePeriod.created_by_acquisition.is_(True),
                or_(
                    LifecyclePeriod.started_on.is_(None),
                    LifecyclePeriod.started_on == previous_date
                    if previous_date is not None
                    else LifecyclePeriod.started_on.is_(None),
                ),
            )
        )
    ).all()
    for operator_period in operator_periods:
        person = await lock_person_for_lifecycle(session, operator_period.person_id)
        if person is None:
            continue
        searcher_period = next(
            (p for p in person.lifecycle_periods if p.sequence == operator_period.sequence - 1),
            None,
        )
        if (
            searcher_period is None
            or searcher_period.stage != Stage.SEARCHER
            or searcher_period.organization_id != fund_id
        ):
            continue  # The searcher period was edited out from under the acquisition.
        if searcher_period.started_on is not None and acquired_on < searcher_period.started_on:
            raise LifecycleError(
                f"{_full_name(person)} began searching on {searcher_period.started_on}, "
                f"after {acquired_on}."
            )
        if operator_period.ended_on is not None and acquired_on > operator_period.ended_on:
            raise LifecycleError(
                f"{_full_name(person)} stopped operating {company.name} on "
                f"{operator_period.ended_on}, before {acquired_on}."
            )
        operator_period.started_on = acquired_on
        searcher_period.ended_on = acquired_on

    company.acquired_on = acquired_on
    await session.flush()
    await _refresh_search_end_date(session, fund_id)


async def _refresh_search_end_date(session: AsyncSession, fund_id: UUID) -> None:
    """A fund's search ended with its first acquisition, so the date is the earliest known
    `acquired_on` among its companies (empty while none is known)."""
    search_fund = await session.scalar(
        select(SearchFund).where(SearchFund.organization_id == fund_id)
    )
    if search_fund is None:
        return
    search_fund.search_end_date = await session.scalar(
        select(func.min(Organization.acquired_on)).where(
            Organization.parent_organization_id == fund_id,
            Organization.organization_type == OrganizationType.OPERATING_COMPANY,
        )
    )


async def undo_acquisition(
    session: AsyncSession,
    company: Organization,
    actor_id: UUID | None = None,
    *,
    remove_ownership: bool = False,
) -> None:
    """Reverses a mistaken acquisition link.

    Everyone the acquisition itself promoted from Searcher to Operator (their Operator period is
    flagged `created_by_acquisition`) goes back to searching, with the usual correction record.
    Anyone who became an operator any other way — added afterwards, or independently of the
    fund — is left exactly as they are. The company is then unlinked from the fund, which returns to
    Searching if this was its only company.

    The fund's ownership stake is data someone entered by hand, so it is kept unless the caller
    asks (`remove_ownership`) for it to go too; a kept stake no longer describes an acquired
    company and can be removed from the fund's page later.
    """
    fund_id = company.parent_organization_id
    if fund_id is None:
        raise LifecycleError(
            f"{company.name} has not been acquired by a search fund.", status_code=409
        )
    fund = await session.get(Organization, fund_id)
    company_name = company.name

    moved_on = (
        await session.scalars(
            select(Person)
            .join(LifecyclePeriod, LifecyclePeriod.person_id == Person.id)
            .where(
                LifecyclePeriod.organization_id == company.id,
                LifecyclePeriod.stage == Stage.OPERATOR,
                LifecyclePeriod.created_by_acquisition.is_(True),
                LifecyclePeriod.is_current.is_(False),
            )
            .order_by(Person.last_name, Person.first_name)
        )
    ).all()
    if moved_on:
        names = ", ".join(_full_name(person) for person in moved_on)
        raise LifecycleError(
            f"{names} became an operator through this acquisition and has since left the role. "
            "Undo that stage change on their record first.",
            status_code=409,
        )

    first_reverted = None
    for person_id in await _current_operator_ids(session, company.id):
        person = await lock_person_for_lifecycle(session, person_id)
        if person is None or person.current_period is None:
            continue
        current = person.current_period
        if not current.created_by_acquisition:
            continue
        previous = next(
            (p for p in person.lifecycle_periods if p.sequence == current.sequence - 1), None
        )
        if (
            previous is None
            or previous.stage != Stage.SEARCHER
            or previous.organization_id != fund_id
        ):
            continue
        await undo_last_transition(session, person, actor_id)
        first_reverted = first_reverted or person

    await detach_operating_company(session, fund_id, company)
    if remove_ownership:
        await session.execute(
            delete(OwnershipRelationship).where(
                OwnershipRelationship.owner_organization_id == fund_id,
                OwnershipRelationship.owned_organization_id == company.id,
            )
        )
    if first_reverted is not None and fund is not None:
        await log_lifecycle_activity(
            session,
            first_reverted.id,
            [fund, company],
            f"Acquisition undone: {company_name} is no longer recorded as acquired by {fund.name}.",
            actor_id,
        )
    await _refresh_search_end_date(session, fund_id)


async def add_operator(
    session: AsyncSession,
    company: Organization,
    person_id: UUID,
    started_on: date | None,
    *,
    record_acquisition: bool = False,
    actor_id: UUID | None = None,
) -> None:
    """Makes an existing person an operator of `company`: the operator relationship, nothing more.

    The exception is a person who is currently a Searcher. Moving a searcher to Operator *is* their
    fund acquiring the company, which is a separate business event with its own effects (the fund
    becomes Acquired, its other searchers are promoted). That is never done as a side effect of
    adding an operator: it needs `record_acquisition=True`, the caller's explicit confirmation. A
    searcher whose fund already owns the company needs no acquisition and is simply promoted.
    """
    person = await lock_person_for_lifecycle(session, person_id)
    if person is None:
        raise LifecycleError("Person not found.", status_code=404)
    current = person.current_period
    if current is not None and current.stage == Stage.OPERATOR:
        where = "this company" if current.organization_id == company.id else "another company"
        raise LifecycleError(
            f"{_full_name(person)} is already an operator of {where}.", status_code=409
        )
    if (
        current is not None
        and current.stage == Stage.SEARCHER
        and company.parent_organization_id != current.organization_id
    ):
        fund_name = current.organization.name if current.organization else "their search fund"
        if company.parent_organization_id is not None:
            raise LifecycleError(
                f"{company.name} was acquired by a different search fund, so {_full_name(person)}"
                f" (a searcher at {fund_name}) cannot become its operator.",
                status_code=409,
            )
        if not record_acquisition:
            raise LifecycleError(
                f"{_full_name(person)} is a searcher at {fund_name}. Making them an operator of "
                f"{company.name} records {fund_name}'s acquisition of it, which needs an explicit "
                "Record Acquisition.",
                status_code=409,
            )
    await transition(
        session,
        person,
        Transition(
            stage=Stage.OPERATOR,
            organization_id=company.id,
            effective_on=started_on,
            date_unknown=started_on is None,
            actor_id=actor_id,
        ),
    )


async def exit_operating_company(
    session: AsyncSession,
    company: Organization,
    exited_on: date | None,
    *,
    end_operators: bool,
    end_board_seats: bool,
    actor_id: UUID | None = None,
) -> None:
    """Marks a company Exited as an event: status, the exit date (unknown stays empty), and
    optionally ending its current operators (they become Former Operators) and open board seats
    with the same date. Ending seats needs a date, because a seat with no end date is a current
    one."""
    if company.status == EXITED:
        raise LifecycleError(f"{company.name} has already exited.", status_code=409)
    if exited_on is not None:
        if exited_on > _today():
            raise LifecycleError(f"The exit date {exited_on} is in the future.")
        if company.acquired_on is not None and exited_on < company.acquired_on:
            raise LifecycleError(
                f"The exit date {exited_on} is before the company was acquired "
                f"({company.acquired_on})."
            )
    if end_board_seats and exited_on is None:
        raise LifecycleError("Enter the exit date to end board seats along with it.")

    company.status = EXITED
    company.exited_on = exited_on

    if end_operators:
        for person_id in await _current_operator_ids(session, company.id):
            person = await lock_person_for_lifecycle(session, person_id)
            if person is None:
                continue
            await transition(
                session,
                person,
                Transition(
                    stage=Stage.EXITED_OPERATOR,
                    organization_id=company.id,
                    effective_on=exited_on,
                    date_unknown=exited_on is None,
                    note=f"{company.name} exited.",
                    actor_id=actor_id,
                ),
            )

    if end_board_seats:
        seats = (
            await session.scalars(
                select(OrganizationRole)
                .where(
                    OrganizationRole.organization_id == company.id,
                    OrganizationRole.role_type == RoleType.BOARD_MEMBER,
                    OrganizationRole.ends_at.is_(None),
                )
                .options(joinedload(OrganizationRole.person))
            )
        ).all()
        for seat in seats:
            if seat.starts_at is not None and seat.starts_at > exited_on:
                raise LifecycleError(
                    f"{_full_name(seat.person)}'s board seat started on {seat.starts_at}, "
                    f"after the exit date {exited_on}."
                )
            seat.ends_at = exited_on
    await session.flush()


async def correct_exit_date(session: AsyncSession, company: Organization, exited_on: date) -> None:
    """Records (or corrects) the date a company exited.

    The date carries through to what the exit itself ended: an operator's closing operator period
    and opening Former Operator period, and board seats, when they held the old exit date. Anything
    that ended on another date, or with the date unknown, is left alone: an unknown date can't be
    told apart from someone who left on their own, and their dates can be set from their record.
    """
    if company.status != EXITED:
        raise LifecycleError(f"{company.name} has not exited.", status_code=409)
    if exited_on > _today():
        raise LifecycleError(f"The exit date {exited_on} is in the future.")
    if company.acquired_on is not None and exited_on < company.acquired_on:
        raise LifecycleError(
            f"The exit date {exited_on} is before the company was acquired ({company.acquired_on})."
        )

    previous_date = company.exited_on
    if previous_date is not None and exited_on != previous_date:
        operator_periods = (
            await session.scalars(
                select(LifecyclePeriod).where(
                    LifecyclePeriod.stage == Stage.OPERATOR,
                    LifecyclePeriod.organization_id == company.id,
                    LifecyclePeriod.ended_on == previous_date,
                )
            )
        ).all()
        for operator_period in operator_periods:
            person = await lock_person_for_lifecycle(session, operator_period.person_id)
            if person is None:
                continue
            exited_period = next(
                (p for p in person.lifecycle_periods if p.sequence == operator_period.sequence + 1),
                None,
            )
            if (
                exited_period is None
                or exited_period.stage != Stage.EXITED_OPERATOR
                or exited_period.organization_id != company.id
                or exited_period.started_on != previous_date
            ):
                continue
            if operator_period.started_on is not None and exited_on < operator_period.started_on:
                raise LifecycleError(
                    f"{_full_name(person)} began operating {company.name} on "
                    f"{operator_period.started_on}, after {exited_on}."
                )
            if exited_period.ended_on is not None and exited_on > exited_period.ended_on:
                raise LifecycleError(
                    f"{_full_name(person)} moved on from {company.name} on "
                    f"{exited_period.ended_on}, before {exited_on}."
                )
            operator_period.ended_on = exited_on
            exited_period.started_on = exited_on

        seats = (
            await session.scalars(
                select(OrganizationRole)
                .where(
                    OrganizationRole.organization_id == company.id,
                    OrganizationRole.role_type == RoleType.BOARD_MEMBER,
                    OrganizationRole.ends_at == previous_date,
                )
                .options(joinedload(OrganizationRole.person))
            )
        ).all()
        for seat in seats:
            if seat.starts_at is not None and seat.starts_at > exited_on:
                raise LifecycleError(
                    f"{_full_name(seat.person)}'s board seat started on {seat.starts_at}, "
                    f"after the exit date {exited_on}."
                )
            seat.ends_at = exited_on

    company.exited_on = exited_on
    await session.flush()


async def reactivate_operating_company(
    session: AsyncSession,
    company: Organization,
    *,
    restore_roles: bool = False,
    actor_id: UUID | None = None,
) -> None:
    """Puts an exited company back to Active and clears the exit date.

    With `restore_roles`, what the exit itself ended is reversed: operators whose Former Operator
    period is the one the exit created go back to Operator (the exit is removed from their history
    with the usual correction record), and board seats that ended on the exit date reopen. Anyone
    who had already left on their own, or has since moved on, is left as they are. Without it,
    ended roles keep their history and nothing is restored.
    """
    if company.status != EXITED:
        raise LifecycleError(f"{company.name} has not exited.", status_code=409)

    if restore_roles:
        matches_exit = LifecyclePeriod.note == f"{company.name} exited."
        if company.exited_on is not None:
            matches_exit = or_(matches_exit, LifecyclePeriod.started_on == company.exited_on)
        left_with_company = (
            await session.scalars(
                select(LifecyclePeriod.person_id).where(
                    LifecyclePeriod.is_current.is_(True),
                    LifecyclePeriod.stage == Stage.EXITED_OPERATOR,
                    LifecyclePeriod.organization_id == company.id,
                    matches_exit,
                )
            )
        ).all()
        for person_id in left_with_company:
            person = await lock_person_for_lifecycle(session, person_id)
            if person is None or person.current_period is None:
                continue
            current = person.current_period
            previous = next(
                (p for p in person.lifecycle_periods if p.sequence == current.sequence - 1), None
            )
            if (
                previous is None
                or previous.stage != Stage.OPERATOR
                or previous.organization_id != company.id
            ):
                continue
            await undo_last_transition(session, person, actor_id)

        if company.exited_on is not None:
            seats = (
                await session.scalars(
                    select(OrganizationRole).where(
                        OrganizationRole.organization_id == company.id,
                        OrganizationRole.role_type == RoleType.BOARD_MEMBER,
                        OrganizationRole.ends_at == company.exited_on,
                    )
                )
            ).all()
            for seat in seats:
                seat.ends_at = None

    company.status = ACTIVE
    company.exited_on = None
    await session.flush()


async def correct_operator_dates(
    session: AsyncSession,
    company: Organization,
    period_id: UUID,
    *,
    fields: set[str],
    started_on: date | None,
    ended_on: date | None,
) -> None:
    """Corrects the start and/or end of one stretch someone spent operating `company`.

    Only the fields named in `fields` change; `None` for one of them means "unknown". The stretch
    sits between two moves in the person's lifecycle, so the neighbouring period's matching date
    moves with it (the Searcher period that ended when this began, the Former Operator period that
    began when this ended) instead of leaving a gap or an overlap in their history.
    """
    period = await session.get(LifecyclePeriod, period_id)
    if period is None or period.stage != Stage.OPERATOR or period.organization_id != company.id:
        raise LifecycleError("That operator period was not found.", status_code=404)
    person = await lock_person_for_lifecycle(session, period.person_id)
    if person is None:
        raise LifecycleError("That operator period was not found.", status_code=404)
    name = _full_name(person)

    new_start = started_on if "started_on" in fields else period.started_on
    new_end = ended_on if "ended_on" in fields else period.ended_on
    for label, value in (("start", new_start), ("end", new_end)):
        if value is not None and value > _today():
            raise LifecycleError(f"The {label} date {value} is in the future.")
    if period.is_current and new_end is not None:
        raise LifecycleError(
            f"{name} is still an operator of {company.name}. Use End Role to end the stretch."
        )
    if new_start is not None and new_end is not None and new_end < new_start:
        raise LifecycleError(f"The end date {new_end} is before the start date {new_start}.")

    previous = next(
        (p for p in person.lifecycle_periods if p.sequence == period.sequence - 1), None
    )
    following = next(
        (p for p in person.lifecycle_periods if p.sequence == period.sequence + 1), None
    )
    if "started_on" in fields and previous is not None:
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
    if "ended_on" in fields and following is not None:
        if new_end is not None and following.ended_on is not None and following.ended_on < new_end:
            raise LifecycleError(
                f"{name}'s next stage ended on {following.ended_on}, before {new_end}."
            )
        if following.started_on == period.ended_on:
            following.started_on = new_end

    period.started_on = new_start
    period.ended_on = new_end
    await session.flush()


async def bulk_exit_operating_companies(
    session: AsyncSession,
    companies: list[Organization],
    exited_on: date | None,
    *,
    end_operators: bool,
    end_board_seats: bool,
    actor_id: UUID | None = None,
) -> None:
    """Marks several companies Exited with the same date. All or nothing: the first company that
    can't exit (already exited, a seat that started after the date, ...) stops the lot, and the
    caller rolls everything back."""
    for company in companies:
        try:
            await exit_operating_company(
                session,
                company,
                exited_on,
                end_operators=end_operators,
                end_board_seats=end_board_seats,
                actor_id=actor_id,
            )
        except LifecycleError as error:
            if len(companies) > 1 and company.name not in error.message:
                raise LifecycleError(
                    f"{company.name}: {error.message}", status_code=error.status_code
                ) from error
            raise


async def bulk_reactivate_operating_companies(
    session: AsyncSession,
    companies: list[Organization],
    *,
    restore_roles: bool,
    actor_id: UUID | None = None,
) -> None:
    """Puts several exited companies back to Active. All or nothing: the first company that can't
    be reactivated (it hasn't exited) stops the lot, and the caller rolls everything back."""
    for company in companies:
        try:
            await reactivate_operating_company(
                session, company, restore_roles=restore_roles, actor_id=actor_id
            )
        except LifecycleError as error:
            if len(companies) > 1 and company.name not in error.message:
                raise LifecycleError(
                    f"{company.name}: {error.message}", status_code=error.status_code
                ) from error
            raise
