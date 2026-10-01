from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.entities import OpportunitySource, OpportunityStage


class OpportunityCreate(BaseModel):
    target_company_id: UUID
    owner_person_id: UUID | None = None
    stage: OpportunityStage = OpportunityStage.SOURCED
    source: OpportunitySource = OpportunitySource.OTHER
    proprietary: bool = False
    purchase_price: Decimal | None = Field(default=None, ge=0)
    ebitda: Decimal | None = None
    sde: Decimal | None = None
    purchase_multiple: Decimal | None = Field(default=None, ge=0)
    target_close_date: date | None = None
    notes: str | None = Field(default=None, max_length=4000)


class OpportunityUpdate(BaseModel):
    """Every field is optional and only applied when present: an omitted key leaves it unchanged,
    `null` clears a nullable field."""

    target_company_id: UUID | None = None
    owner_person_id: UUID | None = None
    stage: OpportunityStage | None = None
    source: OpportunitySource | None = None
    proprietary: bool | None = None
    purchase_price: Decimal | None = Field(default=None, ge=0)
    ebitda: Decimal | None = None
    sde: Decimal | None = None
    purchase_multiple: Decimal | None = Field(default=None, ge=0)
    target_close_date: date | None = None
    notes: str | None = Field(default=None, max_length=4000)


class OpportunityRead(BaseModel):
    id: UUID
    search_fund_organization_id: UUID
    target_company_id: UUID
    target_company_name: str
    owner_person_id: UUID | None
    owner_person_name: str | None
    stage: OpportunityStage
    source: OpportunitySource
    proprietary: bool
    purchase_price: Decimal | None
    ebitda: Decimal | None
    sde: Decimal | None
    purchase_multiple: Decimal | None
    target_close_date: date | None
    notes: str | None
    created_at: datetime
    updated_at: datetime
