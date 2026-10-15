"""Operating Company semantics: the controlled sector, the single atomic acquisition workflow
(shared by Add Company and the Search Fund side), unknown dates, investor rules, operator and board
history, and activities that link several organizations."""

from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.services.sectors import SECTORS

MISSING_ID = "00000000-0000-0000-0000-000000000000"


async def create_org(client: AsyncClient, name: str, organization_type: str, **fields) -> dict:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_searcher(client: AsyncClient, fund_id: str, first: str = "Sarah") -> dict:
    response = await client.post(
        "/api/people",
        json={"first_name": first, "last_name": "Chen", "lifecycle": {"stage": "prospect"}},
    )
    assert response.status_code == 201, response.text
    person = response.json()
    moved = await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "searcher", "organization_id": fund_id, "effective_on": "2025-01-15"},
    )
    assert moved.status_code == 201, moved.text
    return person


async def add_company(client: AsyncClient, **fields) -> dict:
    response = await client.post("/api/operating-companies", json={"name": "ABC Fire", **fields})
    assert response.status_code == 201, response.text
    return response.json()


async def fund_state(client: AsyncClient, fund_id: str) -> dict:
    response = await client.get(f"/api/search-funds/{fund_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def current_stage(client: AsyncClient, person_id: str) -> str:
    return (await client.get(f"/api/people/{person_id}")).json()["lifecycle_stage"]


async def company_row(client: AsyncClient, company_id: str) -> dict:
    rows = (await client.get("/api/operating-companies")).json()
    return next(row for row in rows if row["organization_id"] == company_id)


# ---------------------------------------------------------------- sector and industry detail


async def test_sectors_are_exactly_the_controlled_list(client: AsyncClient) -> None:
    response = await client.get("/api/operating-companies/sectors")
    assert response.json() == list(SECTORS)
    assert len(SECTORS) == 16
    assert "Waste Management" in SECTORS and "Travel & Entertainment" in SECTORS


async def test_sector_is_validated_and_industry_detail_is_free_text(client: AsyncClient) -> None:
    refused = await client.post(
        "/api/operating-companies", json={"name": "Odd Co", "sector": "Space Pirates"}
    )
    assert refused.status_code == 422

    company = await add_company(
        client, sector="business services", industry_detail="Commercial fire alarm inspection"
    )
    assert company["industry"] == "Business Services"
    assert company["industry_detail"] == "Commercial fire alarm inspection"

    # Edits go through the same control, but an unchanged legacy value is never blocked.
    bad = await client.patch(f"/api/organizations/{company['id']}", json={"industry": "Nope"})
    assert bad.status_code == 422
    detail = await client.patch(
        f"/api/organizations/{company['id']}", json={"industry_detail": "Updated"}
    )
    assert detail.status_code == 200 and detail.json()["industry_detail"] == "Updated"


async def test_a_company_needs_only_a_name_and_location_may_be_empty(client: AsyncClient) -> None:
    company = await add_company(client)
    assert company["industry"] is None and company["headquarters_city"] is None
    assert company["parent_organization_id"] is None and company["acquired_on"] is None
    assert company["status"] == "active"

    with_location = await add_company(
        client, name="Located", headquarters_city="Nashville", headquarters_state_region="TN"
    )
    assert with_location["headquarters_display"] == "Nashville, TN"


# ---------------------------------------------------------------- the acquisition workflow


async def test_add_company_acquired_by_a_fund_runs_the_whole_workflow(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    team = (await client.get("/api/team-members")).json()

    company = await add_company(
        client, search_fund_id=fund["id"], acquired_on="2025-09-01", actor_id=team[0]["id"]
    )
    assert company["parent_organization_id"] == fund["id"]
    assert company["acquired_on"] == "2025-09-01"

    state = await fund_state(client, fund["id"])
    assert state["phase"] == "acquired"
    assert state["search_end_date"] == "2025-09-01"
    assert [c["organization_id"] for c in state["portfolio_companies"]] == [company["id"]]

    # The searcher became an operator, with their searcher history intact.
    assert await current_stage(client, searcher["id"]) == "operator"
    person = (await client.get(f"/api/people/{searcher['id']}")).json()
    assert [p["stage"] for p in person["lifecycle"]] == ["prospect", "searcher", "operator"]
    row = await company_row(client, company["id"])
    assert [o["person_id"] for o in row["operators"]] == [searcher["id"]]
    assert row["parent_organization_name"] == "Vanderbilt Partners"

    # One activity, linked to both, visible from either page and from the person.
    fund_feed = (await client.get(f"/api/organizations/{fund['id']}/interactions")).json()
    company_feed = (await client.get(f"/api/organizations/{company['id']}/interactions")).json()
    acquisition = [i for i in fund_feed if "Acquisition recorded" in (i["summary"] or "")]
    assert len(acquisition) == 1
    assert [i["id"] for i in company_feed] == [acquisition[0]["id"]]
    assert {o["name"] for o in acquisition[0]["organizations"]} == {
        "Vanderbilt Partners",
        "ABC Fire",
    }
    assert acquisition[0]["logged_by_id"] == team[0]["id"]


async def test_the_fund_side_and_add_company_produce_the_same_result(client: AsyncClient) -> None:
    fund_a = await create_org(client, "Fund A", "search_fund")
    fund_b = await create_org(client, "Fund B", "search_fund")
    await create_searcher(client, fund_a["id"], "Ann")
    await create_searcher(client, fund_b["id"], "Bo")

    via_add = await add_company(
        client, name="Via Add", search_fund_id=fund_a["id"], acquired_on="2025-06-01"
    )
    existing = await add_company(client, name="Via Fund")
    attach = await client.post(
        f"/api/search-funds/{fund_b['id']}/portfolio-companies",
        json={"operating_company_id": existing["id"], "effective_on": "2025-06-01"},
    )
    assert attach.status_code == 201, attach.text

    state_a, state_b = (
        await fund_state(client, fund_a["id"]),
        await fund_state(client, fund_b["id"]),
    )
    assert state_a["phase"] == state_b["phase"] == "acquired"
    assert state_a["search_end_date"] == state_b["search_end_date"] == "2025-06-01"
    row_a, row_b = (
        await company_row(client, via_add["id"]),
        await company_row(client, existing["id"]),
    )
    assert row_a["acquired_on"] == row_b["acquired_on"] == "2025-06-01"
    assert len(row_a["operators"]) == len(row_b["operators"]) == 1


async def test_an_unknown_acquisition_date_stays_null_everywhere(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"])

    assert company["acquired_on"] is None
    state = await fund_state(client, fund["id"])
    assert state["phase"] == "acquired" and state["search_end_date"] is None
    assert await current_stage(client, searcher["id"]) == "operator"
    history = (await client.get(f"/api/operating-companies/{company['id']}/operators")).json()
    assert history[0]["started_on"] is None

    # The fund-side route behaves the same when no date is sent.
    other_fund = await create_org(client, "Fund B", "search_fund")
    other = await add_company(client, name="Other")
    attach = await client.post(
        f"/api/search-funds/{other_fund['id']}/portfolio-companies",
        json={"operating_company_id": other["id"]},
    )
    assert attach.status_code == 201
    assert (await company_row(client, other["id"]))["acquired_on"] is None


async def test_a_failed_acquisition_leaves_nothing_behind(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    refused = await client.post(
        "/api/operating-companies",
        json={"name": "Ghost Co", "search_fund_id": MISSING_ID, "acquired_on": "2025-01-01"},
    )
    assert refused.status_code == 404
    assert (await client.get("/api/operating-companies")).json() == []

    # A date with no fund is invalid and also creates nothing.
    assert (
        await client.post(
            "/api/operating-companies", json={"name": "Ghost Co", "acquired_on": "2025-01-01"}
        )
    ).status_code == 422
    async with session_factory() as session:
        remaining = await session.scalar(
            text("SELECT count(*) FROM organizations WHERE name = 'Ghost Co'")
        )
    assert remaining == 0


async def test_generic_parent_edits_use_the_acquisition_workflow(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await create_org(
        client, "ABC Fire", "operating_company", parent_organization_id=fund["id"]
    )
    assert company["parent_organization_id"] == fund["id"]
    assert (await fund_state(client, fund["id"]))["phase"] == "acquired"
    assert await current_stage(client, searcher["id"]) == "operator"


async def test_a_company_keeps_one_fund_but_a_fund_can_hold_several(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    other = await create_org(client, "Other Fund", "search_fund")
    first = await add_company(client, name="First", search_fund_id=fund["id"])
    await add_company(client, name="Second", search_fund_id=fund["id"])
    assert len((await fund_state(client, fund["id"]))["portfolio_companies"]) == 2

    steal = await client.post(
        f"/api/search-funds/{other['id']}/portfolio-companies",
        json={"operating_company_id": first["id"]},
    )
    assert steal.status_code == 409


# ---------------------------------------------------------------- investors


async def invest(client: AsyncClient, company_id: str, investor_id: str, **fields):
    return await client.post(
        f"/api/organizations/{company_id}/investments",
        json={"investor_organization_id": investor_id, **fields},
    )


async def test_the_investor_count_counts_distinct_investors_even_without_amounts(
    client: AsyncClient,
) -> None:
    company = await add_company(client)
    a = await create_org(client, "Alpha Capital", "investor")
    b = await create_org(client, "Beta Partners", "investor")
    assert (await invest(client, company["id"], a["id"])).status_code == 201  # unknown amount
    assert (await invest(client, company["id"], a["id"], amount="1000")).status_code == 201
    assert (await invest(client, company["id"], b["id"], amount="500")).status_code == 201

    row = await company_row(client, company["id"])
    assert row["investor_count"] == 2
    assert row["investors"] == ["Alpha Capital", "Beta Partners"]
    assert row["backed_by_home_firm"] is False


async def test_backed_by_home_firm_is_unchanged(client: AsyncClient) -> None:
    company = await add_company(client)
    endurance = await create_org(client, "Endurance Capital", "investor", is_home_firm=True)
    await invest(client, company["id"], endurance["id"])
    assert (await company_row(client, company["id"]))["backed_by_home_firm"] is True


async def test_investment_values_are_validated(client: AsyncClient) -> None:
    company = await add_company(client)
    investor = await create_org(client, "Alpha Capital", "investor")
    path = f"/api/organizations/{company['id']}/investments"
    base = {"investor_organization_id": investor["id"]}
    assert (await client.post(path, json={**base, "amount": "-1"})).status_code == 422
    assert (
        await client.post(path, json={**base, "ownership_percentage": "100.5"})
    ).status_code == 422
    assert (await client.post(path, json={**base, "ownership_percentage": "-3"})).status_code == 422

    created = await client.post(path, json={**base, "ownership_percentage": "12.5"})
    assert created.status_code == 201 and created.json()["amount"] is None
    patched = await client.patch(
        f"/api/investments/{created.json()['id']}", json={"ownership_percentage": "150"}
    )
    assert patched.status_code == 422

    # An identical record is refused rather than stored twice.
    again = await client.post(path, json={**base, "ownership_percentage": "12.5"})
    assert again.status_code == 409


async def test_a_duplicate_looking_investor_is_flagged_but_can_be_confirmed(
    client: AsyncClient,
) -> None:
    await create_org(
        client, "Alpha Capital, LLC", "investor", website="https://www.alpha.com/about"
    )

    matches = await client.get(
        "/api/organizations/investor-matches", params={"name": "alpha capital"}
    )
    assert [m["name"] for m in matches.json()] == ["Alpha Capital, LLC"]
    by_site = await client.get(
        "/api/organizations/investor-matches",
        params={"name": "Totally Different", "website": "alpha.com"},
    )
    assert len(by_site.json()) == 1

    refused = await client.post(
        "/api/organizations", json={"name": "ALPHA CAPITAL", "organization_type": "investor"}
    )
    assert refused.status_code == 409
    confirmed = await client.post(
        "/api/organizations",
        json={"name": "ALPHA CAPITAL", "organization_type": "investor", "confirm_duplicate": True},
    )
    assert confirmed.status_code == 201
    # Not aggressive: a merely similar name is not a duplicate.
    similar = await client.post(
        "/api/organizations", json={"name": "Alpha Growth", "organization_type": "investor"}
    )
    assert similar.status_code == 201


# ---------------------------------------------------------------- operators and board history


async def test_ending_an_operator_keeps_the_history(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")

    ended = await client.post(
        f"/api/people/{searcher['id']}/lifecycle/transitions",
        json={
            "stage": "exited_operator",
            "organization_id": company["id"],
            "effective_on": "2026-03-01",
        },
    )
    assert ended.status_code == 201, ended.text
    row = await company_row(client, company["id"])
    assert row["operators"] == []
    history = (await client.get(f"/api/operating-companies/{company['id']}/operators")).json()
    assert [(h["is_current"], h["ended_on"]) for h in history] == [(False, "2026-03-01")]


async def test_board_seats_end_without_being_deleted(client: AsyncClient) -> None:
    company = await add_company(client)
    person = (
        await client.post("/api/people", json={"first_name": "Bo", "last_name": "Dir"})
    ).json()
    path = f"/api/organizations/{company['id']}/roles"
    seat = await client.post(
        path,
        json={
            "person_id": person["id"],
            "role_type": "board_member",
            "title": "Chair",
            "starts_at": "2025-01-01",
        },
    )
    assert seat.status_code == 201
    assert (await company_row(client, company["id"]))["board_member_count"] == 1

    # No second open seat for the same person and type.
    assert (
        await client.post(path, json={"person_id": person["id"], "role_type": "board_member"})
    ).status_code == 409
    # A seat cannot end before it starts.
    assert (
        await client.patch(
            f"/api/organizations/roles/{seat.json()['id']}", json={"ends_at": "2024-01-01"}
        )
    ).status_code == 422

    ended = await client.patch(
        f"/api/organizations/roles/{seat.json()['id']}", json={"ends_at": "2025-06-01"}
    )
    assert ended.status_code == 200 and ended.json()["is_current"] is False
    assert (await company_row(client, company["id"]))["board_member_count"] == 0
    kept = (await client.get(path)).json()
    assert [(r["title"], r["is_current"]) for r in kept] == [("Chair", False)]


# ---------------------------------------------------------------- correcting an acquisition


async def person_periods(client: AsyncClient, person_id: str) -> list[dict]:
    return (await client.get(f"/api/people/{person_id}")).json()["lifecycle"]


async def test_a_learned_acquisition_date_fills_in_everything_the_acquisition_created(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"])
    assert company["acquired_on"] is None

    fixed = await client.patch(
        f"/api/operating-companies/{company['id']}/acquisition", json={"acquired_on": "2025-09-01"}
    )
    assert fixed.status_code == 200, fixed.text
    assert fixed.json()["acquired_on"] == "2025-09-01"
    assert (await fund_state(client, fund["id"]))["search_end_date"] == "2025-09-01"
    periods = await person_periods(client, searcher["id"])
    searcher_period = next(p for p in periods if p["stage"] == "searcher")
    operator_period = next(p for p in periods if p["stage"] == "operator")
    assert searcher_period["ended_on"] == operator_period["started_on"] == "2025-09-01"

    # Correcting it again moves the same records, never duplicates them.
    again = await client.patch(
        f"/api/operating-companies/{company['id']}/acquisition", json={"acquired_on": "2025-10-15"}
    )
    assert again.json()["acquired_on"] == "2025-10-15"
    assert (await fund_state(client, fund["id"]))["search_end_date"] == "2025-10-15"
    assert len(await person_periods(client, searcher["id"])) == 3  # prospect, searcher, operator


async def test_an_acquisition_date_is_validated(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])  # began searching 2025-01-15
    company = await add_company(client, search_fund_id=fund["id"])
    unacquired = await add_company(client, name="Loose")
    path = f"/api/operating-companies/{company['id']}/acquisition"

    assert (await client.patch(path, json={"acquired_on": "2999-01-01"})).status_code == 422
    # Before the searcher even began searching.
    assert (await client.patch(path, json={"acquired_on": "2024-01-01"})).status_code == 422
    # A company nobody acquired has nothing to date.
    assert (
        await client.patch(
            f"/api/operating-companies/{unacquired['id']}/acquisition",
            json={"acquired_on": "2025-09-01"},
        )
    ).status_code == 409
    assert (await company_row(client, company["id"]))["acquired_on"] is None


async def test_the_fund_end_date_follows_the_earliest_acquisition(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])
    first = await add_company(
        client, name="First", search_fund_id=fund["id"], acquired_on="2025-06-01"
    )
    second = await add_company(
        client, name="Second", search_fund_id=fund["id"], acquired_on="2025-08-01"
    )
    assert (await fund_state(client, fund["id"]))["search_end_date"] == "2025-06-01"

    await client.patch(
        f"/api/operating-companies/{first['id']}/acquisition", json={"acquired_on": "2025-09-01"}
    )
    assert (await fund_state(client, fund["id"]))["search_end_date"] == "2025-08-01"
    assert second["acquired_on"] == "2025-08-01"


async def test_undoing_an_acquisition_returns_searchers_and_the_fund(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    assert (await fund_state(client, fund["id"]))["phase"] == "acquired"

    undone = await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    assert undone.status_code == 200, undone.text
    assert undone.json()["parent_organization_id"] is None
    assert undone.json()["acquired_on"] is None

    state = await fund_state(client, fund["id"])
    assert state["phase"] == "searching" and state["search_end_date"] is None
    assert state["portfolio_companies"] == []
    assert await current_stage(client, searcher["id"]) == "searcher"
    # The company itself, and the record that an undo happened, are both kept.
    assert (await company_row(client, company["id"]))["parent_organization_id"] is None
    feed = (await client.get(f"/api/organizations/{company['id']}/interactions")).json()
    assert any("Acquisition undone" in (i["summary"] or "") for i in feed)

    # It can then be recorded again, correctly.
    again = await client.post(
        f"/api/search-funds/{fund['id']}/portfolio-companies",
        json={"operating_company_id": company["id"], "effective_on": "2025-09-05"},
    )
    assert again.status_code == 201


async def test_undoing_one_of_two_companies_keeps_the_fund_acquired(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])
    keep = await add_company(
        client, name="Keep", search_fund_id=fund["id"], acquired_on="2025-06-01"
    )
    extra = await add_company(
        client, name="Extra", search_fund_id=fund["id"], acquired_on="2025-08-01"
    )

    assert (
        await client.delete(f"/api/operating-companies/{extra['id']}/acquisition")
    ).status_code == 200
    state = await fund_state(client, fund["id"])
    assert state["phase"] == "acquired"
    assert [c["organization_id"] for c in state["portfolio_companies"]] == [keep["id"]]
    assert state["search_end_date"] == "2025-06-01"
    assert (
        await client.delete(f"/api/operating-companies/{extra['id']}/acquisition")
    ).status_code == 409


# ---------------------------------------------------------------- exiting


async def exit_company(client: AsyncClient, company_id: str, **body):
    return await client.post(f"/api/operating-companies/{company_id}/exit", json=body)


async def seat(client: AsyncClient, company_id: str, person_id: str, **fields):
    response = await client.post(
        f"/api/organizations/{company_id}/roles",
        json={"person_id": person_id, "role_type": "board_member", **fields},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_exiting_records_the_date_and_can_end_operators_and_board_seats(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2025-10-01")

    exited = await exit_company(
        client, company["id"], exited_on="2026-03-01", end_operators=True, end_board_seats=True
    )
    assert exited.status_code == 200, exited.text
    assert exited.json()["status"] == "exited" and exited.json()["exited_on"] == "2026-03-01"

    row = await company_row(client, company["id"])
    assert row["status"] == "exited" and row["exited_on"] == "2026-03-01"
    assert row["operators"] == [] and row["board_member_count"] == 0
    assert await current_stage(client, searcher["id"]) == "exited_operator"
    history = (await client.get(f"/api/operating-companies/{company['id']}/operators")).json()
    assert [(h["is_current"], h["ended_on"]) for h in history] == [(False, "2026-03-01")]
    seats = (await client.get(f"/api/organizations/{company['id']}/roles")).json()
    assert [(s["is_current"], s["ends_at"]) for s in seats] == [(False, "2026-03-01")]


async def test_exiting_without_ending_anyone_leaves_them_in_place(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"])

    assert (await exit_company(client, company["id"])).status_code == 200
    row = await company_row(client, company["id"])
    assert row["status"] == "exited" and row["exited_on"] is None  # unknown stays empty
    assert len(row["operators"]) == 1
    assert await current_stage(client, searcher["id"]) == "operator"
    assert (await exit_company(client, company["id"])).status_code == 409  # already exited


async def test_an_unknown_exit_date_still_ends_operators_but_not_seats(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"])

    refused = await exit_company(client, company["id"], end_board_seats=True)
    assert refused.status_code == 422
    assert (await company_row(client, company["id"]))["status"] == "active"

    ok = await exit_company(client, company["id"], end_operators=True)
    assert ok.status_code == 200
    assert await current_stage(client, searcher["id"]) == "exited_operator"
    history = (await client.get(f"/api/operating-companies/{company['id']}/operators")).json()
    assert history[0]["ended_on"] is None and history[0]["is_current"] is False


async def test_an_invalid_exit_changes_nothing(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2026-02-01")

    assert (await exit_company(client, company["id"], exited_on="2999-01-01")).status_code == 422
    assert (await exit_company(client, company["id"], exited_on="2025-01-01")).status_code == 422
    # The seat began after this exit date: the whole exit fails, operators included.
    refused = await exit_company(
        client, company["id"], exited_on="2026-01-01", end_operators=True, end_board_seats=True
    )
    assert refused.status_code == 422
    row = await company_row(client, company["id"])
    assert row["status"] == "active" and row["exited_on"] is None
    assert await current_stage(client, searcher["id"]) == "operator"
    assert row["board_member_count"] == 1


async def test_reactivating_clears_the_exit_date_but_keeps_history(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)

    back = await client.post(f"/api/operating-companies/{company['id']}/reactivate")
    assert back.status_code == 200
    assert back.json()["status"] == "active" and back.json()["exited_on"] is None
    # Ended roles are not silently restored.
    assert await current_stage(client, searcher["id"]) == "exited_operator"
    assert (
        await client.post(f"/api/operating-companies/{company['id']}/reactivate")
    ).status_code == 409


async def test_exiting_and_reactivating_cannot_be_done_by_editing_the_status(
    client: AsyncClient,
) -> None:
    company = await add_company(client)
    edit = f"/api/organizations/{company['id']}"

    # Marking exited by field edit would skip the date, the operators and the seats.
    refused = await client.patch(edit, json={"status": "exited"})
    assert refused.status_code == 409
    assert (await company_row(client, company["id"]))["status"] == "active"

    await exit_company(client, company["id"], exited_on="2026-04-01")
    # ...and reactivating that way would skip the choice about restoring roles.
    refused = await client.patch(edit, json={"status": "active"})
    assert refused.status_code == 409
    row = await company_row(client, company["id"])
    assert row["status"] == "exited" and row["exited_on"] == "2026-04-01"

    # Saving the form with the status unchanged, or renaming, still works.
    assert (
        await client.patch(edit, json={"status": "exited", "name": "Renamed"})
    ).status_code == 200


async def test_a_seat_ended_today_is_no_longer_current(client: AsyncClient) -> None:
    from datetime import UTC, datetime

    company = await add_company(client)
    person = (
        await client.post("/api/people", json={"first_name": "Bo", "last_name": "Dir"})
    ).json()
    created = await seat(client, company["id"], person["id"], starts_at="2025-01-01")
    today = datetime.now(UTC).date().isoformat()

    ended = await client.patch(f"/api/organizations/roles/{created['id']}", json={"ends_at": today})
    assert ended.json()["is_current"] is False
    assert (await company_row(client, company["id"]))["board_member_count"] == 0


# ---------------------------------------------------------------- adding an operator directly


async def test_a_person_can_be_made_an_operator_with_an_unknown_start_date(
    client: AsyncClient,
) -> None:
    company = await add_company(client)
    person = (
        await client.post(
            "/api/people",
            json={"first_name": "Op", "last_name": "Erator", "lifecycle": {"stage": "prospect"}},
        )
    ).json()
    path = f"/api/people/{person['id']}/lifecycle/transitions"

    # A date and "unknown" together are contradictory.
    both = await client.post(
        path,
        json={
            "stage": "operator",
            "organization_id": company["id"],
            "effective_on": "2025-01-01",
            "date_unknown": True,
        },
    )
    assert both.status_code == 422

    added = await client.post(
        path,
        json={"stage": "operator", "organization_id": company["id"], "date_unknown": True},
    )
    assert added.status_code == 201, added.text
    history = (await client.get(f"/api/operating-companies/{company['id']}/operators")).json()
    assert [(h["name"], h["started_on"], h["is_current"]) for h in history] == [
        ("Op Erator", None, True)
    ]
    assert [o["person_id"] for o in (await company_row(client, company["id"]))["operators"]] == [
        person["id"]
    ]
    # Adding the same person again is refused rather than duplicated.
    again = await client.post(path, json={"stage": "operator", "organization_id": company["id"]})
    assert again.status_code == 409


# ---------------------------------------------------------------- correcting operator dates


async def operator_history(client: AsyncClient, company_id: str) -> list[dict]:
    return (await client.get(f"/api/operating-companies/{company_id}/operators")).json()


async def patch_period(client: AsyncClient, company_id: str, period_id: str, **body):
    return await client.patch(
        f"/api/operating-companies/{company_id}/operator-periods/{period_id}", json=body
    )


async def test_operator_dates_can_be_corrected_and_neighbouring_periods_follow(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])  # searching since 2025-01-15
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)
    period = (await operator_history(client, company["id"]))[0]
    assert period["started_on"] == "2025-09-01" and period["ended_on"] == "2026-03-01"

    fixed = await patch_period(
        client, company["id"], period["period_id"], started_on="2025-10-10", ended_on="2026-04-02"
    )
    assert fixed.status_code == 200, fixed.text
    assert [(h["started_on"], h["ended_on"]) for h in fixed.json()] == [
        ("2025-10-10", "2026-04-02")
    ]

    # The searcher period before it and the former-operator period after it moved too.
    periods = await person_periods(client, searcher["id"])
    by_stage = {p["stage"]: p for p in periods}
    assert by_stage["searcher"]["ended_on"] == "2025-10-10"
    assert by_stage["exited_operator"]["started_on"] == "2026-04-02"
    assert len(periods) == 4  # nothing added or removed


async def test_operator_dates_can_be_marked_unknown_and_filled_in_later(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"])
    period = (await operator_history(client, company["id"]))[0]
    assert period["started_on"] is None

    filled = await patch_period(client, company["id"], period["period_id"], started_on="2025-09-01")
    assert filled.status_code == 200
    assert filled.json()[0]["started_on"] == "2025-09-01"
    # Leaving a key out leaves it alone; null marks it unknown.
    unknown = await patch_period(client, company["id"], period["period_id"], started_on=None)
    assert unknown.json()[0]["started_on"] is None


async def test_operator_date_corrections_are_validated(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])  # began searching 2025-01-15
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    period = (await operator_history(client, company["id"]))[0]
    other = await add_company(client, name="Other")

    # Still operating: it can't be given an end date here.
    assert (
        await patch_period(client, company["id"], period["period_id"], ended_on="2026-01-01")
    ).status_code == 422
    # Before the person even started searching.
    assert (
        await patch_period(client, company["id"], period["period_id"], started_on="2024-01-01")
    ).status_code == 422
    assert (
        await patch_period(client, company["id"], period["period_id"], started_on="2999-01-01")
    ).status_code == 422
    # A period belongs to one company only.
    assert (
        await patch_period(client, other["id"], period["period_id"], started_on="2025-10-01")
    ).status_code == 404
    assert (await operator_history(client, company["id"]))[0]["started_on"] == "2025-09-01"


# ---------------------------------------------------------------- the company timeline


async def test_the_timeline_projects_real_records_newest_first_with_undated_last(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2025-10-01", title="Chair")
    investor = await create_org(client, "Alpha Capital", "investor")
    await invest(client, company["id"], investor["id"], amount="250000", invested_at="2025-09-15")
    await invest(client, company["id"], investor["id"], status="committed")  # no date recorded
    await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)

    response = await client.get(f"/api/operating-companies/{company['id']}/timeline")
    assert response.status_code == 200, response.text
    events = response.json()
    dated = [e for e in events if e["occurred_on"]]
    assert [e["occurred_on"] for e in dated] == sorted(
        (e["occurred_on"] for e in dated), reverse=True
    )
    # Undated events come after every dated one — and are not given a made-up date.
    first_undated = next(i for i, e in enumerate(events) if e["occurred_on"] is None)
    assert all(e["occurred_on"] is None for e in events[first_undated:])

    summary = {(e["kind"], e["occurred_on"]) for e in events}
    assert ("acquired", "2025-09-01") in summary
    assert ("operator_started", "2025-09-01") in summary
    assert ("board_started", "2025-10-01") in summary
    assert ("investment", "2025-09-15") in summary
    assert ("operator_ended", "2026-03-01") in summary
    assert ("exited", "2026-03-01") in summary
    assert ("investment", None) in summary
    titles = {e["title"] for e in events}
    assert {"Acquired by Summit", "Alpha Capital invested", "Di Rector joined the board"} <= titles


async def test_a_company_with_no_history_has_an_empty_timeline(client: AsyncClient) -> None:
    company = await add_company(client)
    assert (await client.get(f"/api/operating-companies/{company['id']}/timeline")).json() == []
    assert (await client.get(f"/api/operating-companies/{MISSING_ID}/timeline")).status_code == 404


# ---------------------------------------------------------------- bulk actions


async def test_bulk_exit_is_all_or_nothing(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    a = await add_company(client, name="A", search_fund_id=fund["id"], acquired_on="2025-06-01")
    b = await add_company(client, name="B")

    ok = await client.post(
        "/api/operating-companies/bulk-exit",
        json={
            "organization_ids": [a["id"], b["id"]],
            "exited_on": "2026-01-01",
            "end_operators": True,
        },
    )
    assert ok.status_code == 200 and ok.json()["updated_count"] == 2
    assert {(c["name"], c["status"], c["exited_on"]) for c in await list_all(client)} == {
        ("A", "exited", "2026-01-01"),
        ("B", "exited", "2026-01-01"),
    }
    assert await current_stage(client, searcher["id"]) == "exited_operator"

    # One company already exited: the others in the request are left untouched too.
    c = await add_company(client, name="C")
    refused = await client.post(
        "/api/operating-companies/bulk-exit", json={"organization_ids": [c["id"], a["id"]]}
    )
    assert refused.status_code == 409
    assert next(x for x in await list_all(client) if x["name"] == "C")["status"] == "active"
    missing = await client.post(
        "/api/operating-companies/bulk-exit", json={"organization_ids": [c["id"], MISSING_ID]}
    )
    assert missing.status_code == 404


async def test_bulk_exit_can_end_operators_and_board_seats_on_every_company(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    other_fund = await create_org(client, "Harbor", "search_fund")
    first = await create_searcher(client, fund["id"], first="Ann")
    second = await create_searcher(client, other_fund["id"], first="Bea")
    a = await add_company(client, name="A", search_fund_id=fund["id"], acquired_on="2025-06-01")
    b = await add_company(
        client, name="B", search_fund_id=other_fund["id"], acquired_on="2025-07-01"
    )
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "R"})
    ).json()
    await seat(client, a["id"], director["id"], starts_at="2025-08-01", title="Chair")
    await seat(client, b["id"], director["id"], starts_at="2025-08-01", title="Chair")

    ok = await client.post(
        "/api/operating-companies/bulk-exit",
        json={
            "organization_ids": [a["id"], b["id"], a["id"]],
            "exited_on": "2026-02-01",
            "end_operators": True,
            "end_board_seats": True,
        },
    )
    assert ok.status_code == 200, ok.text
    # A repeated id is one company, not two.
    assert ok.json()["updated_count"] == 2
    assert await current_stage(client, first["id"]) == "exited_operator"
    assert await current_stage(client, second["id"]) == "exited_operator"
    for company in (a, b):
        row = await company_row(client, company["id"])
        assert row["status"] == "exited" and row["exited_on"] == "2026-02-01"
        assert row["operators"] == []
        seats = (await client.get(f"/api/organizations/{company['id']}/roles")).json()
        assert [seat_row["ends_at"] for seat_row in seats] == ["2026-02-01"]


async def test_bulk_exit_with_one_bad_date_changes_nothing_and_names_the_company(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    early = await add_company(
        client, name="Early Co", search_fund_id=fund["id"], acquired_on="2025-06-01"
    )
    other_fund = await create_org(client, "Harbor", "search_fund")
    late = await add_company(
        client, name="Late Co", search_fund_id=other_fund["id"], acquired_on="2026-03-01"
    )

    refused = await client.post(
        "/api/operating-companies/bulk-exit",
        json={
            "organization_ids": [early["id"], late["id"]],
            "exited_on": "2026-01-01",
            "end_operators": True,
        },
    )
    assert refused.status_code == 422
    assert "Late Co" in refused.json()["detail"]
    assert "before the company was acquired" in refused.json()["detail"]
    assert {c["name"]: c["status"] for c in await list_all(client)} == {
        "Early Co": "active",
        "Late Co": "active",
    }
    assert await current_stage(client, searcher["id"]) == "operator"

    # A seat that started after the exit date stops the whole batch as well.
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "R"})
    ).json()
    await seat(client, late["id"], director["id"], starts_at="2026-03-05")
    seat_refused = await client.post(
        "/api/operating-companies/bulk-exit",
        json={
            "organization_ids": [early["id"], late["id"]],
            "exited_on": "2026-03-02",
            "end_operators": True,
            "end_board_seats": True,
        },
    )
    assert seat_refused.status_code == 422
    assert {c["name"]: c["status"] for c in await list_all(client)} == {
        "Early Co": "active",
        "Late Co": "active",
    }
    assert await current_stage(client, searcher["id"]) == "operator"


async def test_bulk_exit_names_an_already_exited_company_in_a_mixed_selection(
    client: AsyncClient,
) -> None:
    done = await add_company(client, name="Done Co")
    assert (await exit_company(client, done["id"], exited_on="2026-01-01")).status_code == 200
    live = await add_company(client, name="Live Co")

    refused = await client.post(
        "/api/operating-companies/bulk-exit",
        json={"organization_ids": [live["id"], done["id"]], "exited_on": "2026-02-01"},
    )
    assert refused.status_code == 409
    assert "Done Co has already exited" in refused.json()["detail"]
    states = {c["name"]: (c["status"], c["exited_on"]) for c in await list_all(client)}
    assert states == {"Done Co": ("exited", "2026-01-01"), "Live Co": ("active", None)}


async def test_bulk_delete_is_all_or_nothing_and_ignores_other_organization_types(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    in_use = await add_company(
        client, name="In Use", search_fund_id=fund["id"], acquired_on="2025-06-01"
    )
    free = await add_company(client, name="Free")
    path = "/api/operating-companies/bulk"

    # The operator still points at "In Use", so nothing at all is deleted.
    blocked = await client.request(
        "DELETE", path, json={"organization_ids": [free["id"], in_use["id"]]}
    )
    assert blocked.status_code == 409, blocked.text
    assert {c["name"] for c in await list_all(client)} == {"Free", "In Use"}
    assert await current_stage(client, searcher["id"]) == "operator"

    # Ids that are not operating companies (here a search fund) are skipped, not deleted.
    ok = await client.request("DELETE", path, json={"organization_ids": [free["id"], fund["id"]]})
    assert ok.status_code == 200, ok.text
    assert ok.json()["deleted_count"] == 1
    assert {c["name"] for c in await list_all(client)} == {"In Use"}
    assert (await client.get(f"/api/search-funds/{fund['id']}")).status_code == 200


async def list_all(client: AsyncClient) -> list[dict]:
    return (await client.get("/api/operating-companies")).json()


async def test_bulk_set_sector_is_validated_and_all_or_nothing(client: AsyncClient) -> None:
    a = await add_company(client, name="A")
    b = await add_company(client, name="B", sector="Media")
    path = "/api/operating-companies/bulk"

    bad = await client.patch(
        path, json={"organization_ids": [a["id"], b["id"]], "sector": "Pirates"}
    )
    assert bad.status_code == 422
    assert {c["name"]: c["industry"] for c in await list_all(client)} == {"A": None, "B": "Media"}

    ok = await client.patch(path, json={"organization_ids": [a["id"], b["id"]], "sector": "media"})
    assert ok.status_code == 200 and ok.json()["updated_count"] == 2
    assert {c["industry"] for c in await list_all(client)} == {"Media"}

    cleared = await client.patch(path, json={"organization_ids": [a["id"]], "sector": None})
    assert cleared.status_code == 200
    assert {c["name"]: c["industry"] for c in await list_all(client)} == {"A": None, "B": "Media"}

    other = await create_org(client, "Some Fund", "search_fund")
    wrong = await client.patch(
        path, json={"organization_ids": [a["id"], other["id"]], "sector": "Media"}
    )
    assert wrong.status_code == 404


async def test_a_sector_outside_the_list_is_always_rejected(client: AsyncClient) -> None:
    company = await add_company(client, sector="Media")
    refused = await client.patch(
        f"/api/organizations/{company['id']}", json={"industry": "Healthcare"}
    )
    assert refused.status_code == 422
    # Search funds' target industries stay free text; only operating companies are controlled.
    fund = await create_org(client, "Summit", "search_fund", industry="Anything Goes")
    assert fund["industry"] == "Anything Goes"


# ---------------------------------------------------------------- Add Operator semantics


async def operators_path(company_id: str) -> str:
    return f"/api/operating-companies/{company_id}/operators"


async def test_adding_an_operator_does_not_silently_record_an_acquisition(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client)

    refused = await client.post(
        await operators_path(company["id"]),
        json={"person_id": searcher["id"], "started_on": "2025-09-01"},
    )
    assert refused.status_code == 409
    assert "Record Acquisition" in refused.json()["detail"]

    # Nothing changed: no acquisition, no promotion, no activity.
    assert (await company_row(client, company["id"]))["parent_organization_id"] is None
    assert (await fund_state(client, fund["id"]))["phase"] != "acquired"
    assert await current_stage(client, searcher["id"]) == "searcher"
    assert (await client.get(f"/api/organizations/{company['id']}/interactions")).json() == []


async def test_a_prospect_becomes_an_operator_without_any_acquisition(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])
    company = await add_company(client)
    prospect = (
        await client.post(
            "/api/people",
            json={"first_name": "Pat", "last_name": "Rospect", "lifecycle": {"stage": "prospect"}},
        )
    ).json()

    added = await client.post(
        await operators_path(company["id"]),
        json={"person_id": prospect["id"], "started_on": None},
    )
    assert added.status_code == 201, added.text
    assert [(h["name"], h["started_on"], h["is_current"]) for h in added.json()] == [
        ("Pat Rospect", None, True)
    ]
    assert await current_stage(client, prospect["id"]) == "operator"
    assert (await company_row(client, company["id"]))["parent_organization_id"] is None
    assert (await fund_state(client, fund["id"]))["phase"] != "acquired"
    assert (await client.get(f"/api/organizations/{company['id']}/interactions")).json() == []

    again = await client.post(
        await operators_path(company["id"]), json={"person_id": prospect["id"]}
    )
    assert again.status_code == 409


async def test_an_explicit_record_acquisition_adds_the_searcher_and_records_the_acquisition(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client)

    added = await client.post(
        await operators_path(company["id"]),
        json={"person_id": searcher["id"], "started_on": "2025-09-01", "record_acquisition": True},
    )
    assert added.status_code == 201, added.text
    row = await company_row(client, company["id"])
    assert row["parent_organization_id"] == fund["id"] and row["acquired_on"] == "2025-09-01"
    assert (await fund_state(client, fund["id"]))["phase"] == "acquired"
    assert await current_stage(client, searcher["id"]) == "operator"
    feed = (await client.get(f"/api/organizations/{company['id']}/interactions")).json()
    assert [i["summary"] for i in feed if "Acquisition recorded" in (i["summary"] or "")]


async def test_a_searcher_cannot_be_added_to_a_company_another_fund_acquired(
    client: AsyncClient,
) -> None:
    owner = await create_org(client, "Owner Fund", "search_fund")
    other = await create_org(client, "Other Fund", "search_fund")
    await create_searcher(client, owner["id"], "Ann")
    outsider = await create_searcher(client, other["id"], "Bo")
    company = await add_company(client, search_fund_id=owner["id"], acquired_on="2025-09-01")

    refused = await client.post(
        await operators_path(company["id"]),
        json={"person_id": outsider["id"], "record_acquisition": True},
    )
    assert refused.status_code == 409
    assert await current_stage(client, outsider["id"]) == "searcher"
    assert (await company_row(client, company["id"]))["parent_organization_id"] == owner["id"]


async def test_the_fund_side_acquisition_workflow_still_records_the_acquisition(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client)

    attach = await client.post(
        f"/api/search-funds/{fund['id']}/portfolio-companies",
        json={"operating_company_id": company["id"], "effective_on": "2025-09-01"},
    )
    assert attach.status_code == 201, attach.text
    assert (await company_row(client, company["id"]))["parent_organization_id"] == fund["id"]
    assert (await fund_state(client, fund["id"]))["phase"] == "acquired"
    assert await current_stage(client, searcher["id"]) == "operator"


# ---------------------------------------------------------------- operators and lifecycle


async def test_company_exit_leaves_a_person_lifecycle_alone_unless_roles_are_ended(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    before = await person_periods(client, searcher["id"])

    assert (await exit_company(client, company["id"], exited_on="2026-03-01")).status_code == 200
    assert (await company_row(client, company["id"]))["status"] == "exited"
    # The default is not to end anyone: the person stays a current operator, history untouched.
    assert await current_stage(client, searcher["id"]) == "operator"
    assert await person_periods(client, searcher["id"]) == before
    assert len((await company_row(client, company["id"]))["operators"]) == 1


async def test_ending_operators_on_exit_keeps_every_period_in_their_history(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")

    await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)

    periods = await person_periods(client, searcher["id"])
    assert [p["stage"] for p in periods] == [
        "prospect",
        "searcher",
        "operator",
        "exited_operator",
    ]
    operator = next(p for p in periods if p["stage"] == "operator")
    assert operator["ended_on"] == "2026-03-01" and operator["organization_id"] == company["id"]
    history = (await client.get(f"/api/operating-companies/{company['id']}/operators")).json()
    assert [(h["name"], h["is_current"], h["ended_on"]) for h in history] == [
        ("Sarah Chen", False, "2026-03-01")
    ]


# ---------------------------------------------------------------- undoing an acquisition


async def test_undoing_an_acquisition_reverses_only_what_the_acquisition_created(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")

    # Things added by people afterwards, none of which the acquisition itself created.
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2025-10-01")
    investor = await create_org(client, "Alpha Capital", "investor")
    assert (await invest(client, company["id"], investor["id"], amount="1000")).status_code == 201
    stake = await client.post(
        f"/api/organizations/{fund['id']}/ownership",
        json={
            "owned_organization_id": company["id"],
            "ownership_percentage": "60",
            "effective_from": "2025-09-01",
        },
    )
    assert stake.status_code == 201, stake.text
    prospect = (
        await client.post(
            "/api/people",
            json={"first_name": "Pat", "last_name": "Rospect", "lifecycle": {"stage": "prospect"}},
        )
    ).json()
    assert (
        await client.post(await operators_path(company["id"]), json={"person_id": prospect["id"]})
    ).status_code == 201
    note = await client.post(
        f"/api/people/{director['id']}/interactions",
        json={
            "interaction_type": "note",
            "summary": "Keep me",
            "organization_ids": [company["id"]],
        },
        headers={"X-Acting-Team-Member": (await client.get("/api/team-members")).json()[0]["id"]},
    )
    assert note.status_code == 201, note.text

    undone = await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    assert undone.status_code == 200, undone.text

    # What the acquisition created is reversed...
    assert undone.json()["parent_organization_id"] is None and undone.json()["acquired_on"] is None
    assert (await fund_state(client, fund["id"]))["phase"] == "searching"
    assert await current_stage(client, searcher["id"]) == "searcher"
    # ...and nothing else is touched.
    row = await company_row(client, company["id"])
    assert [o["person_id"] for o in row["operators"]] == [prospect["id"]]
    assert row["board_member_count"] == 1
    assert row["investor_count"] == 1
    assert len((await client.get(f"/api/organizations/{company['id']}/roles")).json()) == 1
    assert (await client.get(f"/api/organizations/{fund['id']}/ownership")).json() != []
    feed = (await client.get(f"/api/organizations/{company['id']}/interactions")).json()
    assert any(i["id"] == note.json()["id"] for i in feed)
    assert (await client.get(f"/api/people/{director['id']}")).status_code == 200


async def test_an_acquisition_cannot_be_undone_after_its_operator_has_exited(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    exited = await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)
    assert exited.status_code == 200, exited.text

    refused = await client.delete(f"/api/operating-companies/{company['id']}/acquisition")

    assert refused.status_code == 409
    assert "Chen" in refused.json()["detail"] and "Undo" in refused.json()["detail"]
    assert (await company_row(client, company["id"]))["acquired_on"] == "2025-09-01"
    assert await current_stage(client, searcher["id"]) == "exited_operator"

    # Undoing the person's exit first makes the acquisition undoable again.
    assert (await client.post(f"/api/people/{searcher['id']}/lifecycle/undo")).status_code == 200
    assert (
        await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    ).status_code == 200
    assert await current_stage(client, searcher["id"]) == "searcher"


async def test_undoing_an_acquisition_can_also_remove_the_ownership_stake(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    other = await add_company(client, name="Other Co")
    stake = await client.post(
        f"/api/organizations/{fund['id']}/ownership",
        json={"owned_organization_id": company["id"], "ownership_percentage": "60"},
    )
    assert stake.status_code == 201, stake.text

    undone = await client.delete(
        f"/api/operating-companies/{company['id']}/acquisition",
        params={"remove_ownership": "true"},
    )
    assert undone.status_code == 200, undone.text
    assert (await client.get(f"/api/organizations/{fund['id']}/ownership")).json() == []
    assert (await client.get(f"/api/organizations/{company['id']}/ownership-history")).json() == []
    assert (await client.get(f"/api/organizations/{other['id']}")).status_code == 200


async def test_undoing_an_acquisition_that_does_not_exist_is_refused(client: AsyncClient) -> None:
    company = await add_company(client)
    refused = await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    assert refused.status_code == 409


# ---------------------------------------------------------------- unknown investment dates


async def test_an_unknown_investment_date_stays_null(client: AsyncClient) -> None:
    company = await add_company(client)
    investor = await create_org(client, "Alpha Capital", "investor")
    created = await invest(client, company["id"], investor["id"], amount="1000")
    assert created.status_code == 201, created.text
    assert created.json()["invested_at"] is None

    listed = (await client.get(f"/api/organizations/{company['id']}/investments")).json()
    assert [i["invested_at"] for i in listed] == [None]

    # The History timeline shows it as an undated event; it never invents a chronology.
    events = (await client.get(f"/api/operating-companies/{company['id']}/timeline")).json()
    investments = [e for e in events if e["kind"] == "investment"]
    assert [e["occurred_on"] for e in investments] == [None]


# ---------------------------------------------------------------- activities


def acting_header(team: list[dict], index: int = 0) -> dict[str, str]:
    return {"X-Acting-Team-Member": team[index]["id"]}


async def test_an_activity_can_exist_without_a_person(client: AsyncClient) -> None:
    company = await add_company(client)
    team = (await client.get("/api/team-members")).json()

    created = await client.post(
        f"/api/organizations/{company['id']}/interactions",
        json={"interaction_type": "note", "summary": "Called the front desk"},
        headers=acting_header(team),
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["person_id"] is None and body["person_name"] is None
    # The company is attached automatically; nobody had to name it in the payload.
    assert [o["id"] for o in body["organizations"]] == [company["id"]]
    feed = (await client.get(f"/api/organizations/{company['id']}/interactions")).json()
    assert [i["id"] for i in feed] == [body["id"]]

    # It can still be edited and deleted, and cannot be stripped of its only subject.
    edited = await client.patch(f"/api/interactions/{body['id']}", json={"summary": "Updated"})
    assert edited.status_code == 200 and edited.json()["person_id"] is None
    orphaned = await client.patch(f"/api/interactions/{body['id']}", json={"organization_ids": []})
    assert orphaned.status_code == 422
    assert (await client.delete(f"/api/interactions/{body['id']}")).status_code == 204


async def test_an_activity_with_a_person_and_a_company_is_one_record(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    company = await add_company(client)
    person = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    team = (await client.get("/api/team-members")).json()

    created = await client.post(
        f"/api/organizations/{company['id']}/interactions",
        json={"interaction_type": "meeting", "person_id": person["id"]},
        headers=acting_header(team),
    )
    assert created.status_code == 201, created.text
    interaction_id = created.json()["id"]
    assert created.json()["person_id"] == person["id"]

    from_company = (await client.get(f"/api/organizations/{company['id']}/interactions")).json()
    from_person = (await client.get(f"/api/people/{person['id']}/interactions")).json()
    assert [i["id"] for i in from_company] == [i["id"] for i in from_person] == [interaction_id]
    async with session_factory() as session:
        total = (await session.execute(text("SELECT count(*) FROM interactions"))).scalar_one()
    assert total == 1

    missing = await client.post(
        f"/api/organizations/{company['id']}/interactions",
        json={"interaction_type": "meeting", "person_id": MISSING_ID},
        headers=acting_header(team),
    )
    assert missing.status_code == 404


async def test_the_logged_by_user_is_the_acting_user_and_cannot_be_chosen(
    client: AsyncClient,
) -> None:
    company = await add_company(client)
    team = (await client.get("/api/team-members")).json()
    path = f"/api/organizations/{company['id']}/interactions"

    mine = await client.post(
        path, json={"interaction_type": "call"}, headers=acting_header(team, 1)
    )
    assert mine.json()["logged_by_id"] == team[1]["id"]
    assert mine.json()["logged_by_name"] == team[1]["name"]

    # A logger named in the body is ignored: the request's own user wins.
    impersonated = await client.post(
        path,
        json={"interaction_type": "call", "logged_by_id": team[2]["id"]},
        headers=acting_header(team, 1),
    )
    assert impersonated.status_code == 201
    assert impersonated.json()["logged_by_id"] == team[1]["id"]

    # No acting user, or an unknown one, is refused instead of guessed.
    assert (await client.post(path, json={"interaction_type": "call"})).status_code == 422
    unknown = await client.post(
        path, json={"interaction_type": "call"}, headers={"X-Acting-Team-Member": MISSING_ID}
    )
    assert unknown.status_code == 422

    # Editing never reassigns who logged it.
    edited = await client.patch(
        f"/api/interactions/{mine.json()['id']}",
        json={"summary": "x", "logged_by_id": team[2]["id"]},
    )
    assert edited.json()["logged_by_id"] == team[1]["id"]


# ---------------------------------------------------------------- audit: relationships and search


async def test_several_operators_and_board_members_are_listed_by_name_but_counted_once(
    client: AsyncClient,
) -> None:
    company = await add_company(client)
    for first in ("Ada", "Ben"):
        person = (
            await client.post(
                "/api/people",
                json={
                    "first_name": first,
                    "last_name": "Operator",
                    "lifecycle": {"stage": "prospect"},
                },
            )
        ).json()
        added = await client.post(
            await operators_path(company["id"]), json={"person_id": person["id"]}
        )
        assert added.status_code == 201, added.text

    directors = []
    for first in ("Cy", "Di", "Ed"):
        person = (
            await client.post("/api/people", json={"first_name": first, "last_name": "Director"})
        ).json()
        directors.append(person)
        await seat(client, company["id"], person["id"], starts_at="2025-01-01")
    # A seat that has ended is history, not part of the board.
    seats = (await client.get(f"/api/organizations/{company['id']}/roles")).json()
    former = next(s for s in seats if s["person_id"] == directors[2]["id"])
    ended = await client.patch(
        f"/api/organizations/roles/{former['id']}", json={"ends_at": "2025-06-01"}
    )
    assert ended.status_code == 200

    row = await company_row(client, company["id"])
    assert [o["name"] for o in row["operators"]] == ["Ada Operator", "Ben Operator"]
    assert row["board_member_count"] == 2
    assert row["board_members"] == ["Cy Director", "Di Director"]


async def test_investor_with_unknown_details_counts_and_is_never_zero(client: AsyncClient) -> None:
    company = await add_company(client)
    investor = await create_org(client, "Mystery Capital", "investor")
    created = await invest(client, company["id"], investor["id"])
    assert created.status_code == 201, created.text
    assert created.json()["amount"] is None and created.json()["invested_at"] is None
    assert created.json()["status"] is None

    row = await company_row(client, company["id"])
    assert row["investor_count"] == 1 and row["investors"] == ["Mystery Capital"]
    stored = (await client.get(f"/api/organizations/{company['id']}/investments")).json()
    assert [i["amount"] for i in stored] == [None]


# ---------------------------------------------------------------- audit: acquisition-created only


async def periods_of_stage(client: AsyncClient, person_id: str, stage: str) -> list[dict]:
    return [p for p in await person_periods(client, person_id) if p["stage"] == stage]


async def test_a_searcher_promoted_after_the_acquisition_survives_an_undo(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    founder = await create_searcher(client, fund["id"], "Sarah")
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    assert await current_stage(client, founder["id"]) == "operator"

    # Joined the fund's search later, then became an operator of the company the fund already owns.
    latecomer = await create_searcher(client, fund["id"], "Lena")
    added = await client.post(
        await operators_path(company["id"]),
        json={"person_id": latecomer["id"], "started_on": "2025-11-01"},
    )
    assert added.status_code == 201, added.text
    assert await current_stage(client, latecomer["id"]) == "operator"

    undone = await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    assert undone.status_code == 200, undone.text

    # Only the person the acquisition promoted goes back to searching.
    assert await current_stage(client, founder["id"]) == "searcher"
    assert await current_stage(client, latecomer["id"]) == "operator"
    kept = await periods_of_stage(client, latecomer["id"], "operator")
    assert [(p["started_on"], p["is_current"]) for p in kept] == [("2025-11-01", True)]
    row = await company_row(client, company["id"])
    assert [o["person_id"] for o in row["operators"]] == [latecomer["id"]]
    assert row["parent_organization_id"] is None and row["acquired_on"] is None
    for person in (founder, latecomer):
        current = [p for p in await person_periods(client, person["id"]) if p["is_current"]]
        assert len(current) == 1


async def test_correcting_the_acquisition_date_leaves_later_operators_alone(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    founder = await create_searcher(client, fund["id"], "Sarah")
    company = await add_company(client, search_fund_id=fund["id"])  # date unknown
    latecomer = await create_searcher(client, fund["id"], "Lena")
    added = await client.post(
        await operators_path(company["id"]),
        json={"person_id": latecomer["id"], "started_on": None},  # also unknown
    )
    assert added.status_code == 201, added.text

    fixed = await client.patch(
        f"/api/operating-companies/{company['id']}/acquisition", json={"acquired_on": "2025-09-01"}
    )
    assert fixed.status_code == 200, fixed.text

    founder_operator = (await periods_of_stage(client, founder["id"], "operator"))[0]
    founder_searcher = (await periods_of_stage(client, founder["id"], "searcher"))[0]
    assert founder_operator["started_on"] == founder_searcher["ended_on"] == "2025-09-01"
    latecomer_operator = (await periods_of_stage(client, latecomer["id"], "operator"))[0]
    latecomer_searcher = (await periods_of_stage(client, latecomer["id"], "searcher"))[0]
    assert latecomer_operator["started_on"] is None
    assert latecomer_searcher["ended_on"] is None


# ---------------------------------------------------------------- correcting the exit date


async def periods_of(client: AsyncClient, person_id: str) -> list[dict]:
    return (await client.get(f"/api/people/{person_id}")).json()["lifecycle"]


async def test_an_unknown_exit_date_can_be_filled_in_later(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    assert (await exit_company(client, company["id"], end_operators=True)).status_code == 200
    assert (await company_row(client, company["id"]))["exited_on"] is None

    filled = await client.patch(
        f"/api/operating-companies/{company['id']}/exit", json={"exited_on": "2026-03-01"}
    )

    assert filled.status_code == 200, filled.text
    assert filled.json()["exited_on"] == "2026-03-01"
    assert (await company_row(client, company["id"]))["exited_on"] == "2026-03-01"
    # Who left when is not guessed: the person's own dates stay unknown until set on their record.
    operator, exited = (await periods_of(client, searcher["id"]))[-2:]
    assert operator["ended_on"] is None and exited["started_on"] is None


async def test_a_corrected_exit_date_carries_to_what_the_exit_ended(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2025-10-01")
    await exit_company(
        client, company["id"], exited_on="2026-03-01", end_operators=True, end_board_seats=True
    )

    corrected = await client.patch(
        f"/api/operating-companies/{company['id']}/exit", json={"exited_on": "2026-02-10"}
    )

    assert corrected.status_code == 200, corrected.text
    assert corrected.json()["exited_on"] == "2026-02-10"
    operator, exited = (await periods_of(client, searcher["id"]))[-2:]
    assert (operator["stage"], operator["ended_on"]) == ("operator", "2026-02-10")
    assert (exited["stage"], exited["started_on"]) == ("exited_operator", "2026-02-10")
    seats = (await client.get(f"/api/organizations/{company['id']}/roles")).json()
    assert [s["ends_at"] for s in seats] == ["2026-02-10"]


async def test_an_exit_date_correction_is_validated_and_changes_nothing_when_refused(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2025-10-01")
    path = f"/api/operating-companies/{company['id']}/exit"

    not_exited = await client.patch(path, json={"exited_on": "2026-03-01"})
    assert not_exited.status_code == 409

    await exit_company(
        client, company["id"], exited_on="2026-03-01", end_operators=True, end_board_seats=True
    )
    future = await client.patch(path, json={"exited_on": "2999-01-01"})
    before_acquisition = await client.patch(path, json={"exited_on": "2025-08-01"})
    before_seat = await client.patch(path, json={"exited_on": "2025-09-20"})

    assert future.status_code == 422 and "future" in future.json()["detail"]
    assert before_acquisition.status_code == 422
    assert before_seat.status_code == 422 and "board seat" in before_seat.json()["detail"]
    assert (await company_row(client, company["id"]))["exited_on"] == "2026-03-01"
    operator, exited = (await periods_of(client, searcher["id"]))[-2:]
    assert operator["ended_on"] == "2026-03-01" and exited["started_on"] == "2026-03-01"
    seats = (await client.get(f"/api/organizations/{company['id']}/roles")).json()
    assert [s["ends_at"] for s in seats] == ["2026-03-01"]


async def test_reactivating_can_restore_what_the_exit_ended(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    earlier = (
        await client.post("/api/people", json={"first_name": "Early", "last_name": "Leaver"})
    ).json()
    added = await client.post(
        f"/api/operating-companies/{company['id']}/operators",
        json={"person_id": earlier["id"], "started_on": "2025-10-01"},
    )
    assert added.status_code == 201, added.text
    left = await client.post(
        f"/api/people/{earlier['id']}/lifecycle/transitions",
        json={
            "stage": "exited_operator",
            "organization_id": company["id"],
            "effective_on": "2025-12-01",
        },
    )
    assert left.status_code == 201, left.text
    director = (
        await client.post("/api/people", json={"first_name": "Di", "last_name": "Rector"})
    ).json()
    await seat(client, company["id"], director["id"], starts_at="2025-10-01")
    await exit_company(
        client, company["id"], exited_on="2026-03-01", end_operators=True, end_board_seats=True
    )
    assert await current_stage(client, searcher["id"]) == "exited_operator"

    back = await client.post(
        f"/api/operating-companies/{company['id']}/reactivate", json={"restore_roles": True}
    )

    assert back.status_code == 200, back.text
    assert back.json()["status"] == "active" and back.json()["exited_on"] is None
    # Whoever left with the company is an operator again, with the exit removed from their history.
    assert await current_stage(client, searcher["id"]) == "operator"
    restored = await periods_of(client, searcher["id"])
    assert [p["stage"] for p in restored] == ["prospect", "searcher", "operator"]
    assert restored[-1]["ended_on"] is None
    # Whoever had already left on their own stays gone.
    assert await current_stage(client, earlier["id"]) == "exited_operator"
    assert (await periods_of(client, earlier["id"]))[-1]["started_on"] == "2025-12-01"
    seats = (await client.get(f"/api/organizations/{company['id']}/roles")).json()
    assert [s["ends_at"] for s in seats] == [None]
    row = await company_row(client, company["id"])
    assert [o["person_id"] for o in row["operators"]] == [searcher["id"]]


async def test_restoring_roles_works_when_the_exit_date_was_unknown(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    await exit_company(client, company["id"], end_operators=True)
    assert await current_stage(client, searcher["id"]) == "exited_operator"

    back = await client.post(
        f"/api/operating-companies/{company['id']}/reactivate", json={"restore_roles": True}
    )

    assert back.status_code == 200, back.text
    assert await current_stage(client, searcher["id"]) == "operator"


async def test_restoring_roles_leaves_people_who_moved_on_alone(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)
    other = await create_org(client, "Next Fund", "search_fund")
    moved = await client.post(
        f"/api/people/{searcher['id']}/lifecycle/transitions",
        json={"stage": "searcher", "organization_id": other["id"], "effective_on": "2026-04-01"},
    )
    assert moved.status_code == 201, moved.text

    back = await client.post(
        f"/api/operating-companies/{company['id']}/reactivate", json={"restore_roles": True}
    )

    assert back.status_code == 200, back.text
    assert await current_stage(client, searcher["id"]) == "searcher"
    assert [p["stage"] for p in await periods_of(client, searcher["id"])][-3:] == [
        "operator",
        "exited_operator",
        "searcher",
    ]


async def test_bulk_reactivate_restores_roles_on_every_company(client: AsyncClient) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    other_fund = await create_org(client, "Harbor", "search_fund")
    first_searcher = await create_searcher(client, fund["id"], first="Ann")
    second_searcher = await create_searcher(client, other_fund["id"], first="Bea")
    first = await add_company(
        client, name="First Co", search_fund_id=fund["id"], acquired_on="2025-09-01"
    )
    second = await add_company(
        client, name="Second Co", search_fund_id=other_fund["id"], acquired_on="2025-09-01"
    )
    for company in (first, second):
        await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)
    assert await current_stage(client, first_searcher["id"]) == "exited_operator"

    back = await client.post(
        "/api/operating-companies/bulk-reactivate",
        json={"organization_ids": [first["id"], second["id"]], "restore_roles": True},
    )

    assert back.status_code == 200, back.text
    assert back.json()["updated_count"] == 2
    assert {c["status"] for c in await list_all(client)} == {"active"}
    assert await current_stage(client, first_searcher["id"]) == "operator"
    assert await current_stage(client, second_searcher["id"]) == "operator"


async def test_bulk_reactivate_without_restoring_roles_keeps_exited_operators(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    company = await add_company(client, search_fund_id=fund["id"], acquired_on="2025-09-01")
    await exit_company(client, company["id"], exited_on="2026-03-01", end_operators=True)

    back = await client.post(
        "/api/operating-companies/bulk-reactivate", json={"organization_ids": [company["id"]]}
    )

    assert back.status_code == 200, back.text
    assert (await company_row(client, company["id"]))["status"] == "active"
    assert await current_stage(client, searcher["id"]) == "exited_operator"


async def test_bulk_reactivate_with_an_active_company_changes_nothing_and_names_it(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit", "search_fund")
    searcher = await create_searcher(client, fund["id"])
    done = await add_company(
        client, name="Done Co", search_fund_id=fund["id"], acquired_on="2025-09-01"
    )
    await exit_company(client, done["id"], exited_on="2026-03-01", end_operators=True)
    live = await add_company(client, name="Live Co")

    refused = await client.post(
        "/api/operating-companies/bulk-reactivate",
        json={"organization_ids": [done["id"], live["id"]], "restore_roles": True},
    )

    assert refused.status_code == 409
    assert "Live Co has not exited" in refused.json()["detail"]
    states = {c["name"]: c["status"] for c in await list_all(client)}
    assert states == {"Done Co": "exited", "Live Co": "active"}
    assert await current_stage(client, searcher["id"]) == "exited_operator"


async def test_bulk_reactivate_rejects_unknown_ids_and_empty_selections(
    client: AsyncClient,
) -> None:
    company = await add_company(client)
    path = "/api/operating-companies/bulk-reactivate"

    missing = await client.post(
        path, json={"organization_ids": [company["id"], "00000000-0000-0000-0000-000000000000"]}
    )
    assert missing.status_code == 404
    assert (await client.post(path, json={"organization_ids": []})).status_code == 422
