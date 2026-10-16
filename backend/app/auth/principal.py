"""Who a request is from, and the workspace it acts in.

Every API request carries a WorkOS access token (`Authorization: Bearer ...`). From it, and from
nothing the client could choose, this module works out:

1. the WorkOS user and organization, from the verified token;
2. the workspace linked to that organization;
3. the person's membership of that workspace, created at their first sign-in, and the team member
   they act as.

It all happens on the request's one database session, which is then confined to that workspace and
handed to the route (`app.api.deps.get_db_session`). Nothing here reads a workspace or an actor
from a header, query string or body. See docs/multi-tenancy.md, "Sign-in".
"""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.auth.tokens import (
    AccessTokenClaims,
    AccessTokenVerifier,
    InvalidAccessToken,
    JwksCache,
    SigningKeysUnavailable,
)
from app.auth.workos import WorkOSClient, WorkOSError, WorkOSUser, get_workos_client
from app.core.config import settings
from app.db.session import AsyncSessionLocal, confine_to_workspace
from app.models import TeamMember, WorkspaceMembership

# How stale `last_signed_in_at` may get before a request refreshes it. Keeps routine requests from
# writing to the database every time.
LAST_SEEN_RESOLUTION = timedelta(minutes=15)
# team_members.name's length.
NAME_LENGTH = TeamMember.__table__.c.name.type.length


def unauthenticated() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        "Sign in to use the CRM.",
        headers={"WWW-Authenticate": "Bearer"},
    )


@dataclass(frozen=True, slots=True)
class Principal:
    """A signed-in person acting in one workspace."""

    workspace_id: UUID
    membership_id: UUID
    team_member_id: UUID
    workos_user_id: str
    workos_organization_id: str
    role: str | None

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"


class SignInNotConfiguredError(RuntimeError):
    """The API has no WorkOS credentials, so it could not check who anyone is."""


def verify_sign_in_configured() -> None:
    missing = [
        name
        for name, value in (
            ("WORKOS_CLIENT_ID", settings.workos_client_id),
            ("WORKOS_API_KEY", settings.workos_api_key),
        )
        if not value
    ]
    if missing:
        raise SignInNotConfiguredError(
            f"Set {' and '.join(missing)} (from the WorkOS dashboard) so the API can check "
            'sign-ins. See docs/multi-tenancy.md, "Setting up WorkOS".'
        )


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """The database the API serves. A dependency so tests can point it at their own engine."""
    return AsyncSessionLocal


@lru_cache(maxsize=1)
def _default_verifier() -> AccessTokenVerifier:
    return AccessTokenVerifier(
        JwksCache(settings.workos_jwks_url),
        issuer=settings.workos_issuer,
        client_id=settings.workos_client_id or "",
    )


def get_token_verifier() -> AccessTokenVerifier:
    return _default_verifier()


async def access_token_claims(
    request: Request, verifier: AccessTokenVerifier = Depends(get_token_verifier)
) -> AccessTokenClaims:
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise unauthenticated()
    try:
        return await verifier.verify(token.strip())
    except InvalidAccessToken:
        raise unauthenticated() from None
    except SigningKeysUnavailable as error:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Sign-in can't be checked right now. Try again."
        ) from error


@dataclass(frozen=True, slots=True)
class SignedInRequest:
    principal: Principal
    # Confined to the principal's workspace for the rest of the request.
    session: AsyncSession


async def signed_in_request(
    claims: AccessTokenClaims = Depends(access_token_claims),
    factory: async_sessionmaker[AsyncSession] = Depends(get_session_factory),
    workos: WorkOSClient = Depends(get_workos_client),
) -> AsyncIterator[SignedInRequest]:
    """Resolves the signed-in person and yields the request's database session, confined to their
    workspace. FastAPI resolves this once per request, however many dependencies use it."""
    organization_id = claims.organization_id
    if organization_id is None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Your account isn't part of a workspace yet. Ask your firm's admin for an invitation.",
        )

    async with factory() as session:
        # The workspace isn't known yet, so this is the one lookup row-level security allows an
        # unscoped session: an ID, and nothing else.
        workspace_id: UUID | None = await session.scalar(
            text("SELECT crm_workspace_for_organization(:organization_id)"),
            {"organization_id": organization_id},
        )
        if workspace_id is None:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Your organization doesn't have a CRM workspace."
            )
        await confine_to_workspace(session, workspace_id)

        membership = await find_membership(session, claims.user_id)
        if membership is None:
            membership = await first_sign_in(session, workspace_id, claims.user_id, workos)
            await session.commit()
        elif datetime.now(UTC) - membership.last_signed_in_at > LAST_SEEN_RESOLUTION:
            membership.last_signed_in_at = datetime.now(UTC)
            await session.commit()

        principal = Principal(
            workspace_id=workspace_id,
            membership_id=membership.id,
            team_member_id=membership.team_member_id,
            workos_user_id=claims.user_id,
            workos_organization_id=organization_id,
            role=claims.role,
        )
        yield SignedInRequest(principal, session)


async def current_principal(
    signed_in: SignedInRequest = Depends(signed_in_request),
) -> Principal:
    return signed_in.principal


async def find_membership(session: AsyncSession, workos_user_id: str) -> WorkspaceMembership | None:
    return await session.scalar(
        select(WorkspaceMembership).where(WorkspaceMembership.workos_user_id == workos_user_id)
    )


async def first_sign_in(
    session: AsyncSession, workspace_id: UUID, workos_user_id: str, workos: WorkOSClient
) -> WorkspaceMembership:
    """The person's first sign-in to this workspace: record them and give them a team member.

    A browser's first page load sends several requests at once, so this can run concurrently for
    the same person. First sign-ins are serialized per workspace, which also keeps two newcomers
    from claiming the same roster entry.
    """
    # End the open transaction first so no connection is held while WorkOS answers.
    await session.commit()
    try:
        user = await workos.get_user(workos_user_id)
    except WorkOSError as error:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Sign-in can't be completed right now. Try again."
        ) from error

    await session.execute(
        select(
            func.pg_advisory_xact_lock(func.hashtextextended(f"first-sign-in:{workspace_id}", 0))
        )
    )
    existing = await find_membership(session, workos_user_id)
    if existing is not None:  # A concurrent request finished first.
        return existing

    team_member = await team_member_for(session, user)
    membership = WorkspaceMembership(
        workos_user_id=user.id,
        email=user.email,
        # WorkOS doesn't limit name length; this column does.
        name=user.name[: WorkspaceMembership.__table__.c.name.type.length] if user.name else None,
        team_member_id=team_member.id,
    )
    session.add(membership)
    await session.flush()
    return membership


async def team_member_for(session: AsyncSession, user: WorkOSUser) -> TeamMember:
    """The roster entry a newly signed-in person acts as.

    An entry nobody signs in as yet is theirs if it has their email: that is how a roster built
    before sign-in existed (Endurance's) is claimed, once a platform admin records each person's
    email (`python -m app.cli set-team-member-email`). Never by name, which the person types in
    themselves when they create their WorkOS account. Otherwise they get a new entry; names are
    unique per workspace, so one taken by someone else is told apart by the email.
    """
    unclaimed = select(TeamMember).where(
        ~select(WorkspaceMembership.id)
        .where(WorkspaceMembership.team_member_id == TeamMember.id)
        .exists()
    )
    by_email = await session.scalar(
        unclaimed.where(func.lower(TeamMember.email) == user.email.lower())
    )
    if by_email is not None:
        by_email.is_active = True
        return by_email

    team_member = TeamMember(name=await unused_name(session, user), email=user.email)
    session.add(team_member)
    await session.flush()
    return team_member


async def unused_name(session: AsyncSession, user: WorkOSUser) -> str:
    """A roster name for `user` that no one in the workspace has, within the column's length."""
    name = (user.name or user.email)[:NAME_LENGTH]
    candidates = [
        name,
        f"{name} ({user.email})",
        f"{name} ({user.id})",  # WorkOS user IDs are unique, so this one is always free.
    ]
    for candidate in candidates:
        candidate = candidate if len(candidate) <= NAME_LENGTH else _shorten(candidate)
        taken = await session.scalar(
            select(TeamMember.id).where(func.lower(TeamMember.name) == candidate.lower())
        )
        if taken is None:
            return candidate
    raise AssertionError("A name with the WorkOS user ID can't be taken.")


def _shorten(name: str) -> str:
    """Keeps the parenthesized part, which tells namesakes apart, and trims the name before it."""
    head, _, tail = name.rpartition(" (")
    tail = f" ({tail}"
    return head[: NAME_LENGTH - len(tail)] + tail if len(tail) < NAME_LENGTH else name[:NAME_LENGTH]


__all__ = [
    "Principal",
    "SignInNotConfiguredError",
    "SignedInRequest",
    "access_token_claims",
    "current_principal",
    "signed_in_request",
    "get_session_factory",
    "get_token_verifier",
    "verify_sign_in_configured",
]
