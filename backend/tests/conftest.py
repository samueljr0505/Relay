"""Integration test harness. Tests run against a real, disposable Postgres database.

    TEST_DATABASE_URL=postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm_test \\
        PYTHONPATH=. ../.venv/bin/pytest

The database is migrated to head with Alembic (so the migrations are exercised too) and every
table is truncated after each test. Never point this at a database whose data you want to keep.
"""

import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
if TEST_DATABASE_URL:
    # Must be set before `app` is imported: settings and the Alembic env read it at import time.
    os.environ["DATABASE_URL"] = TEST_DATABASE_URL

from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from alembic import command
from app.db.session import get_db_session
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


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> None:
    if not TEST_DATABASE_URL:
        return
    command.upgrade(alembic_config(), "head")


@pytest.fixture
async def session_factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    # NullPool: each test runs on its own event loop, and pooled asyncpg connections cannot
    # cross loops.
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    yield async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as connection:
        await connection.execute(
            # CASCADE also empties every table that points at these (education, leads, targets,
            # interactions, ...). team_members is left alone: the migration seeds the roster.
            text(
                "TRUNCATE people, organizations, schools, lead_sources, industries, "
                "investments, ownership_relationships CASCADE"
            )
        )
    await engine.dispose()


@pytest.fixture
async def client(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncClient]:
    async def override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db_session] = override_session
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield http
    app.dependency_overrides.clear()
