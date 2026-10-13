"""A single timeline of what happened to an operating company, projected from the records that
hold each fact (the acquisition link, lifecycle periods, board roles, ownership stakes,
investments). Nothing is stored here, so it can't drift from those records, and a fact that was
never recorded simply isn't on it. An event whose date is unknown is kept, listed after the dated
ones, rather than being given a made-up date."""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Investment,
    LifecyclePeriod,
    Organization,
    OrganizationRole,
    OwnershipRelationship,
    Person,
    RoleType,
)
from app.models import PersonLifecycleStage as Stage
from app.schemas.operating_companies import TimelineEventRead

# When two events share a day, the order they would have happened in.
_KIND_ORDER = (
    "acquired",
    "ownership_started",
    "investment",
    "operator_started",
    "board_started",
    "board_ended",
    "operator_ended",
    "ownership_ended",
    "exited",
)


def _money(value: Decimal | None) -> str | None:
    return None if value is None else f"${value:,.0f}"


def _percent(value: Decimal | None) -> str | None:
    return None if value is None else f"{value.normalize():f}%"


async def build_company_timeline(
    session: AsyncSession, company: Organization
) -> list[TimelineEventRead]:
    events: list[TimelineEventRead] = []

    if company.parent_organization_id is not None:
        fund = await session.get(Organization, company.parent_organization_id)
        events.append(
            TimelineEventRead(
                kind="acquired",
                occurred_on=company.acquired_on,
                title=f"Acquired by {fund.name}" if fund else "Acquired",
                detail=None,
                organization_id=company.parent_organization_id,
            )
        )
    if company.status == "exited":
        events.append(
            TimelineEventRead(
                kind="exited", occurred_on=company.exited_on, title="Exited", detail=None
            )
        )

    operator_rows = await session.execute(
        select(LifecyclePeriod, Person)
        .join(Person, Person.id == LifecyclePeriod.person_id)
        .where(
            LifecyclePeriod.stage == Stage.OPERATOR, LifecyclePeriod.organization_id == company.id
        )
    )
    for period, person in operator_rows.all():
        name = f"{person.first_name} {person.last_name}"
        events.append(
            TimelineEventRead(
                kind="operator_started",
                occurred_on=period.started_on,
                title=f"{name} became an operator",
                detail=None,
                person_id=person.id,
            )
        )
        if not period.is_current:
            events.append(
                TimelineEventRead(
                    kind="operator_ended",
                    occurred_on=period.ended_on,
                    title=f"{name} stopped operating",
                    detail=None,
                    person_id=person.id,
                )
            )

    seat_rows = await session.execute(
        select(OrganizationRole, Person)
        .join(Person, Person.id == OrganizationRole.person_id)
        .where(
            OrganizationRole.organization_id == company.id,
            OrganizationRole.role_type == RoleType.BOARD_MEMBER,
        )
    )
    for seat, person in seat_rows.all():
        name = f"{person.first_name} {person.last_name}"
        events.append(
            TimelineEventRead(
                kind="board_started",
                occurred_on=seat.starts_at,
                title=f"{name} joined the board",
                detail=seat.title,
                person_id=person.id,
            )
        )
        if seat.ends_at is not None:
            events.append(
                TimelineEventRead(
                    kind="board_ended",
                    occurred_on=seat.ends_at,
                    title=f"{name} left the board",
                    detail=seat.title,
                    person_id=person.id,
                )
            )

    stake_rows = await session.execute(
        select(OwnershipRelationship, Organization)
        .join(Organization, Organization.id == OwnershipRelationship.owner_organization_id)
        .where(OwnershipRelationship.owned_organization_id == company.id)
    )
    for stake, owner in stake_rows.all():
        percent = _percent(stake.ownership_percentage)
        events.append(
            TimelineEventRead(
                kind="ownership_started",
                occurred_on=stake.effective_from,
                title=f"{owner.name} ownership recorded",
                detail=percent,
                organization_id=owner.id,
            )
        )
        if stake.effective_to is not None:
            events.append(
                TimelineEventRead(
                    kind="ownership_ended",
                    occurred_on=stake.effective_to,
                    title=f"{owner.name} ownership ended",
                    detail=percent,
                    organization_id=owner.id,
                )
            )

    investment_rows = await session.execute(
        select(Investment, Organization)
        .join(Organization, Organization.id == Investment.investor_organization_id)
        .where(Investment.recipient_organization_id == company.id)
    )
    for investment, investor in investment_rows.all():
        detail = ", ".join(
            part
            for part in (
                _money(investment.amount),
                _percent(investment.ownership_percentage),
            )
            if part
        )
        events.append(
            TimelineEventRead(
                kind="investment",
                occurred_on=investment.invested_at,
                title=f"{investor.name} invested",
                detail=detail or None,
                organization_id=investor.id,
            )
        )

    # Newest first; anything undated after everything dated. Within a day, later steps first.
    events.sort(
        key=lambda event: (
            event.occurred_on is None,
            -(event.occurred_on.toordinal() if event.occurred_on else 0),
            -_KIND_ORDER.index(event.kind),
            event.title,
        )
    )
    return events
