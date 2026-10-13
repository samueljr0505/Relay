from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models.entities import OrganizationType, RoleType


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=250)
    organization_type: OrganizationType
    # Creating an investor that looks like an existing one is refused (409) unless this confirms
    # the person has seen the match and still wants a separate organization.
    confirm_duplicate: bool = False
    # This investor is the workspace's own firm (or one of its vehicles). Investors only.
    is_home_firm: bool = False
    parent_organization_id: UUID | None = None
    website: HttpUrl | None = None
    industry: str | None = Field(default=None, max_length=150)
    industry_detail: str | None = Field(default=None, max_length=500)
    headquarters: str | None = Field(default=None, max_length=250)
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=250)
    organization_type: OrganizationType | None = None
    # Applied only when sent (updates use exclude_unset); not nullable, so null is a 422.
    is_home_firm: bool = False
    parent_organization_id: UUID | None = None
    website: HttpUrl | None = None
    industry: str | None = Field(default=None, max_length=150)
    industry_detail: str | None = Field(default=None, max_length=500)
    headquarters: str | None = Field(default=None, max_length=250)
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)
    status: str | None = Field(default=None, max_length=50)


class InvestorMatchRead(BaseModel):
    id: UUID
    name: str
    website: str | None


class OrganizationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    organization_type: OrganizationType
    is_home_firm: bool
    parent_organization_id: UUID | None
    website: str | None
    industry: str | None
    industry_detail: str | None
    headquarters: str | None
    headquarters_city: str | None
    headquarters_state_region: str | None
    headquarters_country: str | None
    headquarters_display: str | None
    status: str
    # Set only by the acquisition workflow (see `link_operating_company`), never directly editable
    # here — not included in OrganizationCreate/Update.
    acquired_on: date | None
    # Set only by the exit workflow; empty while active or when the date is unknown.
    exited_on: date | None
    created_at: datetime
    updated_at: datetime


class OrganizationRoleCreate(BaseModel):
    """Adds a non-lifecycle affiliation (board seat, advisor, ...) for an existing person — the
    same shape as `PersonRoleCreate`, but keyed from the organization's side. Searcher and operator
    are lifecycle stages, not roles, and RoleType deliberately has no value for them."""

    person_id: UUID
    role_type: RoleType = RoleType.BOARD_MEMBER
    title: str | None = Field(default=None, max_length=150)
    starts_at: date | None = None
    ends_at: date | None = None


class OrganizationRoleUpdate(BaseModel):
    """Every field is optional and only applied when present. Setting `ends_at` ends the seat —
    the record is kept as history rather than deleted."""

    title: str | None = Field(default=None, max_length=150)
    starts_at: date | None = None
    ends_at: date | None = None


class OrganizationRoleRead(BaseModel):
    """The mirror of `PersonRoleRead` (see app.schemas.people) from the organization's side: who
    has a non-lifecycle affiliation here, such as a board seat."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    person_id: UUID
    person_name: str
    role_type: RoleType
    title: str | None
    starts_at: date | None
    ends_at: date | None
    # A seat is current until its end date passes — computed on the server so every client agrees.
    is_current: bool
