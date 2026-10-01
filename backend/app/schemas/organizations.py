from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models.entities import OrganizationType


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=250)
    organization_type: OrganizationType
    parent_organization_id: UUID | None = None
    website: HttpUrl | None = None
    industry: str | None = Field(default=None, max_length=150)
    headquarters: str | None = Field(default=None, max_length=250)
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=250)
    organization_type: OrganizationType | None = None
    parent_organization_id: UUID | None = None
    website: HttpUrl | None = None
    industry: str | None = Field(default=None, max_length=150)
    headquarters: str | None = Field(default=None, max_length=250)
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)
    status: str | None = Field(default=None, max_length=50)


class OrganizationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    organization_type: OrganizationType
    parent_organization_id: UUID | None
    website: str | None
    industry: str | None
    headquarters: str | None
    headquarters_city: str | None
    headquarters_state_region: str | None
    headquarters_country: str | None
    headquarters_display: str | None
    status: str
    # Set only by the acquisition workflow (see `link_operating_company`), never directly editable
    # here — not included in OrganizationCreate/Update.
    acquired_on: date | None
    created_at: datetime
    updated_at: datetime
