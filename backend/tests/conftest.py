"""Integration test harness. Tests run against a real, disposable Postgres database.

    TEST_DATABASE_URL=postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm_test \\
        PYTHONPATH=. ../.venv/bin/pytest

`TEST_DATABASE_URL` is the schema owner. It migrates the database to head (so the migrations are
exercised too), creates the `crm_app_test` login, and clears the data after each test. The API under
test connects as `crm_app_test`, exactly as production connects as a `crm_app` login, so every test
runs under row-level security. Never point this at a database whose data you want to keep.
"""

import asyncio
import os
from collections.abc import AsyncIterator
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

from alembic.config import Config
from fastapi import Depends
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
from app.core.config import ENDURANCE_WORKSPACE_ID, settings
from app.db.session import (
    WORKSPACE_ID_KEY,
    current_workspace_id,
    get_db_session,
    open_workspace_session,
)
from app.main import app

ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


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


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> None:
    if not TEST_DATABASE_URL:
        return
    command.upgrade(alembic_config(), "head")
    asyncio.run(create_app_login())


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
        await connection.execute(
            text("DELETE FROM team_members WHERE workspace_id <> :endurance"), endurance
        )
        await connection.execute(text("DELETE FROM workspaces WHERE id <> :endurance"), endurance)


@pytest.fixture
async def client(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncClient]:
    """The API, acting in the Endurance workspace unless a test switches it (see `acting_in`)."""

    async def override_session(
        workspace_id: UUID = Depends(current_workspace_id),
    ) -> AsyncIterator[AsyncSession]:
        async with open_workspace_session(session_factory, workspace_id) as session:
            yield session

    app.dependency_overrides[get_db_session] = override_session
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http
    app.dependency_overrides.clear()


def acting_in(workspace_id: UUID) -> None:
    """Makes every following API request act in `workspace_id`, as a user of it would."""
    app.dependency_overrides[current_workspace_id] = lambda: workspace_id


@pytest.fixture
async def other_workspace(owner_engine: AsyncEngine) -> UUID:
    """A second customer's workspace, empty. Removed after the test with everything in it."""
    workspace_id = uuid4()
    async with owner_engine.begin() as connection:
        await connection.execute(
            text("INSERT INTO workspaces (id, name, slug) VALUES (:id, 'ABC Capital', :slug)"),
            {"id": workspace_id, "slug": f"abc-{workspace_id.hex[:8]}"},
        )
    return workspace_id
