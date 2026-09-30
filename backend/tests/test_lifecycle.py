from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


async def create_org(client: AsyncClient, name: str, organization_type: str) -> str:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def create_person(client: AsyncClient, lifecycle: dict, **fields) -> dict:
    response = await client.post(
        "/api/people",
        json={"first_name": "Sarah", "last_name": "Chen", "lifecycle": lifecycle, **fields},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def move(client: AsyncClient, person_id: str, **body) -> dict:
    response = await client.post(f"/api/people/{person_id}/lifecycle/transitions", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def stages(person: dict) -> list[tuple[int, str, bool]]:
    return [(p["sequence"], p["stage"], p["is_current"]) for p in person["lifecycle"]]


async def test_new_person_defaults_to_prospect(client: AsyncClient) -> None:
    response = await client.post("/api/people", json={"first_name": "Pat", "last_name": "Lee"})
    assert response.status_code == 201
    person = response.json()
    assert person["lifecycle_stage"] == "prospect"
    assert stages(person) == [(1, "prospect", True)]


async def test_prospect_keeps_score_on_its_period(client: AsyncClient) -> None:
    person = await create_person(client, {"stage": "prospect", "prospect_score": 4})
    assert person["prospect_score"] == 4
    assert person["lifecycle"][0]["prospect_score"] == 4


async def test_searcher_requires_a_search_fund(client: AsyncClient) -> None:
    company = await create_org(client, "ABC Fire", "operating_company")

    missing = await client.post(
        "/api/people",
        json={"first_name": "A", "last_name": "B", "lifecycle": {"stage": "searcher"}},
    )
    wrong_type = await client.post(
        "/api/people",
        json={
            "first_name": "A",
            "last_name": "B",
            "lifecycle": {"stage": "searcher", "organization_id": company},
        },
    )
    unknown = await client.post(
        "/api/people",
        json={
            "first_name": "A",
            "last_name": "B",
            "lifecycle": {"stage": "searcher", "organization_id": str(uuid4())},
        },
    )

    assert missing.status_code == 422
    assert "search fund" in missing.json()["detail"]
    assert wrong_type.status_code == 422
    assert "is not a search fund" in wrong_type.json()["detail"]
    assert unknown.status_code == 422


async def test_exited_operator_is_created_with_known_history(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    company = await create_org(client, "ABC Fire", "operating_company")

    person = await create_person(
        client,
        {"stage": "exited_operator", "organization_id": company, "search_fund_id": fund},
    )

    assert person["lifecycle_stage"] == "exited_operator"
    assert stages(person) == [
        (1, "searcher", False),
        (2, "operator", False),
        (3, "exited_operator", True),
    ]
    assert [p["organization_name"] for p in person["lifecycle"]] == [
        "Summit Search",
        "ABC Fire",
        "ABC Fire",
    ]


async def test_full_journey_records_every_stage(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    company = await create_org(client, "ABC Fire", "operating_company")
    person = await create_person(client, {"stage": "prospect", "prospect_score": 5})

    await move(
        client, person["id"], stage="searcher", organization_id=fund, effective_on="2024-01-15"
    )
    await move(
        client, person["id"], stage="operator", organization_id=company, effective_on="2026-03-01"
    )
    final = await move(
        client,
        person["id"],
        stage="exited_operator",
        organization_id=company,
        effective_on="2026-09-15",
        note="Sold to strategic buyer",
    )

    assert final["lifecycle_stage"] == "exited_operator"
    assert final["prospect_score"] is None
    history = final["lifecycle"]
    assert stages(final) == [
        (1, "prospect", False),
        (2, "searcher", False),
        (3, "operator", False),
        (4, "exited_operator", True),
    ]
    # Each period ends the day the next one starts.
    assert [(p["started_on"], p["ended_on"]) for p in history] == [
        (None, "2024-01-15"),
        ("2024-01-15", "2026-03-01"),
        ("2026-03-01", "2026-09-15"),
        ("2026-09-15", None),
    ]
    # The prospect period still carries the score it had; history is not rewritten.
    assert history[0]["prospect_score"] == 5
    assert history[3]["note"] == "Sold to strategic buyer"

    lifecycle = await client.get(f"/api/people/{person['id']}/lifecycle")
    assert lifecycle.json() == history


async def test_recording_an_acquisition_marks_the_fund_acquired_and_undo_reverts_it(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Services", "operating_company")
    person = await create_person(client, {"stage": "prospect"})
    await move(client, person["id"], stage="searcher", organization_id=fund, effective_on="2026-01-15")

    await move(
        client, person["id"], stage="operator", organization_id=company, effective_on="2026-09-01"
    )

    acquired = (await client.get(f"/api/search-funds/{fund}")).json()
    assert acquired["phase"] == "acquired"
    assert acquired["search_end_date"] == "2026-09-01"
    assert acquired["operating_company_id"] == company
    company_org = (await client.get(f"/api/organizations/{company}")).json()
    assert company_org["parent_organization_id"] == fund

    undone = await client.post(f"/api/people/{person['id']}/lifecycle/undo")
    assert undone.status_code == 200

    reverted = (await client.get(f"/api/search-funds/{fund}")).json()
    assert reverted["phase"] == "searching"
    assert reverted["search_end_date"] is None
    assert reverted["operating_company_id"] is None
    company_org = (await client.get(f"/api/organizations/{company}")).json()
    assert company_org["parent_organization_id"] is None


@pytest.mark.parametrize(
    ("body", "status_code", "message"),
    [
        ({"stage": "prospect"}, 409, "already a prospect"),
        ({"stage": "exited_operator"}, 409, "Cannot move from prospect to exited_operator"),
        ({"stage": "searcher"}, 422, "must have a search fund"),
        ({"stage": "searcher", "prospect_score": 3}, 422, None),
    ],
)
async def test_illegal_transitions_are_rejected(
    client: AsyncClient, body: dict, status_code: int, message: str | None
) -> None:
    person = await create_person(client, {"stage": "prospect"})
    if body.get("prospect_score") is not None:
        body["organization_id"] = await create_org(client, "Fund", "search_fund")

    response = await client.post(f"/api/people/{person['id']}/lifecycle/transitions", json=body)

    assert response.status_code == status_code, response.text
    if message:
        assert message in response.json()["detail"]
    unchanged = (await client.get(f"/api/people/{person['id']}")).json()
    assert stages(unchanged) == [(1, "prospect", True)]


async def test_transition_cannot_predate_current_stage(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    company = await create_org(client, "ABC Fire", "operating_company")
    person = await create_person(client, {"stage": "prospect"})
    await move(
        client, person["id"], stage="searcher", organization_id=fund, effective_on="2025-06-01"
    )

    response = await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "operator", "organization_id": company, "effective_on": "2025-01-01"},
    )

    assert response.status_code == 422
    assert "before the current stage began" in response.json()["detail"]


async def test_undo_reopens_the_previous_stage(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    person = await create_person(client, {"stage": "prospect", "prospect_score": 2})
    await move(client, person["id"], stage="searcher", organization_id=fund)

    undone = await client.post(f"/api/people/{person['id']}/lifecycle/undo")

    assert undone.status_code == 200
    body = undone.json()
    assert body["lifecycle_stage"] == "prospect"
    assert body["prospect_score"] == 2
    assert stages(body) == [(1, "prospect", True)]
    assert body["lifecycle"][0]["ended_on"] is None

    nothing_left = await client.post(f"/api/people/{person['id']}/lifecycle/undo")
    assert nothing_left.status_code == 409


async def test_transitions_capture_who_made_them(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    person = await create_person(client, {"stage": "prospect"})
    team = (await client.get("/api/team-members")).json()
    actor = team[0]

    updated = await move(
        client, person["id"], stage="searcher", organization_id=fund, actor_id=actor["id"]
    )

    current = next(p for p in updated["lifecycle"] if p["is_current"])
    assert current["created_by_name"] == actor["name"]
    # The very first (prospect) period was never given an actor, so it has none.
    assert updated["lifecycle"][0]["created_by_name"] is None


async def test_transition_rejects_a_future_date(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    person = await create_person(client, {"stage": "prospect"})

    response = await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "searcher", "organization_id": fund, "effective_on": "2099-01-01"},
    )

    assert response.status_code == 422
    assert "future" in response.json()["detail"]


async def test_undo_writes_a_correction_audit_record(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    person = await create_person(client, {"stage": "prospect"})
    team = (await client.get("/api/team-members")).json()
    actor = team[0]
    await move(client, person["id"], stage="searcher", organization_id=fund)

    undone = await client.post(
        f"/api/people/{person['id']}/lifecycle/undo", json={"actor_id": actor["id"]}
    )
    assert undone.status_code == 200

    # The reversed Searcher period is gone from the real history...
    assert stages(undone.json()) == [(1, "prospect", True)]

    # ...but a correction record proves it happened and who reversed it. lifecycle_corrections
    # isn't exposed over the API yet, so this reads the table directly.
    async with session_factory() as session:
        row = (
            await session.execute(
                text(
                    "SELECT reversed_stage, restored_stage, performed_by_id "
                    "FROM lifecycle_corrections WHERE person_id = :person_id"
                ),
                {"person_id": person["id"]},
            )
        ).one()
    assert row.reversed_stage == "SEARCHER"
    assert row.restored_stage == "PROSPECT"
    assert str(row.performed_by_id) == actor["id"]


async def test_list_filters_and_counts_use_current_stage_only(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    company = await create_org(client, "ABC Fire", "operating_company")
    await create_person(client, {"stage": "prospect"}, first_name="Pat")
    searcher = await create_person(client, {"stage": "prospect"}, first_name="Sam")
    await move(client, searcher["id"], stage="searcher", organization_id=fund)
    await create_person(
        client,
        {"stage": "operator", "organization_id": company, "search_fund_id": fund},
        first_name="Olive",
    )

    everyone = (await client.get("/api/people")).json()
    searchers = (await client.get("/api/people", params={"lifecycle_stage": "searcher"})).json()
    by_stage = (await client.get("/api/people", params={"sort": "lifecycle_stage_asc"})).json()

    # Olive was a searcher once, but only her current stage counts.
    assert everyone["lifecycle_counts"] == {"prospect": 1, "searcher": 1, "operator": 1}
    assert [p["first_name"] for p in searchers["items"]] == ["Sam"]
    assert [p["lifecycle_stage"] for p in by_stage["items"]] == ["prospect", "searcher", "operator"]


async def test_prospect_score_edits_apply_only_to_prospects(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    prospect = await create_person(client, {"stage": "prospect"})
    searcher = await create_person(client, {"stage": "searcher", "organization_id": fund})

    scored = await client.patch(f"/api/people/{prospect['id']}", json={"prospect_score": 3})
    rejected = await client.patch(f"/api/people/{searcher['id']}", json={"prospect_score": 3})
    cleared_noop = await client.patch(
        f"/api/people/{searcher['id']}", json={"prospect_score": None, "country": "Spain"}
    )

    assert scored.json()["prospect_score"] == 3
    assert rejected.status_code == 409
    assert cleared_noop.status_code == 200
    assert cleared_noop.json()["country"] == "Spain"


async def test_lifecycle_roles_are_rejected_in_roles(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    response = await client.post(
        "/api/people",
        json={
            "first_name": "A",
            "last_name": "B",
            "roles": [{"organization_id": fund, "role_type": "searcher"}],
        },
    )
    assert response.status_code == 422


async def test_deleting_a_person_removes_their_history(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(client, {"stage": "prospect"})
    assert (await client.delete(f"/api/people/{person['id']}")).status_code == 204

    async with session_factory() as session:
        remaining = await session.scalar(text("SELECT count(*) FROM person_lifecycle_periods"))
    assert remaining == 0


async def test_database_allows_only_one_current_period(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(client, {"stage": "prospect"})

    async with session_factory() as session:
        with pytest.raises(IntegrityError, match="uq_person_lifecycle_periods_one_current"):
            await session.execute(
                text(
                    "INSERT INTO person_lifecycle_periods (id, person_id, sequence, stage, is_current) "
                    "VALUES (gen_random_uuid(), :person_id, 2, 'PROSPECT', true)"
                ),
                {"person_id": person["id"]},
            )


async def test_database_rejects_a_searcher_without_an_organization(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(client, {"stage": "prospect"})

    async with session_factory() as session:
        with pytest.raises(IntegrityError, match="organization_matches_stage"):
            await session.execute(
                text(
                    "INSERT INTO person_lifecycle_periods (id, person_id, sequence, stage, is_current) "
                    "VALUES (gen_random_uuid(), :person_id, 2, 'SEARCHER', false)"
                ),
                {"person_id": person["id"]},
            )
