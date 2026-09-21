from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from typing import Literal
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.db.session import get_db_session
from app.models import Organization, OrganizationRole, Person, RoleType
from app.schemas.people import (
    PersonCreate,
    PersonBulkDeleteRequest,
    PersonBulkDeleteResponse,
    PersonListResponse,
    PersonRead,
    PersonRoleRead,
    PersonUpdate,
)

router = APIRouter(prefix="/people", tags=["people"])

SORT_COLUMNS = {
    "name": (Person.first_name, Person.last_name),
    "email": (Person.email,),
    "country": (Person.country,),
    "prospect_score": (Person.prospect_score,),
    "lifecycle_stage": (Person.lifecycle_stage,),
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
]


def build_ordering(sort: PersonSort):
    if sort == "newest":
        return [Person.created_at.desc(), Person.id.desc()]
    if sort == "oldest":
        return [Person.created_at.asc(), Person.id.asc()]
    column_key, _, direction = sort.rpartition("_")
    columns = SORT_COLUMNS[column_key]
    tie_breaker = Person.id.desc() if direction == "desc" else Person.id.asc()
    return [column.desc() if direction == "desc" else column.asc() for column in columns] + [tie_breaker]


async def get_person_or_404(person_id: UUID, session: AsyncSession) -> Person:
    query = (
        select(Person)
        .where(Person.id == person_id)
        .options(selectinload(Person.roles).joinedload(OrganizationRole.organization))
    )
    person = await session.scalar(query)
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    return person


def serialize_person(person: Person) -> PersonRead:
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
        lifecycle_stage=person.lifecycle_stage,
        prospect_score=person.prospect_score,
        lead_source=person.lead_source,
        endurance_leads=person.endurance_leads,
        endurance_backed=person.endurance_backed,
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
    )


async def validate_role_organizations(
    role_inputs: list[dict], session: AsyncSession
) -> None:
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
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"organization_ids": [str(value) for value in sorted(missing_ids, key=str)]},
        )


@router.post("", response_model=PersonRead, status_code=status.HTTP_201_CREATED)
async def create_person(
    payload: PersonCreate, session: AsyncSession = Depends(get_db_session)
) -> PersonRead:
    person_data = payload.model_dump(exclude={"roles"}, mode="json")
    role_data = [role.model_dump(mode="json") for role in payload.roles]
    await validate_role_organizations(role_data, session)

    person = Person(**person_data)
    person.roles = [OrganizationRole(**role) for role in role_data]
    session.add(person)
    await session.commit()
    return serialize_person(await get_person_or_404(person.id, session))


@router.get("", response_model=PersonListResponse)
async def list_people(
    q: str | None = Query(default=None, max_length=120),
    lifecycle_stage: str | None = Query(default=None, max_length=50),
    role_type: RoleType | None = None,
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
                Person.email.ilike(search),
                Person.mba_school.ilike(search),
                Person.country.ilike(search),
            )
        )
    facet_filters = list(filters)
    if lifecycle_stage:
        filters.append(Person.lifecycle_stage == lifecycle_stage)
    if role_type:
        filters.append(Person.roles.any(OrganizationRole.role_type == role_type))

    total = await session.scalar(select(func.count()).select_from(Person).where(*filters)) or 0
    lifecycle_rows = await session.execute(
        select(Person.lifecycle_stage, func.count(Person.id))
        .where(*facet_filters)
        .group_by(Person.lifecycle_stage)
    )
    lifecycle_counts = {stage: count for stage, count in lifecycle_rows.all()}
    query = (
        select(Person)
        .where(*filters)
        .options(selectinload(Person.roles).joinedload(OrganizationRole.organization))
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
        (
            await session.scalars(
                select(Person.id).where(Person.id.in_(payload.person_ids))
            )
        ).all()
    )
    if not people:
        return PersonBulkDeleteResponse(deleted_count=0)

    await session.execute(
        delete(OrganizationRole).where(OrganizationRole.person_id.in_(people))
    )
    await session.execute(delete(Person).where(Person.id.in_(people)))
    await session.commit()
    return PersonBulkDeleteResponse(deleted_count=len(people))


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
    person = await get_person_or_404(person_id, session)
    for field, value in payload.model_dump(exclude_unset=True, mode="json").items():
        setattr(person, field, value)
    await session.commit()
    return serialize_person(await get_person_or_404(person.id, session))


@router.delete("/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_person(
    person_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    person = await get_person_or_404(person_id, session)
    await session.execute(delete(OrganizationRole).where(OrganizationRole.person_id == person.id))
    await session.delete(person)
    await session.commit()





