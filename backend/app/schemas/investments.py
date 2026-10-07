from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.entities import CommitmentStatus


class InvestmentCreate(BaseModel):
    investor_organization_id: UUID
    investment_type: str | None = Field(default=None, max_length=100)
    amount: Decimal | None = Field(default=None, ge=0)
    ownership_percentage: Decimal | None = Field(default=None, ge=0, le=100)
    invested_at: date | None = None
    status: CommitmentStatus | None = None
    notes: str | None = Field(default=None, max_length=4000)
    # Whichever Team Member the CRM was "acting as" — there's no login system to pull this from.
    created_by_id: UUID | None = None


class InvestmentUpdate(BaseModel):
    """Every field is optional and only applied when present: an omitted key leaves it unchanged,
    `null` clears a nullable field."""

    investor_organization_id: UUID | None = None
    investment_type: str | None = Field(default=None, max_length=100)
    amount: Decimal | None = Field(default=None, ge=0)
    ownership_percentage: Decimal | None = Field(default=None, ge=0, le=100)
    invested_at: date | None = None
    status: CommitmentStatus | None = None
    notes: str | None = Field(default=None, max_length=4000)


class InvestmentRead(BaseModel):
    id: UUID
    investor_organization_id: UUID
    investor_organization_name: str
    recipient_organization_id: UUID
    investment_type: str | None
    amount: Decimal | None
    ownership_percentage: Decimal | None
    invested_at: date | None
    status: CommitmentStatus | None
    notes: str | None
    created_by_id: UUID | None
    created_by_name: str | None
    created_at: datetime
    updated_at: datetime
