"""Rules for organizations that every route shares.

The Search Funds routes and the plain organization routes both create, re-parent and delete
organizations. Keeping the rules here means a fund cannot be treated differently depending on which
endpoint was used, and a broken rule produces a clear message instead of a database error.
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    Investment,
    LifecyclePeriod,
    Opportunity,
    Organization,
    OrganizationRole,
    OrganizationType,
    OwnershipRelationship,
    SearchFund,
)

MAX_PARENT_DEPTH = 50


class OrganizationRuleError(Exception):
    """A rule about organizations was broken. `status_code` is the HTTP status to return."""

    def __init__(self, message: str, *, status_code: int = 409) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def validate_home_firm(*, organization_type: OrganizationType, is_home_firm: bool) -> None:
    """The workspace's own firm is an investor. Pass the values the organization will end up with."""
    if is_home_firm and organization_type != OrganizationType.INVESTOR:
        raise OrganizationRuleError(
            "Only an investor can be marked as your own firm.", status_code=422
        )


async def validate_investor_type(
    session: AsyncSession, *, organization: Organization, new_type: OrganizationType
) -> None:
    """An organization with recorded investments is an investor in them, so it cannot stop being
    one while they exist. Changing it would leave investments from something that is not an
    investor, which the investment routes themselves refuse to record."""
    if organization.organization_type != OrganizationType.INVESTOR:
        return
    if new_type == OrganizationType.INVESTOR:
        return
    has_investments = await session.scalar(
        select(Investment.id).where(Investment.investor_organization_id == organization.id).limit(1)
    )
    if has_investments is not None:
        raise OrganizationRuleError(
            f"{organization.name} has recorded investments, so it has to stay an investor. "
            "Remove those first.",
            status_code=409,
        )


async def validate_parent(
    session: AsyncSession,
    *,
    organization_id: UUID | None,
    organization_type: OrganizationType,
    parent_id: UUID | None,
) -> None:
    """Checks the parent an organization is about to have. Pass the values it will end up with.

    `organization_id` is None while creating. Nothing is written; this only raises.
    """
    if parent_id is None:
        return
    if parent_id == organization_id:
        raise OrganizationRuleError("An organization cannot be its own parent.", status_code=422)

    parent = await session.get(Organization, parent_id)
    if parent is None:
        raise OrganizationRuleError("Parent organization not found.", status_code=404)

    # Walking up from the parent must never come back to this organization.
    ancestor_id = parent.parent_organization_id
    for _ in range(MAX_PARENT_DEPTH):
        if ancestor_id is None:
            break
        if ancestor_id == organization_id:
            raise OrganizationRuleError(
                "That would make the organization its own ancestor.", status_code=422
            )
        ancestor = await session.get(Organization, ancestor_id)
        ancestor_id = ancestor.parent_organization_id if ancestor else None


async def organizations_in_use(session: AsyncSession, organization_ids: list[UUID]) -> set[UUID]:
    """Which of these organizations other records still point at.

    People's stage history, affiliations, investments, ownership stakes and deals are history the
    CRM keeps, so an organization they reference cannot simply be deleted.
    """
    if not organization_ids:
        return set()
    queries = (
        select(LifecyclePeriod.organization_id).where(
            LifecyclePeriod.organization_id.in_(organization_ids)
        ),
        select(OrganizationRole.organization_id).where(
            OrganizationRole.organization_id.in_(organization_ids)
        ),
        select(Investment.recipient_organization_id).where(
            Investment.recipient_organization_id.in_(organization_ids)
        ),
        select(Investment.investor_organization_id).where(
            Investment.investor_organization_id.in_(organization_ids)
        ),
        select(OwnershipRelationship.owner_organization_id).where(
            OwnershipRelationship.owner_organization_id.in_(organization_ids)
        ),
        select(OwnershipRelationship.owned_organization_id).where(
            OwnershipRelationship.owned_organization_id.in_(organization_ids)
        ),
        select(Opportunity.target_company_id).where(
            Opportunity.target_company_id.in_(organization_ids)
        ),
        # A fund's deals point at its search_funds row, not at the organization.
        select(SearchFund.organization_id)
        .join(Opportunity, Opportunity.search_fund_id == SearchFund.id)
        .where(SearchFund.organization_id.in_(organization_ids)),
    )
    referenced: set[UUID] = set()
    for query in queries:
        referenced.update((await session.scalars(query)).all())
    return referenced


async def delete_organizations(session: AsyncSession, organization_ids: list[UUID]) -> int:
    """Deletes the given organizations (and any search fund details). Does not commit.

    If any of them is still in use, nothing is deleted and a 409 error explains which. Children
    of a deleted organization, such as a fund's operating company, are kept and simply unlinked.
    Returns how many were deleted; ids that do not exist are ignored.
    """
    result = await session.scalars(
        select(Organization)
        .where(Organization.id.in_(organization_ids))
        .options(selectinload(Organization.children), selectinload(Organization.search_fund))
    )
    organizations = list(result.all())
    if not organizations:
        return 0

    in_use = await organizations_in_use(session, [org.id for org in organizations])
    if in_use:
        names = sorted(org.name for org in organizations if org.id in in_use)
        subject = names[0] if len(names) == 1 else f"{len(names)} of these ({', '.join(names)})"
        raise OrganizationRuleError(
            f"Can't delete {subject}: people or other records are still linked to it. "
            "Move or remove those first."
        )

    for organization in organizations:
        for child in organization.children:
            if child not in organizations:
                child.parent_organization_id = None
                child.acquired_on = None
    await session.flush()
    for organization in organizations:
        if organization.search_fund is not None:
            await session.delete(organization.search_fund)
    await session.flush()
    for organization in organizations:
        await session.delete(organization)
    await session.flush()
    return len(organizations)
