from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.models import DegreeType, InteractionType


class TeamMemberRead(BaseModel):
    id: UUID
    name: str
    email: str | None
    is_active: bool


class InteractionCreate(BaseModel):
    interaction_type: InteractionType
    summary: str | None = Field(default=None, max_length=10000)
    # When it happened. Defaults to now.
    occurred_at: datetime | None = None
    # Every fund or company it was about. One activity can concern several (a call with a
    # founder about a company on behalf of its fund) and appears in each one's feed.
    organization_ids: list[UUID] = Field(default_factory=list)
    # Who logged it is never part of the payload: it is the acting CRM user, taken from the
    # request (see `acting_team_member`), so a form cannot log an activity as someone else.


class OrganizationInteractionCreate(InteractionCreate):
    """An activity logged from an organization's page. The organization is linked automatically;
    the person is optional and, when given, makes the same single record part of their activity."""

    person_id: UUID | None = None


class InteractionUpdate(BaseModel):
    """Every field is optional and only applied when present: an omitted key leaves it
    unchanged, `null` clears a nullable field."""

    interaction_type: InteractionType | None = None
    summary: str | None = Field(default=None, max_length=10000)
    occurred_at: datetime | None = None
    # When present, replaces the full set of linked organizations.
    organization_ids: list[UUID] | None = None


class InteractionOrganizationRead(BaseModel):
    id: UUID
    name: str


class InteractionRead(BaseModel):
    id: UUID
    person_id: UUID | None
    person_name: str | None
    organizations: list[InteractionOrganizationRead]
    interaction_type: InteractionType
    occurred_at: datetime
    summary: str | None
    logged_by_id: UUID | None
    logged_by_name: str | None
    created_at: datetime


class EmploymentCreate(BaseModel):
    """A job outside the ETA lifecycle. Give `employer_name`, an `organization_id`, or both."""

    employer_name: str | None = Field(default=None, min_length=1, max_length=250)
    organization_id: UUID | None = None
    title: str | None = Field(default=None, max_length=150)
    starts_on: date | None = None
    ends_on: date | None = None

    @model_validator(mode="after")
    def check_employer_and_dates(self) -> "EmploymentCreate":
        if not self.employer_name and self.organization_id is None:
            raise ValueError("Provide employer_name or organization_id.")
        if self.starts_on and self.ends_on and self.ends_on < self.starts_on:
            raise ValueError("ends_on cannot be before starts_on.")
        return self


class EmploymentUpdate(BaseModel):
    """Every field is optional and only applied when present: an omitted key leaves it
    unchanged, `null` clears a nullable field."""

    employer_name: str | None = Field(default=None, min_length=1, max_length=250)
    organization_id: UUID | None = None
    title: str | None = Field(default=None, max_length=150)
    starts_on: date | None = None
    ends_on: date | None = None


class EmploymentRead(BaseModel):
    id: UUID
    person_id: UUID
    organization_id: UUID | None
    employer_name: str
    title: str | None
    starts_on: date | None
    ends_on: date | None


class EducationCreate(BaseModel):
    degree_type: DegreeType
    school: str = Field(min_length=1, max_length=200)
    graduation_year: int | None = Field(default=None, ge=1950, le=2100)


class EducationUpdate(BaseModel):
    """Every field is optional and only applied when present. `degree_type` can't be changed
    after creation — delete the record and add a new one instead."""

    school: str | None = Field(default=None, min_length=1, max_length=200)
    graduation_year: int | None = Field(default=None, ge=1950, le=2100)


class EducationRead(BaseModel):
    id: UUID
    person_id: UUID
    degree_type: DegreeType
    school_name: str | None
    graduation_year: int | None
