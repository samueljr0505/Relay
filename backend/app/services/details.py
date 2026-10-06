"""Writes for the child and lookup tables behind a person, organization or search fund.

The API keeps its flat shape (`mba_school`, `endurance_leads`, `industry`, ...). These helpers turn
those plain values into rows in the lookup tables, so each school, lead source and industry is
stored once and spelled one way. None of them commit.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    DegreeType,
    Industry,
    LeadSource,
    Organization,
    Person,
    PersonEducation,
    School,
    SearchFund,
    SearchFundCriteria,
    SearchFundTargetGeography,
    TeamMember,
)

# Marks "not provided", so an update can tell "leave it alone" apart from "clear it".
UNSET: Any = object()


class UnknownTeamMemberError(Exception):
    def __init__(self, names: list[str]) -> None:
        super().__init__(f"Unknown Endurance lead: {', '.join(names)}")
        self.names = names


class InvalidRangeError(Exception):
    """A min/max pair was given with min greater than max."""


def _clean(name: str | None) -> str | None:
    cleaned = " ".join(name.split()) if name else ""
    return cleaned or None


async def get_or_create_by_name[T: (School, LeadSource, Industry)](
    session: AsyncSession, model: type[T], name: str
) -> T:
    """The row with this name, ignoring case and extra spaces; created if it does not exist."""
    cleaned = _clean(name)
    if cleaned is None:
        raise ValueError("A name is required.")
    row = await session.scalar(select(model).where(func.lower(model.name) == cleaned.lower()))
    if row is None:
        row = model(name=cleaned)
        session.add(row)
        await session.flush()
    return row


async def set_education(
    session: AsyncSession,
    person: Person,
    degree_type: DegreeType,
    *,
    school: str | None = UNSET,
    graduation_year: int | None = UNSET,
) -> None:
    """Sets one degree's school and/or year. Requires `person.education` to be loaded."""
    row = person.education_for(degree_type)
    if row is None:
        if _clean(school if school is not UNSET else None) is None and (
            graduation_year is UNSET or graduation_year is None
        ):
            return
        row = PersonEducation(degree_type=degree_type)
        person.education.append(row)
    if school is not UNSET:
        cleaned = _clean(school)
        row.school = await get_or_create_by_name(session, School, cleaned) if cleaned else None
    if graduation_year is not UNSET:
        row.graduation_year = graduation_year
    if row.school is None and row.graduation_year is None:
        person.education.remove(row)


async def set_lead_source(session: AsyncSession, person: Person, name: str | None) -> None:
    cleaned = _clean(name)
    person.lead_source_ref = (
        await get_or_create_by_name(session, LeadSource, cleaned) if cleaned else None
    )


async def set_leads(session: AsyncSession, person: Person, names: list[str] | None) -> None:
    """Replaces the person's Endurance leads. Leads must already be team members."""
    wanted = {_clean(name).lower(): _clean(name) for name in names or [] if _clean(name)}
    if not wanted:
        person.leads = []
        return
    members = (
        await session.scalars(select(TeamMember).where(func.lower(TeamMember.name).in_(wanted)))
    ).all()
    missing = [wanted[key] for key in wanted if key not in {m.name.lower() for m in members}]
    if missing:
        raise UnknownTeamMemberError(missing)
    person.leads = sorted(members, key=lambda member: member.name)


async def set_organization_industry(
    session: AsyncSession, organization: Organization, name: str | None
) -> None:
    cleaned = _clean(name)
    organization.industry_ref = (
        await get_or_create_by_name(session, Industry, cleaned) if cleaned else None
    )


async def set_search_fund_targets(
    session: AsyncSession,
    search_fund: SearchFund,
    *,
    industries: list[str] | None = UNSET,
    geographies: list[str] | None = UNSET,
    revenue_min: Decimal | None = UNSET,
    revenue_max: Decimal | None = UNSET,
    ebitda_min: Decimal | None = UNSET,
    ebitda_max: Decimal | None = UNSET,
) -> None:
    """Sets what a search fund is looking to buy. Anything left as UNSET is not touched."""
    if industries is not UNSET:
        names = {_clean(name).lower(): _clean(name) for name in industries or [] if _clean(name)}
        search_fund.industries = [
            await get_or_create_by_name(session, Industry, name) for name in names.values()
        ]
    if geographies is not UNSET:
        wanted = {_clean(name).lower(): _clean(name) for name in geographies or [] if _clean(name)}
        kept = [row for row in search_fund.geographies if row.name.lower() in wanted]
        present = {row.name.lower() for row in kept}
        search_fund.geographies = kept + [
            SearchFundTargetGeography(name=name)
            for key, name in wanted.items()
            if key not in present
        ]

    ranges = {
        "revenue_min": revenue_min,
        "revenue_max": revenue_max,
        "ebitda_min": ebitda_min,
        "ebitda_max": ebitda_max,
    }
    provided = {column: value for column, value in ranges.items() if value is not UNSET}
    if not provided:
        return
    criteria = search_fund.criteria
    if criteria is None:
        criteria = SearchFundCriteria()
        search_fund.criteria = criteria
    for column, value in provided.items():
        setattr(criteria, column, value)
    # Checked against the resulting state, not just what was provided, so patching only one side
    # of an existing range still catches an inversion.
    if (
        criteria.revenue_min is not None
        and criteria.revenue_max is not None
        and criteria.revenue_min > criteria.revenue_max
    ):
        raise InvalidRangeError("Target Revenue Min cannot be greater than Target Revenue Max.")
    if (
        criteria.ebitda_min is not None
        and criteria.ebitda_max is not None
        and criteria.ebitda_min > criteria.ebitda_max
    ):
        raise InvalidRangeError("Target EBITDA Min cannot be greater than Target EBITDA Max.")
    if all(getattr(criteria, column) is None for column in ranges):
        search_fund.criteria = None
