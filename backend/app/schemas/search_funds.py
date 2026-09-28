from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models.entities import SearchPhase, SearchType


class SearchFundCreate(BaseModel):
    name: str = Field(min_length=1, max_length=250)
    website: HttpUrl | None = None
    industry: str | None = Field(default=None, max_length=150)
    headquarters: str | None = Field(default=None, max_length=250)
    search_type: SearchType | None = None
    phase: SearchPhase = SearchPhase.PRE_SEARCH
    search_start_date: date | None = None
    search_end_date: date | None = None
    target_geographies: list[str] | None = None
    target_industries: list[str] | None = None
    target_revenue_min: Decimal | None = None
    target_revenue_max: Decimal | None = None
    target_ebitda_min: Decimal | None = None
    target_ebitda_max: Decimal | None = None
    # The child operating company, if already known at creation time. Usually set later, once
    # the acquisition closes.
    operating_company_id: UUID | None = None


class SearchFundUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=250)
    website: HttpUrl | None = None
    industry: str | None = Field(default=None, max_length=150)
    headquarters: str | None = Field(default=None, max_length=250)
    status: str | None = Field(default=None, max_length=50)
    search_type: SearchType | None = None
    phase: SearchPhase | None = None
    search_start_date: date | None = None
    search_end_date: date | None = None
    target_geographies: list[str] | None = None
    target_industries: list[str] | None = None
    target_revenue_min: Decimal | None = None
    target_revenue_max: Decimal | None = None
    target_ebitda_min: Decimal | None = None
    target_ebitda_max: Decimal | None = None
    # Include the key with a UUID to attach/replace the child operating company, or with null to
    # detach it. Omit the key entirely to leave it unchanged.
    operating_company_id: UUID | None = None


class SearchFundRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    organization_id: UUID
    name: str
    website: str | None
    industry: str | None
    headquarters: str | None
    status: str
    search_type: SearchType | None
    phase: SearchPhase
    search_start_date: date | None
    search_end_date: date | None
    target_geographies: list[str] | None
    target_industries: list[str] | None
    target_revenue_min: Decimal | None
    target_revenue_max: Decimal | None
    target_ebitda_min: Decimal | None
    target_ebitda_max: Decimal | None
    operating_company_id: UUID | None
    operating_company_name: str | None
    created_at: datetime
    updated_at: datetime
