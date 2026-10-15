from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl

from app.models.entities import OpportunitySource, OpportunityStage


class OperatorRead(BaseModel):
    person_id: UUID
    name: str


class OperatingCompanyListItem(BaseModel):
    """One row for the Operating Companies list — every field derived from real related records
    (lifecycle periods, investments, roles), never a separately-maintained counter. `operators`
    carries real person ids (not just names) so the same record can open straight into a detail
    view without a second fetch; investors/board members are counts only here — their own tabs on
    the detail view fetch the full records the same way the Search Fund detail page already does."""

    organization_id: UUID
    name: str
    industry: str | None
    industry_detail: str | None
    website: str | None
    headquarters_display: str | None
    status: str
    parent_organization_id: UUID | None
    parent_organization_name: str | None
    acquired_on: date | None
    exited_on: date | None
    operators: list[OperatorRead]
    investor_count: int
    # Distinct investor names. The list shows only the count, but search and filters match on these.
    investors: list[str]
    # Derived from a real Investment row whose investor is the workspace's own firm
    # (`Organization.is_home_firm`), same as SearchFundRead.backed_by_home_firm.
    backed_by_home_firm: bool
    board_member_count: int
    # Current seat holders' names, derived from their seats. Like `investors`, the list shows only
    # the count; search matches on these.
    board_members: list[str]
    created_at: datetime
    updated_at: datetime


class OperatingCompanyCreate(BaseModel):
    """Add Company. Only the name is required. Relationships are not free-text fields: naming a
    `search_fund_id` runs the same acquisition workflow as recording it from the fund's side."""

    name: str = Field(min_length=1, max_length=250)
    sector: str | None = Field(default=None, max_length=150)
    industry_detail: str | None = Field(default=None, max_length=500)
    website: HttpUrl | None = None
    headquarters_city: str | None = Field(default=None, max_length=100)
    headquarters_state_region: str | None = Field(default=None, max_length=100)
    headquarters_country: str | None = Field(default=None, max_length=100)
    status: str = Field(default="active", pattern="^(active|exited)$")
    # Acquired by this search fund. Absent means not acquired by a fund.
    search_fund_id: UUID | None = None
    # The close date, if known. Left empty it stays unknown — never defaulted to today.
    acquired_on: date | None = None
    # The CRM user recording it, for the acquisition's activity record.
    actor_id: UUID | None = None


class ExitDateUpdate(BaseModel):
    """Records or corrects the date an exited company exited."""

    exited_on: date


class OperatingCompanyReactivateRequest(BaseModel):
    """Puts an exited company back to Active."""

    # Also reverse what the exit ended: its operators go back to Operator and the board seats
    # that ended with it reopen. Roles that ended any other way are left alone.
    restore_roles: bool = False
    actor_id: UUID | None = None


class AcquisitionDateUpdate(BaseModel):
    """Records or corrects the date a company was acquired."""

    acquired_on: date
    actor_id: UUID | None = None


class OperatingCompanyExitRequest(BaseModel):
    """Marks a company Exited. `exited_on` may be left empty when it isn't known."""

    exited_on: date | None = None
    # Also end the company's current operators (they become Former Operators)...
    end_operators: bool = False
    # ...and its open board seats (needs an exit date).
    end_board_seats: bool = False
    actor_id: UUID | None = None


class OperatingCompanyBulkDeleteRequest(BaseModel):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)


class OperatingCompanyBulkDeleteResponse(BaseModel):
    deleted_count: int


class OperatorPeriodRead(BaseModel):
    """One stretch someone spent as an operator of this company — the current one or a past one.
    A person who left and later came back appears once per stretch."""

    # The lifecycle period itself, so its dates can be corrected.
    period_id: UUID
    person_id: UUID
    name: str
    started_on: date | None
    ended_on: date | None
    is_current: bool


class OperatorAddRequest(BaseModel):
    """Makes an existing person an operator of the company. `started_on` may be left empty when it
    isn't known. A person who is currently a searcher can only be added with
    `record_acquisition` set — it is what confirms their fund's acquisition of this company."""

    person_id: UUID
    started_on: date | None = None
    record_acquisition: bool = False
    actor_id: UUID | None = None


class OperatorDatesUpdate(BaseModel):
    """Corrects when someone started and/or stopped operating the company. Only keys that are sent
    change: omit one to leave it, send `null` to mark it unknown."""

    started_on: date | None = None
    ended_on: date | None = None


class TimelineEventRead(BaseModel):
    """One dated (or undated) thing that happened to the company, projected from the real records
    behind it. Nothing here is stored separately."""

    kind: str
    occurred_on: date | None
    title: str
    detail: str | None
    person_id: UUID | None = None
    organization_id: UUID | None = None


class OperatingCompanyBulkExitRequest(OperatingCompanyExitRequest):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)


class OperatingCompanyBulkReactivateRequest(OperatingCompanyReactivateRequest):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)


class OperatingCompanyBulkSectorRequest(BaseModel):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)
    # Null clears the sector.
    sector: str | None = Field(default=None, max_length=150)


class OperatingCompanyBulkResult(BaseModel):
    updated_count: int


class CompanyOpportunityRead(BaseModel):
    """A search fund's pipeline entry that targets this company — read-only here; deals are
    managed from the fund's own Pipeline tab."""

    id: UUID
    search_fund_organization_id: UUID
    search_fund_name: str
    stage: OpportunityStage
    source: OpportunitySource
    proprietary: bool
    owner_person_id: UUID | None
    owner_person_name: str | None
    purchase_price: Decimal | None
    target_close_date: date | None
    created_at: datetime
