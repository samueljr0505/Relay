from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models import PersonLifecycleStage, RoleType


class PersonRoleCreate(BaseModel):
    organization_id: UUID
    role_type: RoleType
    title: str | None = Field(default=None, max_length=150)
    starts_at: date | None = None
    ends_at: date | None = None


class PersonCreate(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    linkedin_url: HttpUrl | None = None
    mba_school: str | None = Field(default=None, max_length=200)
    undergrad_school: str | None = Field(default=None, max_length=200)
    graduation_year: int | None = Field(default=None, ge=1950, le=2100)
    country: str | None = Field(default=None, max_length=100)
    lifecycle_stage: PersonLifecycleStage = PersonLifecycleStage.PROSPECT
    prospect_score: int | None = Field(default=None, ge=0, le=5)
    lead_source: str | None = Field(default=None, max_length=150)
    endurance_leads: list[str] | None = None
    endurance_backed: bool = False
    roles: list[PersonRoleCreate] = Field(default_factory=list)


class PersonUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    linkedin_url: HttpUrl | None = None
    mba_school: str | None = Field(default=None, max_length=200)
    country: str | None = Field(default=None, max_length=100)
    lifecycle_stage: PersonLifecycleStage | None = None
    prospect_score: int | None = Field(default=None, ge=0, le=5)


class PersonRoleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    organization_name: str
    role_type: RoleType
    title: str | None
    starts_at: date | None
    ends_at: date | None


class PersonRead(BaseModel):
    id: UUID
    first_name: str
    last_name: str
    email: str | None
    phone: str | None
    linkedin_url: str | None
    mba_school: str | None
    undergrad_school: str | None
    graduation_year: int | None
    country: str | None
    lifecycle_stage: PersonLifecycleStage
    prospect_score: int | None
    lead_source: str | None
    endurance_leads: list[str] | None
    endurance_backed: bool
    created_at: datetime
    updated_at: datetime
    roles: list[PersonRoleRead]


class PersonListResponse(BaseModel):
    items: list[PersonRead]
    total: int
    lifecycle_counts: dict[str, int]
    page: int
    page_size: int
    has_next: bool


class PersonBulkDeleteRequest(BaseModel):
    person_ids: list[UUID] = Field(min_length=1, max_length=100)


class PersonBulkDeleteResponse(BaseModel):
    deleted_count: int
