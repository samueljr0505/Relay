from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Numeric,
    SmallInteger,
    String,
    Table,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    select,
    text,
)
from sqlalchemy.orm import Mapped, column_property, mapped_column, relationship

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
    """Side affiliations only. Searcher and operator are lifecycle stages, not roles."""

    INVESTOR = "investor"
    ADVISOR = "advisor"
    BOARD_MEMBER = "board_member"
    BROKER = "broker"
    LENDER = "lender"
    OTHER = "other"


class DegreeType(StrEnum):
    MBA = "mba"
    UNDERGRAD = "undergrad"
    OTHER = "other"


class InteractionType(StrEnum):
    EMAIL = "email"
    CALL = "call"
    MEETING = "meeting"
    NOTE = "note"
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
    country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    lead_source_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("lead_sources.id", ondelete="SET NULL"), nullable=True, index=True
    )
    endurance_backed: Mapped[bool] = mapped_column(default=False, nullable=False)

    roles: Mapped[list[OrganizationRole]] = relationship(back_populates="person")
    owned_opportunities: Mapped[list[Opportunity]] = relationship(back_populates="owner")
    # Always loaded with the person, so serializing one never triggers a lazy load.
    lead_source_ref: Mapped[LeadSource | None] = relationship(lazy="joined")
    leads: Mapped[list[TeamMember]] = relationship(
        secondary="person_leads", order_by="TeamMember.name", lazy="selectin"
    )
    education: Mapped[list[PersonEducation]] = relationship(
        back_populates="person",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )
    employment: Mapped[list[PersonEmployment]] = relationship(
        back_populates="person",
        order_by="PersonEmployment.starts_on.desc().nulls_last()",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    interactions: Mapped[list[Interaction]] = relationship(
        back_populates="person",
        order_by="Interaction.occurred_at.desc()",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    lifecycle_periods: Mapped[list[LifecyclePeriod]] = relationship(
        back_populates="person",
        order_by="LifecyclePeriod.sequence",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    def education_for(self, degree_type: DegreeType) -> PersonEducation | None:
        """Requires `education` to be loaded."""
        return next((row for row in self.education if row.degree_type == degree_type), None)

    @property
    def mba_school(self) -> str | None:
        row = self.education_for(DegreeType.MBA)
        return row.school.name if row and row.school else None

    @property
    def undergrad_school(self) -> str | None:
        row = self.education_for(DegreeType.UNDERGRAD)
        return row.school.name if row and row.school else None

    @property
    def graduation_year(self) -> int | None:
        """The MBA graduation year, which is the one the CRM tracks."""
        row = self.education_for(DegreeType.MBA)
        return row.graduation_year if row else None

    @property
    def lead_source(self) -> str | None:
        return self.lead_source_ref.name if self.lead_source_ref else None

    @property
    def endurance_leads(self) -> list[str] | None:
        return [member.name for member in self.leads] or None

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
    # Who recorded this transition. No login system exists yet, so this is whichever team member
    # the CRM was "acting as" at the time — an honest best-effort, not a verified identity.
    created_by_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("team_members.id", ondelete="SET NULL"), nullable=True, index=True
    )

    person: Mapped[Person] = relationship(back_populates="lifecycle_periods")
    organization: Mapped[Organization | None] = relationship()
    created_by: Mapped[TeamMember | None] = relationship()


class LifecycleCorrection(TimestampMixin, Base):
    """An audit trail entry for an Undo.

    `undo_last_transition` deletes the reversed period outright rather than leaving it in
    `person_lifecycle_periods` — keeping it there would misrepresent a mistake as a real stage the
    person passed through. This table is what proves a correction happened and who made it, without
    polluting the real lifecycle history.
    """

    __tablename__ = "lifecycle_corrections"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    person_id: Mapped[UUID] = mapped_column(
        ForeignKey("people.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reversed_stage: Mapped[PersonLifecycleStage] = mapped_column(
        Enum(PersonLifecycleStage, name="lifecyclestage"), nullable=False
    )
    reversed_organization_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    restored_stage: Mapped[PersonLifecycleStage] = mapped_column(
        Enum(PersonLifecycleStage, name="lifecyclestage"), nullable=False
    )
    performed_by_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("team_members.id", ondelete="SET NULL"), nullable=True
    )

    person: Mapped[Person] = relationship()
    performed_by: Mapped[TeamMember | None] = relationship()


class Organization(TimestampMixin, Base):
    """`parent_organization_id` makes a search fund the parent of an operating company it
    acquired. A fund may have several such children (CCV/sponsor structures with multiple
    portfolio companies) — see `OwnershipRelationship` for each one's ownership stake.
    """

    __tablename__ = "organizations"
    __table_args__ = (
        CheckConstraint(
            "parent_organization_id IS NULL OR parent_organization_id <> id",
            name="ck_organizations_not_own_parent",
        ),
        CheckConstraint(
            "acquired_on IS NULL OR parent_organization_id IS NOT NULL",
            name="ck_organizations_acquired_on_requires_parent",
        ),
        # An exit date only means something for an organization that has exited, and cannot
        # precede the acquisition it follows.
        CheckConstraint(
            "exited_on IS NULL OR status = 'exited'",
            name="ck_organizations_exited_on_requires_exited_status",
        ),
        CheckConstraint(
            "acquired_on IS NULL OR exited_on IS NULL OR exited_on >= acquired_on",
            name="ck_organizations_exited_after_acquired",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    parent_organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("organizations.id"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(250), nullable=False, index=True)
    organization_type: Mapped[OrganizationType] = mapped_column(nullable=False)
    website: Mapped[str | None] = mapped_column(String(500), nullable=True)
    industry_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("industries.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # Free-text description of what the company actually does. The controlled category is the
    # sector (`industry_ref`); this is the optional detail beneath it.
    industry_detail: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Free-text, kept for records entered before structure existed (or that just don't fit it,
    # e.g. "Remote"). New/edited records should prefer the structured fields below; `headquarters`
    # is never parsed to backfill them — see docs/data-model.md.
    headquarters: Mapped[str | None] = mapped_column(String(250), nullable=True)
    headquarters_city: Mapped[str | None] = mapped_column(String(100), nullable=True)
    headquarters_state_region: Mapped[str | None] = mapped_column(String(100), nullable=True)
    headquarters_country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    status: Mapped[str] = mapped_column(String(50), default="active", nullable=False)
    # Set once, when this organization (an operating company) becomes a child of the search fund
    # that acquired it — see `link_operating_company`/`unlink_operating_company`. Meaningless for
    # any organization without a `parent_organization_id`.
    acquired_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # When an operating company exited, if known. Only ever set alongside status "exited" — see
    # `exit_operating_company`. Unknown stays NULL rather than being guessed.
    exited_on: Mapped[date | None] = mapped_column(Date, nullable=True)

    @property
    def headquarters_display(self) -> str | None:
        """The structured fields, joined, when any is set; otherwise the free-text fallback."""
        structured = ", ".join(
            part
            for part in (
                self.headquarters_city,
                self.headquarters_state_region,
                self.headquarters_country,
            )
            if part
        )
        return structured or self.headquarters

    industry_ref: Mapped[Industry | None] = relationship(lazy="joined")

    @property
    def industry(self) -> str | None:
        return self.industry_ref.name if self.industry_ref else None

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
    # Endurance-specific classification. What qualifies as a GAP fund is defined by Endurance.
    gap_search_fund: Mapped[bool] = mapped_column(
        default=False, server_default=text("false"), nullable=False
    )
    organization: Mapped[Organization] = relationship(back_populates="search_fund")
    opportunities: Mapped[list[Opportunity]] = relationship(back_populates="search_fund")
    # What the searcher is looking to buy; each piece is its own child table.
    industries: Mapped[list[Industry]] = relationship(
        secondary="search_fund_target_industries", order_by="Industry.name", lazy="selectin"
    )
    geographies: Mapped[list[SearchFundTargetGeography]] = relationship(
        order_by="SearchFundTargetGeography.name",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )
    criteria: Mapped[SearchFundCriteria | None] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, lazy="selectin"
    )

    @property
    def target_industries(self) -> list[str] | None:
        return [industry.name for industry in self.industries] or None

    @property
    def target_geographies(self) -> list[str] | None:
        return [geography.name for geography in self.geographies] or None

    @property
    def target_revenue_min(self) -> Decimal | None:
        return self.criteria.revenue_min if self.criteria else None

    @property
    def target_revenue_max(self) -> Decimal | None:
        return self.criteria.revenue_max if self.criteria else None

    @property
    def target_ebitda_min(self) -> Decimal | None:
        return self.criteria.ebitda_min if self.criteria else None

    @property
    def target_ebitda_max(self) -> Decimal | None:
        return self.criteria.ebitda_max if self.criteria else None


class OrganizationRole(TimestampMixin, Base):
    __tablename__ = "organization_roles"
    __table_args__ = (
        CheckConstraint(
            "starts_at IS NULL OR ends_at IS NULL OR ends_at >= starts_at",
            name="ck_organization_roles_ended_after_started",
        ),
        # One open (no end date) seat per person, organization and role type — a seat that has
        # ended is history and never conflicts with a new one.
        Index(
            "uq_organization_roles_one_open",
            "person_id",
            "organization_id",
            "role_type",
            unique=True,
            postgresql_where=text("ends_at IS NULL"),
        ),
    )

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
    """A backing relationship: `investor_organization` invested in/backed `recipient_organization`
    (typically a search fund). Every field but the two organizations is optional — knowing only
    that an investor backed a fund is already useful, even with no amount, type, or date yet."""

    __tablename__ = "investments"
    __table_args__ = (
        CheckConstraint("amount IS NULL OR amount >= 0", name="ck_investments_amount_not_negative"),
        CheckConstraint(
            "ownership_percentage IS NULL OR (ownership_percentage >= 0 AND ownership_percentage <= 100)",
            name="ck_investments_ownership_percentage_range",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    investor_organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    recipient_organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id"), nullable=False, index=True
    )
    investment_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2), nullable=True)
    ownership_percentage: Mapped[Decimal | None] = mapped_column(Numeric(7, 4), nullable=True)
    invested_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Reuses CommitmentStatus rather than a second vocabulary: when the investor is Endurance,
    # this status is exactly what `SearchFund.commitment_status` has always meant.
    status: Mapped[CommitmentStatus | None] = mapped_column(nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("team_members.id", ondelete="SET NULL"), nullable=True, index=True
    )

    investor_organization: Mapped[Organization] = relationship(
        foreign_keys=[investor_organization_id], back_populates="investments_made"
    )
    recipient_organization: Mapped[Organization] = relationship(
        foreign_keys=[recipient_organization_id], back_populates="investments_received"
    )
    created_by: Mapped[TeamMember | None] = relationship()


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


class TeamMember(TimestampMixin, Base):
    """An Endurance employee who owns relationships and logs activity."""

    __tablename__ = "team_members"
    __table_args__ = (Index("uq_team_members_name_lower", func.lower(text("name")), unique=True),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    is_active: Mapped[bool] = mapped_column(
        default=True, server_default=text("true"), nullable=False
    )


# Which team members lead a relationship with a person. Many-to-many, so it is a plain link table.
person_leads = Table(
    "person_leads",
    Base.metadata,
    Column("person_id", ForeignKey("people.id", ondelete="CASCADE"), primary_key=True),
    Column("team_member_id", ForeignKey("team_members.id", ondelete="RESTRICT"), primary_key=True),
    # The primary key indexes (person_id, team_member_id); this covers lookups by team member.
    Index("ix_person_leads_team_member_id", "team_member_id"),
)


class School(TimestampMixin, Base):
    """One row per school, so "Stanford GSB" is spelled one way and can be searched."""

    __tablename__ = "schools"
    __table_args__ = (Index("uq_schools_name_lower", func.lower(text("name")), unique=True),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(200), nullable=False)


class PersonEducation(TimestampMixin, Base):
    __tablename__ = "person_education"
    __table_args__ = (
        # A person has at most one MBA and one undergrad record; "other" degrees can repeat.
        Index(
            "uq_person_education_person_degree",
            "person_id",
            "degree_type",
            unique=True,
            postgresql_where=text("degree_type <> 'OTHER'"),
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    person_id: Mapped[UUID] = mapped_column(
        ForeignKey("people.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Null when only a graduation year is known.
    school_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("schools.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    degree_type: Mapped[DegreeType] = mapped_column(nullable=False)
    graduation_year: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)

    person: Mapped[Person] = relationship(back_populates="education")
    school: Mapped[School | None] = relationship(lazy="joined")


class LeadSource(TimestampMixin, Base):
    """How a person entered the network: referral, MBA program, conference, and so on."""

    __tablename__ = "lead_sources"
    __table_args__ = (Index("uq_lead_sources_name_lower", func.lower(text("name")), unique=True),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(150), nullable=False)


class Industry(TimestampMixin, Base):
    """One shared list, used for a company's sector and for a search fund's target industries."""

    __tablename__ = "industries"
    __table_args__ = (Index("uq_industries_name_lower", func.lower(text("name")), unique=True),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(150), nullable=False)


search_fund_target_industries = Table(
    "search_fund_target_industries",
    Base.metadata,
    Column("search_fund_id", ForeignKey("search_funds.id", ondelete="CASCADE"), primary_key=True),
    Column("industry_id", ForeignKey("industries.id", ondelete="RESTRICT"), primary_key=True),
    # The primary key indexes (search_fund_id, industry_id); this covers lookups by industry.
    Index("ix_search_fund_target_industries_industry_id", "industry_id"),
)


class SearchFundTargetGeography(Base):
    __tablename__ = "search_fund_target_geographies"

    search_fund_id: Mapped[UUID] = mapped_column(
        ForeignKey("search_funds.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String(150), primary_key=True)


class SearchFundCriteria(TimestampMixin, Base):
    """Target size ranges for a search fund. One row per fund, created when any range is set."""

    __tablename__ = "search_fund_criteria"

    search_fund_id: Mapped[UUID] = mapped_column(
        ForeignKey("search_funds.id", ondelete="CASCADE"), primary_key=True
    )
    revenue_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    revenue_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    ebitda_min: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    ebitda_max: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)


class PersonEmployment(TimestampMixin, Base):
    """Jobs held outside the ETA lifecycle, such as consulting or banking before a search."""

    __tablename__ = "person_employment"
    __table_args__ = (
        CheckConstraint(
            "ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on",
            name="ck_person_employment_ended_after_started",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    person_id: Mapped[UUID] = mapped_column(
        ForeignKey("people.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Set when the employer is also a CRM organization; employer_name always holds the display name.
    organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    employer_name: Mapped[str] = mapped_column(String(250), nullable=False)
    title: Mapped[str | None] = mapped_column(String(150), nullable=True)
    starts_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    ends_on: Mapped[date | None] = mapped_column(Date, nullable=True)

    person: Mapped[Person] = relationship(back_populates="employment")


interaction_organizations = Table(
    "interaction_organizations",
    Base.metadata,
    Column("interaction_id", ForeignKey("interactions.id", ondelete="CASCADE"), primary_key=True),
    Column("organization_id", ForeignKey("organizations.id", ondelete="CASCADE"), primary_key=True),
    # The primary key indexes (interaction_id, organization_id); this serves an organization's feed.
    Index("ix_interaction_organizations_organization_id", "organization_id"),
)


class Interaction(TimestampMixin, Base):
    """Something that happened with a person and/or organizations: an email, call, meeting or note.

    A person's last contact is the latest `occurred_at`; it is derived, never stored.
    """

    __tablename__ = "interactions"
    __table_args__ = (Index("ix_interactions_person_occurred", "person_id", "occurred_at"),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    # Optional: an activity can concern only an organization (a call with a company's CFO is
    # about the company even when no one in the CRM is on it).
    person_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("people.id", ondelete="CASCADE"), nullable=True
    )
    interaction_type: Mapped[InteractionType] = mapped_column(nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    logged_by_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("team_members.id", ondelete="SET NULL"), nullable=True, index=True
    )

    person: Mapped[Person | None] = relationship(back_populates="interactions")
    # Every fund and company the interaction was about. One interaction, however many
    # organizations: it shows up in each one's activity feed without being copied.
    organizations: Mapped[list[Organization]] = relationship(
        secondary="interaction_organizations", order_by="Organization.name", lazy="selectin"
    )
    logged_by: Mapped[TeamMember | None] = relationship()


# A person's last contact is derived from their interactions, never stored, so it cannot go stale.
# Only genuine outreach counts — a Note or an "Other" entry isn't the firm actually contacting them.
CONTACT_INTERACTION_TYPES = (InteractionType.CALL, InteractionType.EMAIL, InteractionType.MEETING)
Person.__mapper__.add_property(
    "last_contact_at",
    column_property(
        select(func.max(Interaction.occurred_at))
        .where(
            Interaction.person_id == Person.id,
            Interaction.interaction_type.in_(CONTACT_INTERACTION_TYPES),
        )
        .correlate_except(Interaction)
        .scalar_subquery()
    ),
)


__all__ = [
    "CommitmentStatus",
    "DegreeType",
    "Industry",
    "Interaction",
    "InteractionType",
    "Investment",
    "LeadSource",
    "LifecyclePeriod",
    "Opportunity",
    "OpportunitySource",
    "OpportunityStage",
    "Organization",
    "OrganizationRole",
    "OrganizationType",
    "OwnershipRelationship",
    "Person",
    "PersonEducation",
    "PersonEmployment",
    "PersonLifecycleStage",
    "RoleType",
    "School",
    "SearchFund",
    "SearchFundCriteria",
    "SearchFundTargetGeography",
    "SearchPhase",
    "SearchType",
    "TeamMember",
    "person_leads",
    "search_fund_target_industries",
]
