from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.models.entities import CommitmentStatus, SearchPhase, SearchType


class SearchFundCreate(BaseModel):
    name: str = Field(min_length=1, max_length=250)
    website: HttpUrl | None = None
    headquarters: str | None = Field(default=None, max_length=250)
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)
    search_type: SearchType | None = None
    phase: SearchPhase = SearchPhase.PRE_SEARCH
    search_start_date: date | None = None
    target_geographies: list[str] | None = None
    target_industries: list[str] | None = None
    target_revenue_min: Decimal | None = None
    target_revenue_max: Decimal | None = None
    target_ebitda_min: Decimal | None = None
    target_ebitda_max: Decimal | None = None
    gap_search_fund: bool = False


class SearchFundUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=250)
    website: HttpUrl | None = None
    headquarters: str | None = Field(default=None, max_length=250)
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)
    status: str | None = Field(default=None, max_length=50)
    search_type: SearchType | None = None
    phase: SearchPhase | None = None
    search_start_date: date | None = None
    target_geographies: list[str] | None = None
    target_industries: list[str] | None = None
    target_revenue_min: Decimal | None = None
    target_revenue_max: Decimal | None = None
    target_ebitda_min: Decimal | None = None
    target_ebitda_max: Decimal | None = None
    gap_search_fund: bool | None = None


class SearcherRead(BaseModel):
    person_id: UUID
    name: str


class PortfolioCompanyRead(BaseModel):
    """An operating company this fund acquired, with its ownership stake if one's been recorded.

    `ownership_percentage`/`ownership_effective_from` reflect the most recent (by
    `effective_from`) OwnershipRelationship row for this company that isn't yet closed out
    (`effective_to` unset) — None until someone records a stake.
    """

    organization_id: UUID
    name: str
    industry: str | None
    # When this company became a child of this fund — see `link_operating_company`. Distinct from
    # `ownership_effective_from`, which is about a separately-recorded ownership *stake*.
    acquired_on: date | None
    ownership_percentage: Decimal | None
    ownership_effective_from: date | None


class SearchFundRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    organization_id: UUID
    name: str
    website: str | None
    headquarters: str | None
    headquarters_city: str | None
    headquarters_state_region: str | None
    headquarters_country: str | None
    # The structured fields, joined, when any is set; otherwise the free-text `headquarters` above.
    headquarters_display: str | None
    status: str
    search_type: SearchType | None
    phase: SearchPhase
    search_start_date: date | None
    # Set only by the dedicated acquisition/conclude-search actions — never a generic field edit,
    # so it can't drift from a company's own `acquired_on` (see PortfolioCompanyRead).
    search_end_date: date | None
    target_geographies: list[str] | None
    target_industries: list[str] | None
    target_revenue_min: Decimal | None
    target_revenue_max: Decimal | None
    target_ebitda_min: Decimal | None
    target_ebitda_max: Decimal | None
    gap_search_fund: bool
    # Derived from the workspace's own firm's Investment row for this fund (if any) — see
    # `Investment.status`/`InvestorSummary`. Not a separately-maintained field: when the firm
    # hasn't invested, or has no status recorded on that investment, this is None.
    commitment_status: CommitmentStatus | None
    # Every operating company this fund has acquired — usually zero or one, but a sponsor
    # structure can have several. See PortfolioCompanyRead.
    portfolio_companies: list[PortfolioCompanyRead]
    # People who are, or were, searchers at this fund (any searcher lifecycle period).
    searchers: list[SearcherRead]
    # Names of organizations with an investment in this fund; empty until investments are recorded.
    investors: list[str]
    investor_count: int
    # None (not 0) when no investment has a known amount — never implies a total that isn't real.
    known_investment_amount: Decimal | None
    # Derived from a real Investment row whose investor is the workspace's own firm
    # (`Organization.is_home_firm`).
    backed_by_home_firm: bool
    created_at: datetime
    updated_at: datetime


class AddPortfolioCompanyRequest(BaseModel):
    """Attaches an operating company to this fund directly — not through any one searcher's own
    Searcher->Operator transition, since a fund's searchers may acquire more than one company
    together and a person can only hold one current lifecycle stage at a time.

    Every one of the fund's *current* searchers automatically becomes an Operator at the new
    company (see lifecycle.link_operating_company) — a fund can't own a company while one of its
    searchers is still just searching, so there's no picking and choosing who becomes operator.
    """

    operating_company_id: UUID
    effective_on: date | None = None
    # Whichever Team Member the CRM was "acting as" when this was recorded.
    actor_id: UUID | None = None


class ConcludeSearchRequest(BaseModel):
    """The counterpart to AddPortfolioCompanyRequest for a search that ends without an
    acquisition: concluding is a dedicated business action, not a generic status edit, since it
    also has to move any current searchers back to the prospect pool."""

    effective_on: date | None = None
    reason: str | None = Field(default=None, max_length=250)
    notes: str | None = Field(default=None, max_length=4000)
    # Whichever Team Member the CRM was "acting as" when this was recorded.
    actor_id: UUID | None = None


class ConclusionDateUpdate(BaseModel):
    """Records or corrects the date a concluded search ended."""

    effective_on: date


class SearchFundBulkDeleteRequest(BaseModel):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)


class SearchFundBulkDeleteResponse(BaseModel):
    deleted_count: int
