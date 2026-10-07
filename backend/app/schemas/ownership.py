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
