from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, String, Text, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class OrganizationType(StrEnum):
    INVESTOR = "investor"
    SEARCH_FUND = "search_fund"
    OPERATING_COMPANY = "operating_company"
    HOLDING_COMPANY = "holding_company"
    ADVISOR = "advisor"
    LENDER = "lender"
    BROKERAGE = "brokerage"
    OTHER = "other"


class SearchType(StrEnum):
    TRADITIONAL = "traditional"
    SELF_FUNDED = "self_funded"


class SearchPhase(StrEnum):
    PRE_SEARCH = "pre_search"
    SEARCHING = "searching"
    UNDER_LOI = "under_loi"
    ACQUIRED = "acquired"
    OPERATING = "operating"
    EXITED = "exited"
    CLOSED = "closed"


class RoleType(StrEnum):
    SEARCHER = "searcher"
    OPERATOR = "operator"
    INVESTOR = "investor"
    ADVISOR = "advisor"
    BROKER = "broker"
    LENDER = "lender"
    OTHER = "other"


class PersonLifecycleStage(StrEnum):
    PROSPECT = "prospect"
    SEARCHER = "searcher"
    OPERATOR = "operator"
    INVESTOR = "investor"
    EXITED_OPERATOR = "exited_operator"
    OTHER = "other"


class OpportunityStage(StrEnum):
    SOURCED = "sourced"
    CONTACTED = "contacted"
    ENGAGED = "engaged"
    QUALIFIED = "qualified"
    INDICATION_SUBMITTED = "indication_submitted"
    UNDER_LOI = "under_loi"
    DUE_DILIGENCE = "due_diligence"
    CLOSED = "closed"
    PASSED = "passed"


class OpportunitySource(StrEnum):
    PROPRIETARY = "proprietary"
    BROKER = "broker"
    REFERRAL = "referral"
    COLD_OUTREACH = "cold_outreach"
    INBOUND = "inbound"
    OTHER = "other"


class Person(TimestampMixin, Base):
    __tablename__ = "people"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    linkedin_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    mba_school: Mapped[str | None] = mapped_column(String(200), nullable=True)
    undergrad_school: Mapped[str | None] = mapped_column(String(200), nullable=True)
    graduation_year: Mapped[int | None] = mapped_column(nullable=True)
    country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    lifecycle_stage: Mapped[str] = mapped_column(String(50), default=PersonLifecycleStage.PROSPECT, nullable=False)
    prospect_score: Mapped[int | None] = mapped_column(nullable=True)
    lead_source: Mapped[str | None] = mapped_column(String(150), nullable=True)
    endurance_leads: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    endurance_backed: Mapped[bool] = mapped_column(default=False, nullable=False)

    roles: Mapped[list[OrganizationRole]] = relationship(back_populates="person")
    owned_opportunities: Mapped[list[Opportunity]] = relationship(back_populates="owner")


class Organization(TimestampMixin, Base):
    __tablename__ = "organizations"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    parent_organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(250), nullable=False, index=True)
    organization_type: Mapped[OrganizationType] = mapped_column(nullable=False)
    website: Mapped[str | None] = mapped_column(String(500), nullable=True)
    industry: Mapped[str | None] = mapped_column(String(150), nullable=True)
    headquarters: Mapped[str | None] = mapped_column(String(250), nullable=True)
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    metadata_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    parent: Mapped[Organization | None] = relationship(
        back_populates="children", remote_side="Organization.id"
    )
    children: Mapped[list[Organization]] = relationship(back_populates="parent")
    roles: Mapped[list[OrganizationRole]] = relationship(back_populates="organization")
    search_fund: Mapped[SearchFund | None] = relationship(back_populates="organization")
    target_opportunities: Mapped[list[Opportunity]] = relationship(back_populates="target_company")
    investments_made: Mapped[list[Investment]] = relationship(
        foreign_keys="Investment.investor_organization_id", back_populates="investor_organization"
    )
    investments_received: Mapped[list[Investment]] = relationship(
        foreign_keys="Investment.recipient_organization_id", back_populates="recipient_organization"
    )
    owned_entities: Mapped[list[OwnershipRelationship]] = relationship(
        foreign_keys="OwnershipRelationship.owner_organization_id", back_populates="owner_organization"
    )
    ownership_records: Mapped[list[OwnershipRelationship]] = relationship(
        foreign_keys="OwnershipRelationship.owned_organization_id", back_populates="owned_organization"
    )


class SearchFund(TimestampMixin, Base):
    __tablename__ = "search_funds"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), unique=True, nullable=False
    )
    search_type: Mapped[SearchType] = mapped_column(nullable=False)
    phase: Mapped[SearchPhase] = mapped_column(default=SearchPhase.PRE_SEARCH, nullable=False)
    search_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    search_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    target_geographies: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    target_industries: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    target_revenue_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_revenue_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_ebitda_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_ebitda_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)

    organization: Mapped[Organization] = relationship(back_populates="search_fund")
    opportunities: Mapped[list[Opportunity]] = relationship(back_populates="search_fund")


class OrganizationRole(TimestampMixin, Base):
    __tablename__ = "organization_roles"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    person_id: Mapped[UUID] = mapped_column(ForeignKey("people.id"), nullable=False, index=True)
    organization_id: Mapped[UUID] = mapped_column(ForeignKey("organizations.id"), nullable=False, index=True)
    role_type: Mapped[RoleType] = mapped_column(nullable=False)
    title: Mapped[str | None] = mapped_column(String(150), nullable=True)
    starts_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    ends_at: Mapped[date | None] = mapped_column(Date, nullable=True)

    person: Mapped[Person] = relationship(back_populates="roles")
    organization: Mapped[Organization] = relationship(back_populates="roles")


class Investment(TimestampMixin, Base):
    __tablename__ = "investments"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    investor_organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    recipient_organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    investment_type: Mapped[str] = mapped_column(String(100), nullable=False)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    ownership_percentage: Mapped[Decimal | None] = mapped_column(Numeric(7, 4), nullable=True)
    invested_at: Mapped[date | None] = mapped_column(Date, nullable=True)

    investor_organization: Mapped[Organization] = relationship(
        foreign_keys=[investor_organization_id], back_populates="investments_made"
    )
    recipient_organization: Mapped[Organization] = relationship(
        foreign_keys=[recipient_organization_id], back_populates="investments_received"
    )


class OwnershipRelationship(TimestampMixin, Base):
    __tablename__ = "ownership_relationships"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    owner_organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    owned_organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    ownership_type: Mapped[str] = mapped_column(String(100), nullable=False)
    ownership_percentage: Mapped[Decimal | None] = mapped_column(Numeric(7, 4), nullable=True)
    effective_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    effective_to: Mapped[date | None] = mapped_column(Date, nullable=True)

    owner_organization: Mapped[Organization] = relationship(
        foreign_keys=[owner_organization_id], back_populates="owned_entities"
    )
    owned_organization: Mapped[Organization] = relationship(
        foreign_keys=[owned_organization_id], back_populates="ownership_records"
    )


class Opportunity(TimestampMixin, Base):
    __tablename__ = "opportunities"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    search_fund_id: Mapped[UUID] = mapped_column(ForeignKey("search_funds.id"), nullable=False, index=True)
    target_company_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    owner_person_id: Mapped[UUID | None] = mapped_column(ForeignKey("people.id"), nullable=True, index=True)
    stage: Mapped[OpportunityStage] = mapped_column(default=OpportunityStage.SOURCED, nullable=False)
    source: Mapped[OpportunitySource] = mapped_column(default=OpportunitySource.OTHER, nullable=False)
    proprietary: Mapped[bool] = mapped_column(default=False, nullable=False)
    purchase_price: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    ebitda: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    sde: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    purchase_multiple: Mapped[Decimal | None] = mapped_column(Numeric(7, 3), nullable=True)
    target_close_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    search_fund: Mapped[SearchFund] = relationship(back_populates="opportunities")
    target_company: Mapped[Organization] = relationship(back_populates="target_opportunities")
    owner: Mapped[Person | None] = relationship(back_populates="owned_opportunities")


__all__ = [
    "Investment",
    "Opportunity",
    "OpportunitySource",
    "OpportunityStage",
    "Organization",
    "OrganizationRole",
    "OrganizationType",
    "OwnershipRelationship",
    "Person",
    "PersonLifecycleStage",
    "RoleType",
    "SearchFund",
    "SearchPhase",
    "SearchType",
]
