"""Onboarding a customer with the platform CLI (app/cli.py): a new workspace, its WorkOS
organization, its own firm, and an admin invitation for its first owner. Then that owner signs in
to an empty CRM of their own."""

from collections.abc import AsyncIterator

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.cli import (
    CommandError,
    create_workspace,
    invite,
    link_workspace,
    set_team_member_email,
)
from app.models import Organization, Workspace
from tests.conftest import ENDURANCE_ORGANIZATION_ID, ORGANIZATIONS, signed_in_as
from tests.signing import FakeWorkOS, user_named


@pytest.fixture
async def owner_sessions(
    owner_engine: AsyncEngine, session_factory: async_sessionmaker[AsyncSession]
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """The schema owner's sessions, as the CLI uses. `session_factory` clears the data afterwards."""
    yield async_sessionmaker(owner_engine, expire_on_commit=False)


async def test_create_workspace_onboards_a_customer(
    client: AsyncClient,
    owner_sessions: async_sessionmaker[AsyncSession],
    workos: FakeWorkOS,
) -> None:
    workspace = await create_workspace(
        owner_sessions,
        workos,
        name=" ABC Capital ",
        slug="abc-capital",
        owner_email="owner@abc.test",
    )

    assert workspace.name == "ABC Capital"
    assert workos.organizations == {workspace.workos_organization_id: "ABC Capital"}
    assert workos.invitations == [
        {
            "email": "owner@abc.test",
            "organization_id": workspace.workos_organization_id,
            "role_slug": "admin",
        }
    ]
    async with owner_sessions() as session:
        firms = (
            await session.scalars(
                select(Organization).where(Organization.workspace_id == workspace.id)
            )
        ).all()
    assert [(firm.name, firm.is_home_firm) for firm in firms] == [("ABC Capital", True)]

    # The owner accepts, signs in, and finds an empty CRM that is theirs.
    assert workspace.workos_organization_id is not None
    ORGANIZATIONS[workspace.id] = workspace.workos_organization_id
    try:
        signed_in_as(user_named("Ada Owner", email="owner@abc.test"), workspace.id)
        assert (await client.get("/api/workspace")).json()["name"] == "ABC Capital"
        assert (await client.get("/api/me")).json()["is_admin"] is True
        assert (await client.get("/api/people")).json()["items"] == []
        investors = (await client.get("/api/organizations?organization_type=investor")).json()
        assert [(o["name"], o["is_home_firm"]) for o in investors] == [("ABC Capital", True)]
    finally:
        del ORGANIZATIONS[workspace.id]


async def test_create_workspace_refuses_a_taken_or_malformed_slug(
    owner_sessions: async_sessionmaker[AsyncSession], workos: FakeWorkOS
) -> None:
    with pytest.raises(CommandError, match="already exists"):
        await create_workspace(
            owner_sessions, workos, name="Copy", slug="endurance", owner_email="x@example.test"
        )
    with pytest.raises(CommandError, match="lowercase"):
        await create_workspace(
            owner_sessions, workos, name="Bad", slug="Bad Slug", owner_email="x@example.test"
        )
    assert workos.organizations == {} and workos.invitations == []


async def test_link_workspace_connects_an_existing_workspace_once(
    owner_sessions: async_sessionmaker[AsyncSession], workos: FakeWorkOS
) -> None:
    async with owner_sessions() as session:
        await session.execute(
            text(
                "INSERT INTO workspaces (id, name, slug) "
                "VALUES (gen_random_uuid(), 'Legacy Fund', 'legacy-fund')"
            )
        )
        await session.commit()

    linked = await link_workspace(owner_sessions, workos, slug="legacy-fund", organization_id=None)
    assert linked.workos_organization_id in workos.organizations

    with pytest.raises(CommandError, match="already linked"):
        await link_workspace(owner_sessions, workos, slug="legacy-fund", organization_id=None)
    async with owner_sessions() as session:
        stored = await session.scalar(select(Workspace).where(Workspace.slug == "legacy-fund"))
    assert stored is not None and stored.workos_organization_id == linked.workos_organization_id


async def test_invite_needs_a_linked_workspace(
    owner_sessions: async_sessionmaker[AsyncSession], workos: FakeWorkOS
) -> None:
    async with owner_sessions() as session:
        await session.execute(
            text("INSERT INTO workspaces (id, name, slug) VALUES (gen_random_uuid(), 'New', 'new')")
        )
        await session.commit()

    with pytest.raises(CommandError, match="isn't linked"):
        await invite(owner_sessions, workos, slug="new", email="x@example.test", role="member")
    with pytest.raises(CommandError, match="No workspace"):
        await invite(owner_sessions, workos, slug="missing", email="x@example.test", role="member")

    await invite(owner_sessions, workos, slug="endurance", email="x@example.test", role="member")
    assert workos.invitations[-1]["organization_id"] == ENDURANCE_ORGANIZATION_ID


async def test_set_team_member_email_lets_that_person_claim_their_roster_entry(
    client: AsyncClient, owner_sessions: async_sessionmaker[AsyncSession]
) -> None:
    team = {m["name"]: m["id"] for m in (await client.get("/api/team-members")).json()}

    await set_team_member_email(
        owner_sessions, slug="endurance", name=" jordan reed ", email="jordan@endurance.test"
    )
    signed_in_as(user_named("J. Reed", email="jordan@endurance.test"))
    assert (await client.get("/api/me")).json()["team_member_id"] == team["Jordan Reed"]

    # Once someone signs in as it, the entry's email can't be pointed at someone else.
    with pytest.raises(CommandError, match="already signs in"):
        await set_team_member_email(
            owner_sessions, slug="endurance", name="Jordan Reed", email="other@example.test"
        )
    with pytest.raises(CommandError, match="no team member"):
        await set_team_member_email(
            owner_sessions, slug="endurance", name="Nobody Here", email="x@example.test"
        )
