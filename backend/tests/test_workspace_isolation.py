"""Workspace isolation: one customer's CRM can never read, change, or point at another's records.

Endurance (workspace A) gets a full set of records through the API. Then a second customer,
ABC Capital (workspace B), tries every way in: every GET route with A's IDs, edits and deletes of
A's records, B records that reference A's, and finally the database directly, beneath the API.
These tests run as the API's own restricted login, so they prove row-level security itself and not
just the application's filtering. See docs/multi-tenancy.md.
"""

import re
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import ENDURANCE_WORKSPACE_ID
from app.db.session import (
    UnconfinedDatabaseRoleError,
    open_workspace_session,
    verify_role_is_confined,
)
from app.main import app
from app.models import Person
from tests.conftest import acting_in

# Every record A creates carries this in its name, so a leak shows up in any response body.
MARKER = "Zephyrine"


async def post(client: AsyncClient, path: str, body: dict, **kwargs) -> dict:
    response = await client.post(path, json=body, **kwargs)
    assert response.status_code == 201, f"{path}: {response.text}"
    return response.json()


@pytest.fixture
async def endurance_records(client: AsyncClient) -> dict[str, str]:
    """A full set of Endurance records, one of each kind, keyed by the path parameter that names
    them. Created through the API, acting in Endurance."""
    team_member = (await client.get("/api/team-members")).json()[0]["id"]

    fund = await post(
        client,
        "/api/organizations",
        {"name": f"{MARKER} Search", "organization_type": "search_fund"},
    )
    company = await post(
        client,
        "/api/operating-companies",
        {"name": f"{MARKER} Fire & Safety", "search_fund_id": fund["id"]},
    )
    investor = await post(
        client,
        "/api/organizations",
        {"name": f"{MARKER} Capital", "organization_type": "investor", "is_home_firm": True},
    )
    person = await post(
        client,
        "/api/people",
        {
            "first_name": MARKER,
            "last_name": "Searcher",
            "mba_school": f"{MARKER} School of Business",
            "lead_source": f"{MARKER} Conference",
        },
    )
    await post(
        client,
        f"/api/people/{person['id']}/lifecycle/transitions",
        {"stage": "searcher", "organization_id": fund["id"]},
    )
    investment = await post(
        client,
        f"/api/organizations/{fund['id']}/investments",
        {"investor_organization_id": investor["id"], "status": "committed"},
    )
    education = await post(
        client,
        f"/api/people/{person['id']}/education",
        {"degree_type": "undergrad", "school": f"{MARKER} College"},
    )
    employment = await post(
        client,
        f"/api/people/{person['id']}/employment",
        {"employer_name": f"{MARKER} Consulting", "title": "Associate"},
    )
    interaction = await post(
        client,
        f"/api/people/{person['id']}/interactions",
        {"interaction_type": "call", "summary": MARKER, "organization_ids": [fund["id"]]},
    )
    opportunity = await post(
        client,
        f"/api/search-funds/{fund['id']}/opportunities",
        {"target_company_id": company["id"], "notes": MARKER},
    )
    ownership = await post(
        client,
        f"/api/organizations/{fund['id']}/ownership",
        {"owned_organization_id": company["id"], "ownership_percentage": "60"},
    )
    role = await post(
        client,
        f"/api/organizations/{company['id']}/roles",
        {"person_id": person["id"], "role_type": "board_member"},
    )
    return {
        "person_id": person["id"],
        "fund_id": fund["id"],
        "company_id": company["id"],
        "investor_id": investor["id"],
        "investment_id": investment["id"],
        "education_id": education["id"],
        "employment_id": employment["id"],
        "interaction_id": interaction["id"],
        "opportunity_id": opportunity["id"],
        "ownership_id": ownership["id"],
        "role_id": role["id"],
        "team_member_id": team_member,
    }


def assert_nothing_of(records: dict[str, str], body: str, where: str) -> None:
    assert MARKER not in body, f"{where} returned another workspace's data: {body[:300]}"
    for name, record_id in records.items():
        assert record_id not in body, f"{where} returned another workspace's {name}: {body[:300]}"


def fill_path(path: str, records: dict[str, str]) -> str:
    """Puts A's ID into every path parameter. Organization parameters get the kind of organization
    the route serves, so the request in A finds a real record."""

    def organization_for(parameter: str) -> str:
        if parameter == "owned_organization_id" or path.startswith("/api/operating-companies"):
            return records["company_id"]
        return records["fund_id"]

    def replace(match: re.Match[str]) -> str:
        parameter = match.group(1)
        if parameter.endswith("organization_id"):
            return organization_for(parameter)
        key = parameter if parameter in records else None
        assert key, f"No test record for path parameter {{{parameter}}} in {path}; add one above."
        return records[key]

    return re.sub(r"{(\w+)}", replace, path)


def get_routes() -> list[str]:
    """Every GET route. Read from the OpenAPI schema, which lists routes however they're mounted."""
    return sorted(
        path
        for path, operations in app.openapi()["paths"].items()
        if "get" in operations and path.startswith("/api")
    )


QUERY_FOR = {"/api/organizations/investor-matches": {"name": f"{MARKER} Capital"}}


async def test_every_read_route_hides_other_workspaces(
    client: AsyncClient, endurance_records: dict[str, str], other_workspace: UUID
) -> None:
    routes = get_routes()
    assert len(routes) > 20  # Guards against the route list silently coming back empty.

    for route in routes:
        path = fill_path(route, endurance_records)
        params = QUERY_FOR.get(route)

        acting_in(ENDURANCE_WORKSPACE_ID)
        own = await client.get(path, params=params)
        assert own.status_code == 200, f"{path} in its own workspace: {own.text}"

        acting_in(other_workspace)
        foreign = await client.get(path, params=params)
        assert foreign.status_code in (200, 404), f"{path}: {foreign.status_code} {foreign.text}"
        assert_nothing_of(endurance_records, foreign.text, f"GET {path}")


async def test_another_workspace_cannot_change_or_delete_records(
    client: AsyncClient, endurance_records: dict[str, str], other_workspace: UUID
) -> None:
    person, fund = endurance_records["person_id"], endurance_records["fund_id"]
    acting_in(other_workspace)

    attempts = [
        client.patch(f"/api/people/{person}", json={"first_name": "Hijacked"}),
        client.patch(f"/api/organizations/{fund}", json={"name": "Hijacked"}),
        client.patch(f"/api/search-funds/{fund}", json={"gap_search_fund": True}),
        client.patch(
            f"/api/investments/{endurance_records['investment_id']}", json={"status": "passed"}
        ),
        client.patch(f"/api/opportunities/{endurance_records['opportunity_id']}", json={}),
        client.delete(f"/api/interactions/{endurance_records['interaction_id']}"),
        client.delete(f"/api/education/{endurance_records['education_id']}"),
        client.delete(f"/api/employment/{endurance_records['employment_id']}"),
        client.delete(f"/api/ownership/{endurance_records['ownership_id']}"),
        client.delete(f"/api/organizations/roles/{endurance_records['role_id']}"),
        client.delete(f"/api/investments/{endurance_records['investment_id']}"),
        client.delete(f"/api/opportunities/{endurance_records['opportunity_id']}"),
        client.delete(f"/api/people/{person}"),
        client.delete(f"/api/organizations/{endurance_records['company_id']}"),
        client.post(f"/api/people/{person}/lifecycle/undo"),
    ]
    for attempt in attempts:
        response = await attempt
        assert response.status_code == 404, f"{response.request.url}: {response.text}"

    bulk = await client.request("DELETE", "/api/people/bulk", json={"person_ids": [person]})
    assert bulk.status_code in (200, 404), bulk.text
    if bulk.status_code == 200:
        assert bulk.json()["deleted_count"] == 0

    # Nothing in Endurance changed.
    acting_in(ENDURANCE_WORKSPACE_ID)
    read = await client.get(f"/api/people/{person}")
    assert read.status_code == 200
    assert read.json()["first_name"] == MARKER
    assert read.json()["lifecycle_stage"] == "searcher"
    assert (await client.get(f"/api/organizations/{fund}")).json()["name"] == f"{MARKER} Search"
    investments = (await client.get(f"/api/organizations/{fund}/investments")).json()
    assert [row["status"] for row in investments] == ["committed"]
    assert len((await client.get(f"/api/people/{person}/interactions")).json()) == 1


async def test_another_workspace_cannot_reference_records(
    client: AsyncClient, endurance_records: dict[str, str], other_workspace: UUID
) -> None:
    acting_in(other_workspace)
    fund = await post(
        client, "/api/organizations", {"name": "ABC Search", "organization_type": "search_fund"}
    )
    company = await post(client, "/api/operating-companies", {"name": "ABC Holdings"})
    person = await post(client, "/api/people", {"first_name": "Avery", "last_name": "Cole"})

    attempts = [
        client.post(
            f"/api/organizations/{fund['id']}/investments",
            json={"investor_organization_id": endurance_records["investor_id"]},
        ),
        client.post(
            f"/api/people/{person['id']}/lifecycle/transitions",
            json={"stage": "searcher", "organization_id": endurance_records["fund_id"]},
        ),
        client.post(
            f"/api/organizations/{company['id']}/roles",
            json={"person_id": endurance_records["person_id"], "role_type": "board_member"},
        ),
        client.post(
            f"/api/search-funds/{fund['id']}/opportunities",
            json={"target_company_id": endurance_records["company_id"]},
        ),
        client.post(
            f"/api/organizations/{fund['id']}/ownership",
            json={"owned_organization_id": endurance_records["company_id"]},
        ),
        client.post(
            f"/api/people/{person['id']}/employment",
            json={"organization_id": endurance_records["company_id"]},
        ),
    ]
    for attempt in attempts:
        response = await attempt
        assert response.status_code in (404, 409, 422), (
            f"{response.request.url}: {response.status_code} {response.text}"
        )

    # Naming Endurance's team member as the logger is ignored: ABC's activity is logged by ABC's
    # own signed-in user.
    logged = await post(
        client,
        f"/api/people/{person['id']}/interactions",
        {"interaction_type": "call"},
        headers={"X-Acting-Team-Member": endurance_records["team_member_id"]},
    )
    assert logged["logged_by_id"] != endurance_records["team_member_id"]
    assert logged["logged_by_name"] == "Morgan Avery"


async def test_each_workspace_has_its_own_team_roster(
    client: AsyncClient, endurance_records: dict[str, str], other_workspace: UUID
) -> None:
    """Endurance's team is Endurance's alone: ABC's roster holds only ABC's own people (here, the
    admin who just signed in), and its lead picker takes only them."""
    endurance_names = {member["name"] for member in (await client.get("/api/team-members")).json()}
    assert {"Alex Vance", "Sarah Jenkins"} <= endurance_names

    acting_in(other_workspace)
    assert [member["name"] for member in (await client.get("/api/team-members")).json()] == [
        "Morgan Avery"
    ]

    person = {"first_name": "Avery", "last_name": "Cole"}
    refused = await client.post("/api/people", json={**person, "leads": ["Alex Vance"]})
    assert refused.status_code == 422
    assert "Alex Vance" in refused.text


async def test_names_are_unique_per_workspace_not_globally(
    client: AsyncClient, endurance_records: dict[str, str], other_workspace: UUID
) -> None:
    """Endurance's school and lead source neither block nor show up in ABC's CRM."""
    acting_in(other_workspace)
    person = await post(
        client,
        "/api/people",
        {
            "first_name": "Avery",
            "last_name": "Cole",
            "mba_school": f"{MARKER} School of Business",
            "lead_source": f"{MARKER} Conference",
        },
    )
    assert person["mba_school"] == f"{MARKER} School of Business"
    assert person["lead_source"] == f"{MARKER} Conference"


async def test_the_database_refuses_cross_workspace_references(
    session_factory: async_sessionmaker[AsyncSession],
    endurance_records: dict[str, str],
    other_workspace: UUID,
) -> None:
    """Beneath the API: even a raw insert in ABC's workspace can't point at an Endurance row."""
    async with open_workspace_session(session_factory, other_workspace) as session:
        organization_id = await session.scalar(
            text(
                "INSERT INTO organizations (id, name, organization_type, status) "
                "VALUES (gen_random_uuid(), 'ABC Holdings', 'OPERATING_COMPANY', 'active') "
                "RETURNING id"
            )
        )
        with pytest.raises(IntegrityError, match="fk_organization_roles_person_id"):
            await session.execute(
                text(
                    "INSERT INTO organization_roles (id, person_id, organization_id, role_type) "
                    "VALUES (gen_random_uuid(), :person, :organization, 'BOARD_MEMBER')"
                ),
                {"person": endurance_records["person_id"], "organization": organization_id},
            )


async def test_the_database_refuses_writes_into_another_workspace(
    session_factory: async_sessionmaker[AsyncSession], other_workspace: UUID
) -> None:
    async with open_workspace_session(session_factory, other_workspace) as session:
        with pytest.raises(DBAPIError, match="row-level security"):
            await session.execute(
                text(
                    "INSERT INTO people (id, workspace_id, first_name, last_name) "
                    "VALUES (gen_random_uuid(), :endurance, 'Planted', 'Record')"
                ),
                {"endurance": ENDURANCE_WORKSPACE_ID},
            )


async def test_a_session_without_a_workspace_sees_and_writes_nothing(
    session_factory: async_sessionmaker[AsyncSession], endurance_records: dict[str, str]
) -> None:
    unscoped = async_sessionmaker(session_factory.kw["bind"], expire_on_commit=False)
    async with unscoped() as session:
        assert await session.scalar(select(func.count()).select_from(Person)) == 0
        assert (await session.scalars(text("SELECT id FROM workspaces"))).all() == []
        with pytest.raises(DBAPIError, match="row-level security"):
            session.add(Person(id=uuid4(), first_name="No", last_name="Workspace"))
            await session.flush()


async def test_every_table_is_protected(owner_engine: AsyncEngine) -> None:
    """Fails for any table added without workspace scoping, a policy, or the app role's grants —
    so the next table someone adds can't quietly be shared by every customer."""
    async with owner_engine.connect() as connection:
        tables = (
            await connection.execute(
                text(
                    """
                    SELECT c.relname AS name,
                           c.relrowsecurity AS rls,
                           EXISTS (SELECT 1 FROM pg_policies p
                                    WHERE p.schemaname = 'public' AND p.tablename = c.relname
                                      AND p.policyname = 'workspace_isolation') AS has_policy,
                           (SELECT a.attnotnull AND pg_get_expr(d.adbin, d.adrelid)
                                                    = 'crm_current_workspace_id()'
                              FROM pg_attribute a
                              LEFT JOIN pg_attrdef d
                                ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                             WHERE a.attrelid = c.oid AND a.attname = 'workspace_id'
                               AND NOT a.attisdropped) AS scoped,
                           has_table_privilege('crm_app', c.oid, 'SELECT') AS can_read,
                           has_table_privilege('crm_app', c.oid, 'INSERT, UPDATE, DELETE')
                               AS can_write
                    FROM pg_class c
                    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
                    """
                )
            )
        ).all()

    by_name = {table.name: table for table in tables}
    assert by_name.pop("alembic_version").can_read is False
    workspaces = by_name.pop("workspaces")
    assert workspaces.rls and workspaces.has_policy and workspaces.can_read
    assert not workspaces.can_write, "Only platform tooling creates or changes workspaces."

    assert len(by_name) >= 21
    for name, table in by_name.items():
        assert table.scoped, f"{name}: workspace_id must be NOT NULL, defaulting to the workspace"
        assert table.rls, f"{name}: row-level security is not enabled"
        assert table.has_policy, f"{name}: no workspace_isolation policy"
        assert table.can_read and table.can_write, f"{name}: crm_app lacks read/write grants"


async def test_the_api_refuses_a_login_that_bypasses_row_level_security(
    session_factory: async_sessionmaker[AsyncSession], owner_engine: AsyncEngine
) -> None:
    async with session_factory.kw["bind"].connect() as connection:
        await verify_role_is_confined(connection)  # The API's own login: allowed.

    async with owner_engine.connect() as connection:
        with pytest.raises(UnconfinedDatabaseRoleError, match="row-level security"):
            await verify_role_is_confined(connection)
