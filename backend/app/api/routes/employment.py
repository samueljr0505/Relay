"""Employment history: a person's jobs outside the ETA lifecycle."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.models import Organization, Person, PersonEmployment
from app.schemas.people_details import EmploymentCreate, EmploymentRead, EmploymentUpdate

router = APIRouter(tags=["employment"])


def serialize_employment(job: PersonEmployment) -> EmploymentRead:
    return EmploymentRead(
        id=job.id,
        person_id=job.person_id,
        organization_id=job.organization_id,
        employer_name=job.employer_name,
        title=job.title,
        starts_on=job.starts_on,
        ends_on=job.ends_on,
    )


async def require_person(person_id: UUID, session: AsyncSession) -> None:
    if await session.scalar(select(Person.id).where(Person.id == person_id)) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")


@router.get("/people/{person_id}/employment", response_model=list[EmploymentRead])
async def list_employment(
    person_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> list[EmploymentRead]:
    await require_person(person_id, session)
    result = await session.scalars(
        select(PersonEmployment)
        .where(PersonEmployment.person_id == person_id)
        .order_by(
            PersonEmployment.starts_on.desc().nulls_last(), PersonEmployment.created_at.desc()
        )
    )
    return [serialize_employment(job) for job in result.all()]


@router.post(
    "/people/{person_id}/employment",
    response_model=EmploymentRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_employment(
    person_id: UUID, payload: EmploymentCreate, session: AsyncSession = Depends(get_db_session)
) -> EmploymentRead:
    await require_person(person_id, session)
    employer_name = payload.employer_name
    if payload.organization_id is not None:
        organization = await session.get(Organization, payload.organization_id)
        if organization is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="organization_id not found.",
            )
        employer_name = employer_name or organization.name
    job = PersonEmployment(
        person_id=person_id,
        organization_id=payload.organization_id,
        employer_name=employer_name,
        title=payload.title,
        starts_on=payload.starts_on,
        ends_on=payload.ends_on,
    )
    session.add(job)
    await session.commit()
    await session.refresh(job)
    return serialize_employment(job)


@router.patch("/employment/{employment_id}", response_model=EmploymentRead)
async def update_employment(
    employment_id: UUID, payload: EmploymentUpdate, session: AsyncSession = Depends(get_db_session)
) -> EmploymentRead:
    job = await session.get(PersonEmployment, employment_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employment not found")
    changes = payload.model_dump(exclude_unset=True)
    if "organization_id" in changes and changes["organization_id"] is not None:
        if await session.get(Organization, changes["organization_id"]) is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="organization_id not found.",
            )
    starts_on = changes.get("starts_on", job.starts_on)
    ends_on = changes.get("ends_on", job.ends_on)
    if starts_on and ends_on and ends_on < starts_on:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="ends_on cannot be before starts_on.",
        )
    for field, value in changes.items():
        setattr(job, field, value)
    await session.commit()
    await session.refresh(job)
    return serialize_employment(job)


@router.delete("/employment/{employment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_employment(
    employment_id: UUID, session: AsyncSession = Depends(get_db_session)
) -> None:
    job = await session.get(PersonEmployment, employment_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Employment not found")
    await session.delete(job)
    await session.commit()
