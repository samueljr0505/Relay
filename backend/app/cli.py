"""Platform tooling: onboarding a customer. Run by the people who operate the CRM, never by the API.

    PYTHONPATH=. ../.venv/bin/python -m app.cli create-workspace \\
        --name "ABC Capital" --slug abc-capital --owner-email owner@abccapital.com
    PYTHONPATH=. ../.venv/bin/python -m app.cli link-workspace --slug endurance
    PYTHONPATH=. ../.venv/bin/python -m app.cli invite --slug endurance --email someone@example.com
    PYTHONPATH=. ../.venv/bin/python -m app.cli set-team-member-email \
        --slug endurance --name "Alex Vance" --email alex@endurance.com

Workspaces are created and linked here because the API's database login can't write them (see
docs/multi-tenancy.md). This connects as the schema owner (MIGRATION_DATABASE_URL) and calls WorkOS
with WORKOS_API_KEY.
"""

import argparse
import asyncio
import re
import sys
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.auth.workos import WorkOSClient, WorkOSError, get_workos_client
from app.core.config import settings
from app.db.session import open_workspace_session
from app.models import Organization, OrganizationType, TeamMember, Workspace, WorkspaceMembership

SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


class CommandError(Exception):
    """Something the operator should fix; printed without a traceback."""


def owner_sessions() -> async_sessionmaker[AsyncSession]:
    engine = create_async_engine(settings.migration_database_url, poolclass=NullPool)
    return async_sessionmaker(engine, expire_on_commit=False)


async def workspace_by_slug(factory: async_sessionmaker[AsyncSession], slug: str) -> Workspace:
    async with factory() as session:
        workspace = await session.scalar(select(Workspace).where(Workspace.slug == slug))
    if workspace is None:
        raise CommandError(f"No workspace has the slug {slug!r}.")
    return workspace


async def create_workspace(
    factory: async_sessionmaker[AsyncSession],
    workos: WorkOSClient,
    *,
    name: str,
    slug: str,
    owner_email: str,
) -> Workspace:
    """A new, empty workspace for a customer: its WorkOS organization, its own firm as a home-firm
    investor, and an admin invitation for its first owner."""
    if not SLUG.match(slug):
        raise CommandError("The slug must be lowercase letters, digits and single hyphens.")
    workspace = Workspace(id=uuid4(), name=name.strip(), slug=slug)
    async with factory() as session:
        if await session.scalar(select(Workspace.id).where(Workspace.slug == slug)):
            raise CommandError(f"A workspace with the slug {slug!r} already exists.")

    organization = await workos.create_organization(workspace.name, external_id=str(workspace.id))
    workspace.workos_organization_id = organization.id
    async with factory() as session:
        session.add(workspace)
        await session.commit()
    async with open_workspace_session(factory, workspace.id) as session:
        session.add(
            Organization(
                name=workspace.name,
                organization_type=OrganizationType.INVESTOR,
                is_home_firm=True,
            )
        )
        await session.commit()

    await workos.send_invitation(owner_email, organization_id=organization.id, role_slug="admin")
    return workspace


async def link_workspace(
    factory: async_sessionmaker[AsyncSession],
    workos: WorkOSClient,
    *,
    slug: str,
    organization_id: str | None,
) -> Workspace:
    """Links a workspace that predates sign-in (Endurance) to a WorkOS organization: an existing
    one, or a new one created here."""
    workspace = await workspace_by_slug(factory, slug)
    if workspace.workos_organization_id:
        raise CommandError(
            f"{workspace.name} is already linked to {workspace.workos_organization_id}."
        )
    if organization_id is None:
        organization = await workos.create_organization(
            workspace.name, external_id=str(workspace.id)
        )
    else:
        organization = await workos.get_organization(organization_id)
    async with factory() as session:
        linked = await session.get(Workspace, workspace.id)
        assert linked is not None
        linked.workos_organization_id = organization.id
        await session.commit()
        return linked


async def invite(
    factory: async_sessionmaker[AsyncSession],
    workos: WorkOSClient,
    *,
    slug: str,
    email: str,
    role: str,
) -> None:
    workspace = await workspace_by_slug(factory, slug)
    if not workspace.workos_organization_id:
        raise CommandError(f"{workspace.name} isn't linked to WorkOS yet. Run link-workspace.")
    await workos.send_invitation(
        email, organization_id=workspace.workos_organization_id, role_slug=role
    )


async def set_team_member_email(
    factory: async_sessionmaker[AsyncSession], *, slug: str, name: str, email: str
) -> None:
    """Records the email of someone already on a workspace's roster, so their first sign-in with
    that email claims the entry and its history. Roster entries are never claimed by name: a name
    is whatever the person typed when creating their account."""
    workspace = await workspace_by_slug(factory, slug)
    async with open_workspace_session(factory, workspace.id) as session:
        member = await session.scalar(
            select(TeamMember).where(
                TeamMember.workspace_id == workspace.id,
                func.lower(TeamMember.name) == name.strip().lower(),
            )
        )
        if member is None:
            raise CommandError(f"{workspace.name} has no team member named {name!r}.")
        claimed = await session.scalar(
            select(WorkspaceMembership.email).where(WorkspaceMembership.team_member_id == member.id)
        )
        if claimed is not None:
            raise CommandError(f"{member.name} already signs in as {claimed}.")
        member.email = email.strip()
        await session.commit()


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(prog="python -m app.cli", description=__doc__.split("\n")[0])
    commands = root.add_subparsers(dest="command", required=True)

    create = commands.add_parser("create-workspace", help="Onboard a new customer.")
    create.add_argument("--name", required=True, help="The customer's name, e.g. 'ABC Capital'.")
    create.add_argument("--slug", required=True, help="Short ID for URLs, e.g. 'abc-capital'.")
    create.add_argument("--owner-email", required=True, help="Invited as the workspace's admin.")

    link = commands.add_parser("link-workspace", help="Link an existing workspace to WorkOS.")
    link.add_argument("--slug", required=True)
    link.add_argument(
        "--organization-id", help="An existing WorkOS organization (org_...). Omit to create one."
    )

    invitation = commands.add_parser("invite", help="Invite someone to a workspace.")
    invitation.add_argument("--slug", required=True)
    invitation.add_argument("--email", required=True)
    invitation.add_argument("--role", choices=["member", "admin"], default="member")

    roster = commands.add_parser(
        "set-team-member-email",
        help="Record a roster entry's email so that person's first sign-in claims it.",
    )
    roster.add_argument("--slug", required=True)
    roster.add_argument("--name", required=True, help="The team member's name on the roster.")
    roster.add_argument("--email", required=True, help="The email they'll sign in with.")
    return root


async def run(args: argparse.Namespace) -> str:
    factory = owner_sessions()
    workos = get_workos_client()
    try:
        if args.command == "create-workspace":
            workspace = await create_workspace(
                factory, workos, name=args.name, slug=args.slug, owner_email=args.owner_email
            )
            return (
                f"Created {workspace.name} ({workspace.id}), WorkOS organization "
                f"{workspace.workos_organization_id}. Invited {args.owner_email} as admin."
            )
        if args.command == "link-workspace":
            workspace = await link_workspace(
                factory, workos, slug=args.slug, organization_id=args.organization_id
            )
            return f"Linked {workspace.name} to WorkOS organization {workspace.workos_organization_id}."
        if args.command == "set-team-member-email":
            await set_team_member_email(factory, slug=args.slug, name=args.name, email=args.email)
            return f"{args.name} will be claimed by the first sign-in as {args.email}."
        await invite(factory, workos, slug=args.slug, email=args.email, role=args.role)
        return f"Invited {args.email} to {args.slug} as {args.role}."
    finally:
        await factory.kw["bind"].dispose()


def main() -> None:
    args = parser().parse_args()
    try:
        print(asyncio.run(run(args)))
    except (CommandError, WorkOSError) as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
