from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

from app.models import PersonLifecycleStage, RoleType


class PersonRoleCreate(BaseModel):
    """A non-lifecycle affiliation, such as an advisor or board seat.

    Searcher and operator are lifecycle stages; set them with `lifecycle`, not `roles`.
    """

    organization_id: UUID
    role_type: RoleType
    title: str | None = Field(default=None, max_length=150)
    starts_at: date | None = None
    ends_at: date | None = None


class PersonLifecycleCreate(BaseModel):
    """Where a new person enters the lifecycle.

    - prospect: no organization; optional `prospect_score`
    - searcher: `organization_id` is the search fund
    - operator / exited_operator: `organization_id` is the operating company, and the optional
      `search_fund_id` records the search that acquired it as an earlier searcher period
    """

    stage: PersonLifecycleStage = PersonLifecycleStage.PROSPECT
    organization_id: UUID | None = None
    search_fund_id: UUID | None = None
    prospect_score: int | None = Field(default=None, ge=0, le=5)
    started_on: date | None = None


class LifecycleTransitionCreate(BaseModel):
    stage: PersonLifecycleStage
    organization_id: UUID | None = None
    prospect_score: int | None = Field(default=None, ge=0, le=5)
    # When the move happened in the real world. Defaults to today.
    effective_on: date | None = None
    # The date genuinely isn't known: record the move with no date instead of defaulting to today.
    date_unknown: bool = False
    note: str | None = Field(default=None, max_length=2000)
    # Whichever Team Member the CRM was "acting as" — there's no login system to pull this from.
    actor_id: UUID | None = None

    @model_validator(mode="after")
    def check_date_choice(self) -> "LifecycleTransitionCreate":
        if self.date_unknown and self.effective_on is not None:
            raise ValueError("Send either effective_on or date_unknown, not both.")
        return self


class LifecycleUndoRequest(BaseModel):
    actor_id: UUID | None = None


class LifecyclePeriodDatesUpdate(BaseModel):
    """Fills in or corrects a stage's dates. Only keys that are sent change: omit one to leave it,
    send `null` to mark it unknown."""

    started_on: date | None = None
    ended_on: date | None = None


class LifecyclePeriodRead(BaseModel):
    id: UUID
    sequence: int
    stage: PersonLifecycleStage
    organization_id: UUID | None
    organization_name: str | None
    organization_industry: str | None
    prospect_score: int | None
    started_on: date | None
    ended_on: date | None
    is_current: bool
    note: str | None
    created_at: datetime
    created_by_name: str | None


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
    lifecycle: PersonLifecycleCreate = Field(default_factory=PersonLifecycleCreate)
    lead_source: str | None = Field(default=None, max_length=150)
    leads: list[str] | None = None
    backed_by_home_firm: bool = False
    roles: list[PersonRoleCreate] = Field(default_factory=list)


class PersonUpdate(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    linkedin_url: HttpUrl | None = None
    mba_school: str | None = Field(default=None, max_length=200)
    undergrad_school: str | None = Field(default=None, max_length=200)
    graduation_year: int | None = Field(default=None, ge=1950, le=2100)
    country: str | None = Field(default=None, max_length=100)
    lead_source: str | None = Field(default=None, max_length=150)
    leads: list[str] | None = None
    backed_by_home_firm: bool | None = None
    # Applies to the current prospect period. Changing stage is a transition, not an update:
    # POST /api/people/{person_id}/lifecycle/transitions.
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
    # Denormalized from the current lifecycle period for list views.
    lifecycle_stage: PersonLifecycleStage | None
    prospect_score: int | None
    lead_source: str | None
    leads: list[str] | None
    backed_by_home_firm: bool
    # Latest interaction with this person; derived, never stored.
    last_contact_at: datetime | None
    created_at: datetime
    updated_at: datetime
    roles: list[PersonRoleRead]
    # Full history, oldest first. The entry with is_current=true matches lifecycle_stage.
    lifecycle: list[LifecyclePeriodRead]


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


class PersonBulkLeadsRequest(BaseModel):
    person_ids: list[UUID] = Field(min_length=1, max_length=100)
    add_leads: list[str] = Field(min_length=1, max_length=50)


class PersonBulkLeadsResponse(BaseModel):
    updated_count: int


class PersonBulkLeadSourceRequest(BaseModel):
    person_ids: list[UUID] = Field(min_length=1, max_length=100)
    # A blank or null source clears it.
    lead_source: str | None = Field(default=None, max_length=150)


class PersonBulkLeadSourceResponse(BaseModel):
    updated_count: int
