from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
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


class CommitmentStatus(StrEnum):
    """Endurance's own decision about a search fund, not a property of the fund itself."""

    QUALIFIED = "qualified"
    ACCEPTED = "accepted"
    COMMITTED = "committed"
    INVESTED = "invested"
    PASSED = "passed"
    REJECTED = "rejected"


class RoleType(StrEnum):
    SEARCHER = "searcher"
    OPERATOR = "operator"
    INVESTOR = "investor"
    ADVISOR = "advisor"
    BROKER = "broker"
    LENDER = "lender"
    OTHER = "other"


class PersonLifecycleStage(StrEnum):
    """A person's position in the ETA lifecycle. A person is in exactly one stage at a time.

    Declaration order is the natural progression; Postgres sorts the native enum in this order,
    so sorting by stage reads prospect -> searcher -> operator -> exited.
    """

    PROSPECT = "prospect"
    SEARCHER = "searcher"
    OPERATOR = "operator"
    EXITED_OPERATOR = "exited_operator"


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
    lead_source: Mapped[str | None] = mapped_column(String(150), nullable=True)
    endurance_leads: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    endurance_backed: Mapped[bool] = mapped_column(default=False, nullable=False)

    roles: Mapped[list[OrganizationRole]] = relationship(back_populates="person")
    owned_opportunities: Mapped[list[Opportunity]] = relationship(back_populates="owner")
    lifecycle_periods: Mapped[list[LifecyclePeriod]] = relationship(
        back_populates="person",
        order_by="LifecyclePeriod.sequence",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @property
    def current_period(self) -> LifecyclePeriod | None:
        """The open lifecycle period. Requires `lifecycle_periods` to be loaded."""
        return next((period for period in self.lifecycle_periods if period.is_current), None)


class LifecyclePeriod(TimestampMixin, Base):
    """One stretch of time a person spent in a lifecycle stage.

    The rows for a person, ordered by `sequence`, are their full lifecycle history. Exactly one
    row is current; a transition closes it and appends the next. Rows are never rewritten to
    another stage, so the history is the audit trail. See docs/data-model.md.
    """

    __tablename__ = "person_lifecycle_periods"
    __table_args__ = (
        UniqueConstraint(
            "person_id", "sequence", name="uq_person_lifecycle_periods_person_sequence"
        ),
        # At most one open period per person. The service layer guarantees at least one.
        Index(
            "uq_person_lifecycle_periods_one_current",
            "person_id",
            unique=True,
            postgresql_where=text("is_current"),
        ),
        # Serves the People tab counts and the stage filter, which only ever read current rows.
        Index(
            "ix_person_lifecycle_periods_current_stage",
            "stage",
            postgresql_where=text("is_current"),
        ),
        CheckConstraint("sequence >= 1", name="ck_person_lifecycle_periods_sequence_positive"),
        # Prospects are not attached to an organization; every later stage must be.
        CheckConstraint(
            "(stage = 'PROSPECT') = (organization_id IS NULL)",
            name="ck_person_lifecycle_periods_organization_matches_stage",
        ),
        CheckConstraint(
            "prospect_score IS NULL OR (stage = 'PROSPECT' AND prospect_score BETWEEN 0 AND 5)",
            name="ck_person_lifecycle_periods_prospect_score_only_for_prospects",
        ),
        CheckConstraint(
            "ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on",
            name="ck_person_lifecycle_periods_ended_after_started",
        ),
        CheckConstraint(
            "NOT (is_current AND ended_on IS NOT NULL)",
            name="ck_person_lifecycle_periods_current_has_no_end",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    person_id: Mapped[UUID] = mapped_column(
        ForeignKey("people.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sequence: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    stage: Mapped[PersonLifecycleStage] = mapped_column(
        Enum(PersonLifecycleStage, name="lifecyclestage"), nullable=False
    )
    # The search fund (searcher) or operating company (operator, exited operator).
    organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    prospect_score: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    # Real-world dates, when known. Null means unknown, not "still going"; use is_current for that.
    started_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    ended_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_current: Mapped[bool] = mapped_column(nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)

    person: Mapped[Person] = relationship(back_populates="lifecycle_periods")
    organization: Mapped[Organization | None] = relationship()


class Organization(TimestampMixin, Base):
    """`parent_organization_id` makes a search fund the parent of its acquired operating company.

    The partial unique index below allows each parent at most one operating-company child — the
    traditional single-acquisition model. Drop it when CCV/sponsor structures (one fund, several
    portfolio companies) are supported.
    """

    __tablename__ = "organizations"
    __table_args__ = (
        Index(
            "uq_organizations_one_operating_company_per_parent",
            "parent_organization_id",
            unique=True,
            postgresql_where=text("organization_type = 'OPERATING_COMPANY'"),
        ),
        CheckConstraint(
            "parent_organization_id IS NULL OR parent_organization_id <> id",
            name="ck_organizations_not_own_parent",
        ),
    )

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
        foreign_keys="OwnershipRelationship.owner_organization_id",
        back_populates="owner_organization",
    )
    ownership_records: Mapped[list[OwnershipRelationship]] = relationship(
        foreign_keys="OwnershipRelationship.owned_organization_id",
        back_populates="owned_organization",
    )


class SearchFund(TimestampMixin, Base):
    __tablename__ = "search_funds"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), unique=True, nullable=False
    )
    # Null until someone records it: search funds are first created by name only.
    search_type: Mapped[SearchType | None] = mapped_column(nullable=True)
    phase: Mapped[SearchPhase] = mapped_column(default=SearchPhase.PRE_SEARCH, nullable=False)
    search_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    search_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    target_geographies: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    target_industries: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    target_revenue_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_revenue_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_ebitda_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_ebitda_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    # Endurance-specific classification. What qualifies as a GAP fund is defined by Endurance.
    gap_search_fund: Mapped[bool] = mapped_column(
        default=False, server_default=text("false"), nullable=False
    )
    commitment_status: Mapped[CommitmentStatus | None] = mapped_column(nullable=True)

    organization: Mapped[Organization] = relationship(back_populates="search_fund")
    opportunities: Mapped[list[Opportunity]] = relationship(back_populates="search_fund")


class OrganizationRole(TimestampMixin, Base):
    __tablename__ = "organization_roles"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    person_id: Mapped[UUID] = mapped_column(ForeignKey("people.id"), nullable=False, index=True)
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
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
    search_fund_id: Mapped[UUID] = mapped_column(
        ForeignKey("search_funds.id"), nullable=False, index=True
    )
    target_company_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    owner_person_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("people.id"), nullable=True, index=True
    )
    stage: Mapped[OpportunityStage] = mapped_column(
        default=OpportunityStage.SOURCED, nullable=False
    )
    source: Mapped[OpportunitySource] = mapped_column(
        default=OpportunitySource.OTHER, nullable=False
    )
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
    "CommitmentStatus",
    "Investment",
    "LifecyclePeriod",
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
