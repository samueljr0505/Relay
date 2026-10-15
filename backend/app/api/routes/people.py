from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from app.db.session import get_db_session
from app.models import (
    DegreeType,
    LeadSource,
    LifecyclePeriod,
    Organization,
    OrganizationRole,
    Person,
    PersonEducation,
    PersonEmployment,
    PersonLifecycleStage,
    School,
    TeamMember,
)
from app.schemas.people import (
    LifecyclePeriodRead,
    PersonBulkDeleteRequest,
    PersonBulkDeleteResponse,
    PersonBulkLeadsRequest,
    PersonBulkLeadsResponse,
    PersonBulkLeadSourceRequest,
    PersonBulkLeadSourceResponse,
    PersonCreate,
    PersonListResponse,
    PersonRead,
    PersonRoleRead,
    PersonUpdate,
)
from app.services.details import (
    UNSET,
    UnknownTeamMemberError,
    set_education,
    set_lead_source,
    set_leads,
)
from app.services.lifecycle import (
    InitialLifecycle,
    LifecycleError,
    build_initial_periods,
    lock_person_for_lifecycle,
    update_current_prospect_score,
)

router = APIRouter(prefix="/people", tags=["people"])

# Every list query joins each person to their single current period, so stage filters, sorts,
# and tab counts read one indexed row per person.
CurrentPeriod = aliased(LifecyclePeriod, name="current_period")
CURRENT_PERIOD_JOIN = and_(CurrentPeriod.person_id == Person.id, CurrentPeriod.is_current)

SORT_COLUMNS = {
    "name": (Person.first_name, Person.last_name),
    "email": (Person.email,),
    "country": (Person.country,),
    "prospect_score": (CurrentPeriod.prospect_score,),
    # A native enum sorts in declaration order: prospect, searcher, operator, exited.
    "lifecycle_stage": (CurrentPeriod.stage,),
    # A computed column (max interaction date), so this sorts directly off it — no extra join.
    "last_contact_at": (Person.last_contact_at,),
}
PersonSort = Literal[
    "newest",
    "oldest",
    "name_asc",
    "name_desc",
    "email_asc",
    "email_desc",
    "country_asc",
    "country_desc",
    "prospect_score_asc",
    "prospect_score_desc",
    "lifecycle_stage_asc",
    "lifecycle_stage_desc",
    "last_contact_at_asc",
    "last_contact_at_desc",
]

PERSON_LOAD_OPTIONS = (
    selectinload(Person.roles).joinedload(OrganizationRole.organization),
    selectinload(Person.lifecycle_periods).joinedload(LifecyclePeriod.organization),
    selectinload(Person.lifecycle_periods).joinedload(LifecyclePeriod.created_by),
)


def build_ordering(sort: PersonSort):
    if sort == "newest":
        return [Person.created_at.desc(), Person.id.desc()]
    if sort == "oldest":
        return [Person.created_at.asc(), Person.id.asc()]
    column_key, _, direction = sort.rpartition("_")
    columns = SORT_COLUMNS[column_key]
    tie_breaker = Person.id.desc() if direction == "desc" else Person.id.asc()
    return [
        column.desc().nulls_last() if direction == "desc" else column.asc().nulls_last()
        for column in columns
    ] + [tie_breaker]


async def get_person_or_404(person_id: UUID, session: AsyncSession) -> Person:
    query = (
        select(Person)
        .where(Person.id == person_id)
        .options(*PERSON_LOAD_OPTIONS)
        # A transition earlier in this session may have changed the periods already loaded.
        .execution_options(populate_existing=True)
    )
    person = await session.scalar(query)
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    return person


def serialize_period(period: LifecyclePeriod) -> LifecyclePeriodRead:
    return LifecyclePeriodRead(
        id=period.id,
        sequence=period.sequence,
        stage=period.stage,
        organization_id=period.organization_id,
        organization_name=period.organization.name if period.organization else None,
        organization_industry=period.organization.industry if period.organization else None,
        prospect_score=period.prospect_score,
        started_on=period.started_on,
        ended_on=period.ended_on,
        is_current=period.is_current,
        note=period.note,
        created_at=period.created_at,
        created_by_name=period.created_by.name if period.created_by else None,
    )


def serialize_person(person: Person) -> PersonRead:
    current = person.current_period
    return PersonRead(
        id=person.id,
        first_name=person.first_name,
        last_name=person.last_name,
        email=person.email,
        phone=person.phone,
        linkedin_url=person.linkedin_url,
        mba_school=person.mba_school,
        undergrad_school=person.undergrad_school,
        graduation_year=person.graduation_year,
        country=person.country,
        lifecycle_stage=current.stage if current else None,
        prospect_score=current.prospect_score if current else None,
        lead_source=person.lead_source,
        leads=person.lead_names,
        backed_by_home_firm=person.backed_by_home_firm,
        last_contact_at=person.last_contact_at,
        created_at=person.created_at,
        updated_at=person.updated_at,
        roles=[
            PersonRoleRead(
                id=role.id,
                organization_id=role.organization_id,
                organization_name=role.organization.name,
                role_type=role.role_type,
                title=role.title,
                starts_at=role.starts_at,
                ends_at=role.ends_at,
            )
            for role in person.roles
        ],
        lifecycle=[serialize_period(period) for period in person.lifecycle_periods],
    )


def lifecycle_http_error(error: LifecycleError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.message)


# Flat fields the API accepts that are stored in child tables rather than on `people`.
DETAIL_FIELDS = {
    "mba_school",
    "undergrad_school",
    "graduation_year",
    "lead_source",
    "leads",
}


async def apply_details(
    session: AsyncSession,
    person: Person,
    *,
    mba_school=UNSET,
    undergrad_school=UNSET,
    graduation_year=UNSET,
    lead_source=UNSET,
    leads=UNSET,
) -> None:
    """Writes the flat detail fields into their lookup and child tables."""
    if mba_school is not UNSET or graduation_year is not UNSET:
        await set_education(
            session, person, DegreeType.MBA, school=mba_school, graduation_year=graduation_year
        )
    if undergrad_school is not UNSET:
        await set_education(session, person, DegreeType.UNDERGRAD, school=undergrad_school)
    if lead_source is not UNSET:
        await set_lead_source(session, person, lead_source)
    if leads is not UNSET:
        await set_leads(session, person, leads)


async def validate_role_organizations(role_inputs: list[dict], session: AsyncSession) -> None:
    organization_ids = {role["organization_id"] for role in role_inputs}
    if not organization_ids:
        return
    result = await session.scalars(
        select(Organization.id).where(Organization.id.in_(organization_ids))
    )
    # organization_ids holds JSON-mode strings; str() the returned UUID objects so the set diff is apples-to-apples.
    existing_ids = {str(value) for value in result.all()}
    missing_ids = organization_ids - existing_ids
    if missing_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"organization_ids": [str(value) for value in sorted(missing_ids, key=str)]},
        )


@router.post("", response_model=PersonRead, status_code=status.HTTP_201_CREATED)
async def create_person(
    payload: PersonCreate, session: AsyncSession = Depends(get_db_session)
) -> PersonRead:
    person_data = payload.model_dump(exclude=DETAIL_FIELDS | {"roles", "lifecycle"}, mode="json")
    role_data = [role.model_dump(mode="json") for role in payload.roles]
    await validate_role_organizations(role_data, session)
    try:
        periods = await build_initial_periods(
            session,
            InitialLifecycle(
                stage=payload.lifecycle.stage,
                organization_id=payload.lifecycle.organization_id,
                search_fund_id=payload.lifecycle.search_fund_id,
                prospect_score=payload.lifecycle.prospect_score,
                started_on=payload.lifecycle.started_on,
            ),
        )
    except LifecycleError as error:
        raise lifecycle_http_error(error) from error

    person = Person(**person_data)
    person.roles = [OrganizationRole(**role) for role in role_data]
    person.lifecycle_periods = periods
    # Fill in the child rows while the person is still transient: the lookups below run queries,
    # and a query would flush a half-built person, after which async collections cannot load.
    try:
        await apply_details(
            session,
            person,
            mba_school=payload.mba_school,
            undergrad_school=payload.undergrad_school,
            graduation_year=payload.graduation_year,
            lead_source=payload.lead_source,
            leads=payload.leads,
        )
    except UnknownTeamMemberError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)
        ) from error
    session.add(person)
    await session.commit()
    return serialize_person(await get_person_or_404(person.id, session))


@router.get("", response_model=PersonListResponse)
async def list_people(
    q: str | None = Query(default=None, max_length=120),
    lifecycle_stage: PersonLifecycleStage | None = None,
    missing_dates: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    sort: PersonSort = "newest",
    session: AsyncSession = Depends(get_db_session),
) -> PersonListResponse:
    filters = []
    if q and q.strip():
        search = f"%{q.strip()}%"
        filters.append(
            or_(
                Person.first_name.ilike(search),
                Person.last_name.ilike(search),
                # "First Last" as one query matches neither column alone.
                func.concat(Person.first_name, " ", Person.last_name).ilike(search),
                Person.email.ilike(search),
                Person.education.any(
                    and_(
                        PersonEducation.degree_type == DegreeType.MBA,
                        PersonEducation.school.has(School.name.ilike(search)),
                    )
                ),
                Person.education.any(
                    and_(
                        PersonEducation.degree_type == DegreeType.UNDERGRAD,
                        PersonEducation.school.has(School.name.ilike(search)),
                    )
                ),
                Person.country.ilike(search),
                # The Lead(s) and Lead Source columns are searchable by what they show.
                Person.leads.any(TeamMember.name.ilike(search)),
                Person.lead_source_ref.has(LeadSource.name.ilike(search)),
                # The search fund or operating company from any lifecycle period (searcher/operator).
                Person.lifecycle_periods.any(
                    LifecyclePeriod.organization.has(Organization.name.ilike(search))
                ),
                # A job outside the ETA lifecycle, e.g. "McKinsey".
                Person.employment.any(PersonEmployment.employer_name.ilike(search)),
            )
        )
    if missing_dates:
        # A stage that ended on an unknown date, or a Searcher/Operator/Former Operator stage that
        # began on one. A Prospect period never has a start date, by design, so that alone doesn't count.
        filters.append(
            Person.lifecycle_periods.any(
                or_(
                    and_(
                        LifecyclePeriod.is_current.is_(False),
                        LifecyclePeriod.ended_on.is_(None),
                    ),
                    and_(
                        LifecyclePeriod.stage != PersonLifecycleStage.PROSPECT,
                        LifecyclePeriod.started_on.is_(None),
                    ),
                )
            )
        )
    facet_filters = list(filters)
    if lifecycle_stage:
        filters.append(CurrentPeriod.stage == lifecycle_stage)

    # Outer join so a person missing a current period (only possible via hand-edited data)
    # still appears in "All" instead of silently disappearing.
    people_with_stage = select(Person).outerjoin(CurrentPeriod, CURRENT_PERIOD_JOIN)

    total = (
        await session.scalar(
            select(func.count())
            .select_from(Person)
            .outerjoin(CurrentPeriod, CURRENT_PERIOD_JOIN)
            .where(*filters)
        )
        or 0
    )
    lifecycle_rows = await session.execute(
        select(CurrentPeriod.stage, func.count(Person.id))
        .select_from(Person)
        .join(CurrentPeriod, CURRENT_PERIOD_JOIN)
        .where(*facet_filters)
        .group_by(CurrentPeriod.stage)
    )
    lifecycle_counts = {stage.value: count for stage, count in lifecycle_rows.all()}
    query = (
        people_with_stage.where(*filters)
        .options(*PERSON_LOAD_OPTIONS)
        .order_by(*build_ordering(sort))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    people = list((await session.scalars(query)).all())
    return PersonListResponse(
        items=[serialize_person(person) for person in people],
        total=total,
        lifecycle_counts=lifecycle_counts,
        page=page,
        page_size=page_size,
        has_next=page * page_size < total,
    )


@router.delete("/bulk", response_model=PersonBulkDeleteResponse)
async def bulk_delete_people(
    payload: PersonBulkDeleteRequest,
    session: AsyncSession = Depends(get_db_session),
) -> PersonBulkDeleteResponse:
    people = list(
        (await session.scalars(select(Person.id).where(Person.id.in_(payload.person_ids)))).all()
    )
    if not people:
        return PersonBulkDeleteResponse(deleted_count=0)

    await session.execute(delete(OrganizationRole).where(OrganizationRole.person_id.in_(people)))
    # Lifecycle periods go with the person via ON DELETE CASCADE.
    await session.execute(delete(Person).where(Person.id.in_(people)))
    await session.commit()
    return PersonBulkDeleteResponse(deleted_count=len(people))


@router.patch("/bulk", response_model=PersonBulkLeadsResponse)
async def bulk_add_people_leads(
    payload: PersonBulkLeadsRequest,
    session: AsyncSession = Depends(get_db_session),
) -> PersonBulkLeadsResponse:
    """Adds leads to every listed person, keeping the leads they already have. All or nothing."""
    ids = set(payload.person_ids)
    people = list(
        (
            await session.scalars(
                select(Person)
                .where(Person.id.in_(ids))
                .options(selectinload(Person.leads))
                .with_for_update(of=Person)
            )
        ).all()
    )
    if len(people) != len(ids):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    try:
        for person in people:
            await set_leads(
                session, person, [*(lead.name for lead in person.leads), *payload.add_leads]
            )
    except UnknownTeamMemberError as error:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)
        ) from error
    await session.commit()
    return PersonBulkLeadsResponse(updated_count=len(people))


@router.patch("/bulk/lead-source", response_model=PersonBulkLeadSourceResponse)
async def bulk_set_people_lead_source(
    payload: PersonBulkLeadSourceRequest,
    session: AsyncSession = Depends(get_db_session),
) -> PersonBulkLeadSourceResponse:
    """Sets the lead source of every listed person, or clears it. All or nothing."""
    ids = set(payload.person_ids)
    people = list(
        (
            await session.scalars(
                select(Person).where(Person.id.in_(ids)).with_for_update(of=Person)
            )
        ).all()
    )
    if len(people) != len(ids):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    for person in people:
        await set_lead_source(session, person, payload.lead_source)
    await session.commit()
    return PersonBulkLeadSourceResponse(updated_count=len(people))


@router.get("/{person_id}", response_model=PersonRead)
async def read_person(
    person_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> PersonRead:
    return serialize_person(await get_person_or_404(person_id, session))


@router.patch("/{person_id}", response_model=PersonRead)
async def update_person(
    person_id: UUID,
    payload: PersonUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> PersonRead:
    changes = payload.model_dump(exclude_unset=True, mode="json")
    detail_changes = {field: changes.pop(field) for field in DETAIL_FIELDS if field in changes}
    prospect_score_changed = "prospect_score" in changes
    prospect_score = changes.pop("prospect_score", None)

    person = (
        await lock_person_for_lifecycle(session, person_id)
        if prospect_score_changed
        else await get_person_or_404(person_id, session)
    )
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    for field, value in changes.items():
        setattr(person, field, value)
    if detail_changes:
        try:
            await apply_details(session, person, **detail_changes)
        except UnknownTeamMemberError as error:
            await session.rollback()
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(error)
            ) from error
    if prospect_score_changed:
        try:
            update_current_prospect_score(person, prospect_score)
        except LifecycleError as error:
            await session.rollback()
            raise lifecycle_http_error(error) from error
    await session.commit()
    return serialize_person(await get_person_or_404(person.id, session))


@router.delete("/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_person(person_id: UUID, session: AsyncSession = Depends(get_db_session)) -> None:
    person = await get_person_or_404(person_id, session)
    await session.execute(delete(OrganizationRole).where(OrganizationRole.person_id == person.id))
    await session.delete(person)
    await session.commit()
