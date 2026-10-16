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
    await move(
        client, person["id"], stage="searcher", organization_id=fund, effective_on="2026-01-15"
    )

    await move(
        client, person["id"], stage="operator", organization_id=company, effective_on="2026-09-01"
    )

    acquired = (await client.get(f"/api/search-funds/{fund}")).json()
    assert acquired["phase"] == "acquired"
    assert acquired["search_end_date"] == "2026-09-01"
    assert [c["organization_id"] for c in acquired["portfolio_companies"]] == [company]
    assert acquired["portfolio_companies"][0]["acquired_on"] == "2026-09-01"
    company_org = (await client.get(f"/api/organizations/{company}")).json()
    assert company_org["parent_organization_id"] == fund

    undone = await client.post(f"/api/people/{person['id']}/lifecycle/undo")
    assert undone.status_code == 200

    reverted = (await client.get(f"/api/search-funds/{fund}")).json()
    assert reverted["phase"] == "searching"
    assert reverted["search_end_date"] is None
    assert reverted["portfolio_companies"] == []
    company_org = (await client.get(f"/api/organizations/{company}")).json()
    assert company_org["parent_organization_id"] is None
    assert company_org["acquired_on"] is None


async def test_a_fund_can_acquire_more_than_one_operating_company_over_time(
    client: AsyncClient,
) -> None:
    """A second acquisition, brought in by a searcher who joins later, doesn't disturb the first."""
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company_one = await create_org(client, "ABC Services", "operating_company")
    company_two = await create_org(client, "XYZ Logistics", "operating_company")
    first = await create_person(client, {"stage": "prospect"}, first_name="Sarah", last_name="Chen")
    await move(
        client, first["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )
    await move(
        client,
        first["id"],
        stage="operator",
        organization_id=company_one,
        effective_on="2025-09-01",
    )

    fund_after_first = (await client.get(f"/api/search-funds/{fund}")).json()
    assert fund_after_first["phase"] == "acquired"
    assert fund_after_first["search_end_date"] == "2025-09-01"
    assert [c["organization_id"] for c in fund_after_first["portfolio_companies"]] == [company_one]

    # A second searcher joins the same fund afterward and brings in a second company; the first
    # searcher is already an operator (not a *current* searcher), so there's no conflict.
    second = await create_person(
        client, {"stage": "prospect"}, first_name="Marcus", last_name="Reed"
    )
    await move(
        client, second["id"], stage="searcher", organization_id=fund, effective_on="2025-10-01"
    )
    await move(
        client,
        second["id"],
        stage="operator",
        organization_id=company_two,
        effective_on="2026-01-01",
    )

    fund_after_second = (await client.get(f"/api/search-funds/{fund}")).json()
    assert fund_after_second["phase"] == "acquired"
    # The fund's search ended at the *first* acquisition — a later one doesn't push that date out.
    assert fund_after_second["search_end_date"] == "2025-09-01"
    assert {c["organization_id"] for c in fund_after_second["portfolio_companies"]} == {
        company_one,
        company_two,
    }
    # Each company still carries its own true acquisition date.
    by_id = {
        c["organization_id"]: c["acquired_on"] for c in fund_after_second["portfolio_companies"]
    }
    assert by_id[company_one] == "2025-09-01"
    assert by_id[company_two] == "2026-01-01"

    # Undoing the second acquisition shouldn't revert a fund that still owns the first company.
    undone_second = await client.post(f"/api/people/{second['id']}/lifecycle/undo")
    assert undone_second.status_code == 200
    still_acquired = (await client.get(f"/api/search-funds/{fund}")).json()
    assert still_acquired["phase"] == "acquired"
    assert [c["organization_id"] for c in still_acquired["portfolio_companies"]] == [company_one]


async def test_partnered_searchers_together_become_operators_of_an_acquired_company(
    client: AsyncClient,
) -> None:
    """A fund can't own a company while one of its searchers is still just searching it — a person
    can only hold one current lifecycle stage, so this can't be represented by one partner
    "splitting off" with their own acquisition while the other stays behind. Attaching the company
    to the fund directly moves every current searcher there to Operator together.
    """
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company_one = await create_org(client, "ABC Services", "operating_company")
    company_two = await create_org(client, "XYZ Logistics", "operating_company")
    partner_one = await create_person(
        client, {"stage": "prospect"}, first_name="Sarah", last_name="Chen"
    )
    partner_two = await create_person(
        client, {"stage": "prospect"}, first_name="Marcus", last_name="Reed"
    )
    await move(
        client, partner_one["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )
    await move(
        client, partner_two["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )

    first = await client.post(
        f"/api/search-funds/{fund}/portfolio-companies",
        json={"operating_company_id": company_one, "effective_on": "2025-09-01"},
    )
    assert first.status_code == 201, first.text
    assert [c["organization_id"] for c in first.json()["portfolio_companies"]] == [company_one]

    # Both partners became operators together — neither is left "still searching" a fund that has
    # already acquired something.
    for partner in (partner_one, partner_two):
        current = (await client.get(f"/api/people/{partner['id']}")).json()
        assert current["lifecycle_stage"] == "operator"

    # A second company can still be attached; neither partner is a current searcher anymore (both
    # are already operators of the first company), so it's simply added with no one to promote.
    second = await client.post(
        f"/api/search-funds/{fund}/portfolio-companies",
        json={"operating_company_id": company_two, "effective_on": "2025-10-01"},
    )
    assert second.status_code == 201, second.text
    assert {c["organization_id"] for c in second.json()["portfolio_companies"]} == {
        company_one,
        company_two,
    }


async def test_one_searchers_own_transition_promotes_a_fellow_searcher_too(
    client: AsyncClient,
) -> None:
    """The promotion isn't limited to the fund-level "Add Portfolio Company" action — it also
    fires when a single partner records their own acquisition on the Person side."""
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Services", "operating_company")
    partner_one = await create_person(
        client, {"stage": "prospect"}, first_name="Sarah", last_name="Chen"
    )
    partner_two = await create_person(
        client, {"stage": "prospect"}, first_name="Marcus", last_name="Reed"
    )
    await move(
        client, partner_one["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )
    await move(
        client, partner_two["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )

    await move(
        client,
        partner_one["id"],
        stage="operator",
        organization_id=company,
        effective_on="2025-09-01",
    )

    for partner in (partner_one, partner_two):
        current = (await client.get(f"/api/people/{partner['id']}")).json()
        assert current["lifecycle_stage"] == "operator"


async def test_undoing_one_promoted_partners_transition_keeps_the_company_linked_for_the_other(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Services", "operating_company")
    partner_one = await create_person(
        client, {"stage": "prospect"}, first_name="Sarah", last_name="Chen"
    )
    partner_two = await create_person(
        client, {"stage": "prospect"}, first_name="Marcus", last_name="Reed"
    )
    await move(
        client, partner_one["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )
    await move(
        client, partner_two["id"], stage="searcher", organization_id=fund, effective_on="2025-01-15"
    )
    await move(
        client,
        partner_one["id"],
        stage="operator",
        organization_id=company,
        effective_on="2025-09-01",
    )

    undone = await client.post(f"/api/people/{partner_one['id']}/lifecycle/undo")
    assert undone.status_code == 200
    assert (await client.get(f"/api/people/{partner_one['id']}")).json()[
        "lifecycle_stage"
    ] == "searcher"

    # partner_two is still this company's operator, so the fund must still show it as acquired —
    # undoing one partner's mistaken transition shouldn't sever the other's real acquisition.
    assert (await client.get(f"/api/people/{partner_two['id']}")).json()[
        "lifecycle_stage"
    ] == "operator"
    fund_after = (await client.get(f"/api/search-funds/{fund}")).json()
    assert fund_after["phase"] == "acquired"
    assert [c["organization_id"] for c in fund_after["portfolio_companies"]] == [company]
    company_org = (await client.get(f"/api/organizations/{company}")).json()
    assert company_org["parent_organization_id"] == fund


async def test_attaching_a_non_operating_company_is_refused(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    advisor = await create_org(client, "Advisor Co", "advisor")

    response = await client.post(
        f"/api/search-funds/{fund}/portfolio-companies",
        json={"operating_company_id": advisor},
    )
    assert response.status_code == 422
    assert "not an operating company" in response.json()["detail"]


async def fund_activity(client: AsyncClient, fund_id: str) -> list[dict]:
    response = await client.get(f"/api/organizations/{fund_id}/interactions")
    assert response.status_code == 200, response.text
    return response.json()


async def test_recording_an_acquisition_logs_activity_on_the_fund(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Services", "operating_company")
    person = await create_person(
        client, {"stage": "prospect"}, first_name="Sarah", last_name="Chen"
    )
    await move(
        client, person["id"], stage="searcher", organization_id=fund, effective_on="2026-01-15"
    )
    await move(
        client, person["id"], stage="operator", organization_id=company, effective_on="2026-09-01"
    )

    activity = await fund_activity(client, fund)
    assert len(activity) == 1
    assert "Acquisition recorded" in activity[0]["summary"]
    assert "Sarah Chen" in activity[0]["summary"]
    assert activity[0]["person_id"] == person["id"]


async def test_concluding_a_search_returns_searchers_to_prospect_and_closes_the_fund(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    person = await create_person(
        client, {"stage": "prospect"}, first_name="Sarah", last_name="Chen"
    )
    await move(
        client, person["id"], stage="searcher", organization_id=fund, effective_on="2026-01-15"
    )

    response = await client.post(
        f"/api/search-funds/{fund}/conclude",
        json={
            "effective_on": "2026-09-15",
            "reason": "No suitable deal found",
            "notes": "Wrapping up.",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["phase"] == "closed"
    assert body["search_end_date"] == "2026-09-15"

    updated_person = (await client.get(f"/api/people/{person['id']}")).json()
    assert updated_person["lifecycle_stage"] == "prospect"

    activity = await fund_activity(client, fund)
    assert len(activity) == 1
    assert "returned to the prospect pool" in activity[0]["summary"]
    assert "Reason: No suitable deal found" in activity[0]["summary"]
    assert "Wrapping up." in activity[0]["summary"]


async def test_concluding_a_search_with_no_searchers_is_fine(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    response = await client.post(f"/api/search-funds/{fund}/conclude", json={})
    assert response.status_code == 200, response.text
    assert response.json()["phase"] == "closed"
    assert await fund_activity(client, fund) == []


async def test_a_fund_with_an_operating_company_cannot_be_concluded(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Services", "operating_company")
    person = await create_person(client, {"stage": "prospect"})
    await move(
        client, person["id"], stage="searcher", organization_id=fund, effective_on="2026-01-15"
    )
    await move(
        client, person["id"], stage="operator", organization_id=company, effective_on="2026-09-01"
    )

    response = await client.post(f"/api/search-funds/{fund}/conclude", json={})
    assert response.status_code == 422
    assert "already acquired" in response.json()["detail"]


async def test_an_already_concluded_search_cannot_be_concluded_again(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    first = await client.post(f"/api/search-funds/{fund}/conclude", json={})
    assert first.status_code == 200, first.text

    second = await client.post(f"/api/search-funds/{fund}/conclude", json={})
    assert second.status_code == 422
    assert "already concluded" in second.json()["detail"]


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

    # The actor is whoever is signed in (Alex Vance, the first on the roster), never a field.
    updated = await move(client, person["id"], stage="searcher", organization_id=fund)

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

    undone = await client.post(f"/api/people/{person['id']}/lifecycle/undo")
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
    # A separate fund for Olive: sharing Sam's fund would promote him to operator too (see
    # test_one_searchers_own_transition_promotes_a_fellow_searcher_too), which isn't what this
    # test is checking.
    olives_fund = await create_org(client, "Founders Search", "search_fund")
    company = await create_org(client, "ABC Fire", "operating_company")
    await create_person(client, {"stage": "prospect"}, first_name="Pat")
    searcher = await create_person(client, {"stage": "prospect"}, first_name="Sam")
    await move(client, searcher["id"], stage="searcher", organization_id=fund)
    await create_person(
        client,
        {"stage": "operator", "organization_id": company, "search_fund_id": olives_fund},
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
