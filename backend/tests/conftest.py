"""Integration test harness. Tests run against a real, disposable Postgres database.

    TEST_DATABASE_URL=postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm_test \\
        PYTHONPATH=. ../.venv/bin/pytest

`TEST_DATABASE_URL` is the schema owner. It migrates the database to head (so the migrations are
exercised too), creates the `crm_app_test` login, and clears the data after each test. The API under
test connects as `crm_app_test`, exactly as production connects as a `crm_app` login, so every test
runs under row-level security. Never point this at a database whose data you want to keep.

Every request is signed in: the test client sends a real signed access token (see tests/signing.py)
and the API verifies it as it would WorkOS's. By default that is Alex Vance, an Endurance admin;
`acting_in` and `signed_in_as` switch who it is.
"""

import asyncio
import os
from collections.abc import AsyncIterator, Generator
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy.engine import make_url

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
APP_LOGIN = "crm_app_test"
APP_PASSWORD = "crm-app-test-password"  # Test-only login on a throwaway database.

if TEST_DATABASE_URL:
    # Must be set before `app` is imported: settings and the Alembic env read them at import time.
    os.environ["MIGRATION_DATABASE_URL"] = TEST_DATABASE_URL
    os.environ["DATABASE_URL"] = (
        make_url(TEST_DATABASE_URL)
        .set(username=APP_LOGIN, password=APP_PASSWORD)
        .render_as_string(hide_password=False)
    )

import httpx
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from alembic import command
from app.auth.principal import get_session_factory, get_token_verifier
from app.auth.workos import get_workos_client
from app.core.config import ENDURANCE_WORKSPACE_ID, settings
from app.db.session import WORKSPACE_ID_KEY
from app.main import app
from tests.signing import FakeWorkOS, JwksEndpoint, SignInUser, sign_token, user_named

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"

ENDURANCE_ORGANIZATION_ID = "org_ENDURANCETEST"
# Endurance's roster gets each person's email, as `app.cli set-team-member-email` records them for
# real, so a first sign-in as Alex claims the "Alex Vance" entry.
ALEX = user_named("Alex Vance")
ROSTER_EMAILS_SQL = (
    "UPDATE team_members SET is_active = true, "
    "email = lower(replace(name, ' ', '.')) || '@example.test' "
    "WHERE id = ANY(:seeded)"
)


def alembic_config() -> Config:
    return Config(str(ALEMBIC_INI))


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    if TEST_DATABASE_URL:
        return
    if os.environ.get("CI"):
        # Skipping locally is a convenience; in CI it would report green without testing anything.
        raise pytest.UsageError("TEST_DATABASE_URL must be set when running in CI")
    skip = pytest.mark.skip(reason="TEST_DATABASE_URL is not set")
    for item in items:
        item.add_marker(skip)


async def create_app_login() -> None:
    owner = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    async with owner.begin() as connection:
        await connection.execute(
            text(
                f"""
                DO $$
                BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_LOGIN}') THEN
                        CREATE ROLE {APP_LOGIN} LOGIN PASSWORD '{APP_PASSWORD}' IN ROLE crm_app;
                    END IF;
                END
                $$
                """
            )
        )
    await owner.dispose()


async def link_endurance_to_workos() -> None:
    owner = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    async with owner.begin() as connection:
        await connection.execute(
            text("UPDATE workspaces SET workos_organization_id = :organization WHERE id = :id"),
            {"organization": ENDURANCE_ORGANIZATION_ID, "id": ENDURANCE_WORKSPACE_ID},
        )
        SEEDED_TEAM_MEMBER_IDS.extend(
            (await connection.execute(text("SELECT id FROM team_members"))).scalars()
        )
        await connection.execute(text(ROSTER_EMAILS_SQL), {"seeded": SEEDED_TEAM_MEMBER_IDS})
    await owner.dispose()


# Endurance's roster as the migrations left it. Anything else is removed after each test.
SEEDED_TEAM_MEMBER_IDS: list[UUID] = []


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> None:
    if not TEST_DATABASE_URL:
        return
    command.upgrade(alembic_config(), "head")
    asyncio.run(create_app_login())
    asyncio.run(link_endurance_to_workos())


@pytest.fixture
async def owner_engine() -> AsyncIterator[AsyncEngine]:
    """The schema owner, which row-level security does not apply to. For setup and inspection
    only — never for anything the test is meant to prove about the API."""
    # NullPool: each test runs on its own event loop, and pooled asyncpg connections cannot
    # cross loops.
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    yield engine
    await engine.dispose()


@pytest.fixture
async def session_factory(
    owner_engine: AsyncEngine,
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """Sessions on the API's own login, `crm_app_test`, in the Endurance workspace unless opened
    with `open_workspace_session`."""
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    yield async_sessionmaker(
        engine, expire_on_commit=False, info={WORKSPACE_ID_KEY: ENDURANCE_WORKSPACE_ID}
    )
    await engine.dispose()
    async with owner_engine.begin() as connection:
        await connection.execute(
            # CASCADE also empties every table that points at these (education, leads, targets,
            # interactions, ...). Endurance's team_members are left alone: the migration seeds them.
            text(
                "TRUNCATE people, organizations, schools, lead_sources, industries, "
                "investments, ownership_relationships CASCADE"
            )
        )
        endurance = {"endurance": ENDURANCE_WORKSPACE_ID}
        await connection.execute(text("DELETE FROM workspace_memberships"))
        await connection.execute(
            text(
                "DELETE FROM team_members "
                "WHERE workspace_id <> :endurance OR NOT (id = ANY(:seeded))"
            ),
            {**endurance, "seeded": SEEDED_TEAM_MEMBER_IDS},
        )
        await connection.execute(text(ROSTER_EMAILS_SQL), {"seeded": SEEDED_TEAM_MEMBER_IDS})
        await connection.execute(text("DELETE FROM workspaces WHERE id <> :endurance"), endurance)


@dataclass
class Identity:
    """Who the test client is signed in as, and in which workspace's organization."""

    user: SignInUser
    organization_id: str | None


# Each workspace's WorkOS organization, by workspace ID.
ORGANIZATIONS: dict[UUID, str] = {ENDURANCE_WORKSPACE_ID: ENDURANCE_ORGANIZATION_ID}
identity = Identity(ALEX, ENDURANCE_ORGANIZATION_ID)


class SignedIn(httpx.Auth):
    """Signs every request as the current `identity`, unless the test set its own Authorization."""

    def auth_flow(self, request: httpx.Request) -> Generator[httpx.Request, httpx.Response]:
        if "Authorization" not in request.headers:
            request.headers["Authorization"] = "Bearer " + sign_token(
                identity.user.id, identity.organization_id, role=identity.user.role
            )
        yield request


@pytest.fixture
def jwks_endpoint() -> JwksEndpoint:
    return JwksEndpoint()


@pytest.fixture
def workos() -> FakeWorkOS:
    return FakeWorkOS()


@pytest.fixture
async def client(
    session_factory: async_sessionmaker[AsyncSession],
    jwks_endpoint: JwksEndpoint,
    workos: FakeWorkOS,
) -> AsyncIterator[AsyncClient]:
    """The API, signed in as Alex Vance in Endurance unless a test switches it (see `acting_in`)."""
    # Unlike `session_factory`, the API's sessions start with no workspace: it picks one per
    # request, from the sign-in.
    api_sessions = async_sessionmaker(session_factory.kw["bind"], expire_on_commit=False)
    verifier = jwks_endpoint.verifier()
    app.dependency_overrides[get_session_factory] = lambda: api_sessions
    app.dependency_overrides[get_token_verifier] = lambda: verifier
    app.dependency_overrides[get_workos_client] = lambda: workos

    signed_in_as(ALEX, ENDURANCE_WORKSPACE_ID)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test", auth=SignedIn()
    ) as http:
        yield http
    app.dependency_overrides.clear()


def signed_in_as(user: SignInUser, workspace_id: UUID | None = None) -> None:
    """Makes every following API request come from `user`, in `workspace_id` (or the current one)."""
    _workos().users[user.id] = user
    if workspace_id is not None:
        identity.organization_id = ORGANIZATIONS[workspace_id]
    identity.user = user


def acting_in(workspace_id: UUID) -> None:
    """Makes every following API request act in `workspace_id`, as an admin of it would."""
    signed_in_as(ALEX if workspace_id == ENDURANCE_WORKSPACE_ID else ADMIN_ELSEWHERE, workspace_id)


ADMIN_ELSEWHERE = user_named("Morgan Avery", email="morgan@abc.test")


def _workos() -> FakeWorkOS:
    workos = app.dependency_overrides[get_workos_client]()
    assert isinstance(workos, FakeWorkOS)
    return workos


@pytest.fixture
async def other_workspace(owner_engine: AsyncEngine) -> AsyncIterator[UUID]:
    """A second customer's workspace, empty, with its own WorkOS organization. Removed after the
    test with everything in it."""
    workspace_id = uuid4()
    organization_id = f"org_ABC{workspace_id.hex[:8].upper()}"
    async with owner_engine.begin() as connection:
        await connection.execute(
            text(
                "INSERT INTO workspaces (id, name, slug, workos_organization_id) "
                "VALUES (:id, 'ABC Capital', :slug, :organization)"
            ),
            {
                "id": workspace_id,
                "slug": f"abc-{workspace_id.hex[:8]}",
                "organization": organization_id,
            },
        )
    ORGANIZATIONS[workspace_id] = organization_id
    yield workspace_id
    del ORGANIZATIONS[workspace_id]
