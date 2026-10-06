from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, Field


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
    website: str | None
    headquarters_display: str | None
    status: str
    parent_organization_id: UUID | None
    parent_organization_name: str | None
    acquired_on: date | None
    operators: list[OperatorRead]
    investor_count: int
    # Derived from a real Investment row where the investor's name starts with "Endurance", same
    # heuristic as SearchFundRead.endurance_backed.
    endurance_backed: bool
    board_member_count: int
    created_at: datetime
    updated_at: datetime


class OperatingCompanyBulkDeleteRequest(BaseModel):
    organization_ids: list[UUID] = Field(min_length=1, max_length=100)


class OperatingCompanyBulkDeleteResponse(BaseModel):
    deleted_count: int
