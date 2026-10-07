from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field


class OwnershipRelationshipCreate(BaseModel):
    owned_organization_id: UUID
    ownership_type: str = Field(default="Equity", min_length=1, max_length=100)
    ownership_percentage: Decimal | None = None
    effective_from: date | None = None
    effective_to: date | None = None
    # A stake that changed over time, rather than one entered for the first time: the company's
    # open stake is closed the day before this one starts, in the same transaction, so the history
    # never has a gap or an overlap and there is only ever one current stake. Not stored.
    replaces_current: bool = False


class OwnershipRelationshipUpdate(BaseModel):
    ownership_type: str | None = Field(default=None, min_length=1, max_length=100)
    ownership_percentage: Decimal | None = None
    effective_from: date | None = None
    effective_to: date | None = None


class OwnershipRelationshipRead(BaseModel):
    id: UUID
    owner_organization_id: UUID
    owner_organization_name: str
    owned_organization_id: UUID
    owned_organization_name: str
    ownership_type: str
    ownership_percentage: Decimal | None
    effective_from: date | None
    effective_to: date | None
    created_at: datetime
    updated_at: datetime
