from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models.entities import CommitmentStatus, SearchPhase, SearchType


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
    gap_search_fund: bool = False
    commitment_status: CommitmentStatus | None = None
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
    gap_search_fund: bool | None = None
    commitment_status: CommitmentStatus | None = None
    # Include the key with a UUID to attach/replace the child operating company, or with null to
    # detach it. Omit the key entirely to leave it unchanged.
    operating_company_id: UUID | None = None


class SearcherRead(BaseModel):
    person_id: UUID
    name: str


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
    gap_search_fund: bool
    commitment_status: CommitmentStatus | None
    operating_company_id: UUID | None
    operating_company_name: str | None
    operating_company_industry: str | None
    # People who are, or were, searchers at this fund (any searcher lifecycle period).
    searchers: list[SearcherRead]
    # Names of organizations with an investment in this fund; empty until investments are recorded.
    investors: list[str]
    investor_count: int
    # None (not 0) when no investment has a known amount — never implies a total that isn't real.
    known_investment_amount: Decimal | None
    # Derived from a real Investment row where the investor's name starts with "Endurance".
    endurance_backed: bool
    created_at: datetime
    updated_at: datetime


class SearchFundBulkDeleteRequest(BaseModel):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)


class SearchFundBulkDeleteResponse(BaseModel):
    deleted_count: int
