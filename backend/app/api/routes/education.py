"""Education: a person's degrees. Each degree is its own repeatable record, though a person can
currently only have one MBA and one Undergrad on file (unlimited "other" degrees) — see the
partial unique index on `person_education`."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.db.session import get_db_session
from app.models import Person, PersonEducation, School
from app.schemas.people_details import EducationCreate, EducationRead, EducationUpdate
from app.services.details import get_or_create_by_name

router = APIRouter(tags=["education"])


def serialize_education(row: PersonEducation) -> EducationRead:
    return EducationRead(
        id=row.id,
        person_id=row.person_id,
        degree_type=row.degree_type,
        school_name=row.school.name if row.school else None,
        graduation_year=row.graduation_year,
    )


async def require_person(person_id: UUID, session: AsyncSession) -> None:
    if await session.scalar(select(Person.id).where(Person.id == person_id)) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")


async def load_education(education_id: UUID, session: AsyncSession) -> PersonEducation | None:
    return await session.scalar(
        select(PersonEducation)
        .where(PersonEducation.id == education_id)
        .options(joinedload(PersonEducation.school))
        .execution_options(populate_existing=True)
    )


@router.get("/people/{person_id}/education", response_model=list[EducationRead])
async def list_education(
    person_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[EducationRead]:
    await require_person(person_id, session)
    result = await session.scalars(
        select(PersonEducation)
        .where(PersonEducation.person_id == person_id)
        .options(joinedload(PersonEducation.school))
        .order_by(
            PersonEducation.graduation_year.desc().nulls_last(), PersonEducation.created_at.desc()
        )
    )
    return [serialize_education(row) for row in result.all()]


@router.post(
    "/people/{person_id}/education",
    response_model=EducationRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_education(
    person_id: UUID, payload: EducationCreate, session: AsyncSession = Depends(get_db_session)
) -> EducationRead:
    await require_person(person_id, session)
    school = await get_or_create_by_name(session, School, payload.school)
    row = PersonEducation(
        person_id=person_id,
        degree_type=payload.degree_type,
        school_id=school.id,
        graduation_year=payload.graduation_year,
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This person already has {payload.degree_type.value} education on file; edit or delete the existing record instead.",
        ) from error
    loaded = await load_education(row.id, session)
    assert loaded is not None
    return serialize_education(loaded)


@router.patch("/education/{education_id}", response_model=EducationRead)
async def update_education(
    education_id: UUID, payload: EducationUpdate, session: AsyncSession = Depends(get_db_session)
) -> EducationRead:
    row = await load_education(education_id, session)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Education record not found"
        )
    changes = payload.model_dump(exclude_unset=True)
    if "school" in changes:
        school_name = changes.pop("school")
        row.school = (
            await get_or_create_by_name(session, School, school_name) if school_name else None
        )
    for field, value in changes.items():
        setattr(row, field, value)
    await session.commit()
    loaded = await load_education(education_id, session)
    assert loaded is not None
    return serialize_education(loaded)


@router.delete("/education/{education_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_education(
    education_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    row = await session.get(PersonEducation, education_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Education record not found"
        )
    await session.delete(row)
    await session.commit()
