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
    assert row["endurance_backed"] is False


async def test_endurance_backed_is_unchanged(client: AsyncClient) -> None:
    company = await add_company(client)
    endurance = await create_org(client, "Endurance Capital", "investor")
    await invest(client, company["id"], endurance["id"])
    assert (await company_row(client, company["id"]))["endurance_backed"] is True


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
