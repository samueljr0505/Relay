"""Investments: a structured backing relationship between an investor organization and a search
fund. Covers the exact V1 scenario from the spec — multiple investors with some amounts unknown,
Endurance as one of them, and CRUD that never duplicates or cross-contaminates records.
"""

from httpx import AsyncClient

MISSING_ID = "00000000-0000-0000-0000-000000000000"


async def create_org(client: AsyncClient, name: str, organization_type: str, **fields) -> dict:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def fund_investors(client: AsyncClient, fund_id: str) -> list[dict]:
    response = await client.get(f"/api/organizations/{fund_id}/investments")
    assert response.status_code == 200, response.text
    return response.json()


async def search_fund(client: AsyncClient, fund_id: str) -> dict:
    response = await client.get(f"/api/search-funds/{fund_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def test_recording_an_investment_shows_up_on_the_fund(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    investor = await create_org(client, "Peterson Partners ETA I", "investor")

    created = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={
            "investor_organization_id": investor["id"],
            "amount": "50000",
            "invested_at": "2026-01-15",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["investor_organization_name"] == "Peterson Partners ETA I"
    assert float(body["amount"]) == 50000

    listed = await fund_investors(client, fund["id"])
    assert len(listed) == 1
    assert listed[0]["id"] == body["id"]

    read = await search_fund(client, fund["id"])
    assert read["investors"] == ["Peterson Partners ETA I"]
    assert read["investor_count"] == 1
    assert float(read["known_investment_amount"]) == 50000
    assert read["backed_by_home_firm"] is False


async def test_only_an_investor_organization_can_be_recorded_as_one(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    not_an_investor = await create_org(client, "ABC Fire & Safety", "operating_company")

    refused = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": not_an_investor["id"]},
    )
    assert refused.status_code == 422
    assert "not an investor organization" in refused.json()["detail"]
    assert await fund_investors(client, fund["id"]) == []


async def test_multiple_investors_with_unknown_amounts_do_not_break_the_total(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    a = await create_org(client, "Investor A", "investor")
    b = await create_org(client, "Investor B", "investor")
    c = await create_org(client, "Investor C", "investor")

    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": a["id"], "amount": "25000"},
    )
    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": b["id"], "amount": "25000"},
    )
    # Investor C is known to have backed the fund, but the amount isn't — that fact alone is
    # still valuable and must not be dropped or treated as $0.
    await client.post(
        f"/api/organizations/{fund['id']}/investments", json={"investor_organization_id": c["id"]}
    )

    read = await search_fund(client, fund["id"])
    assert read["investor_count"] == 3
    assert float(read["known_investment_amount"]) == 50000
    assert set(read["investors"]) == {"Investor A", "Investor B", "Investor C"}


async def test_backed_by_home_firm_is_derived_from_a_real_investment(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    other = await create_org(client, "Peterson Partners ETA I", "investor")
    endurance = await create_org(client, "Endurance Capital Fund II", "investor", is_home_firm=True)

    read_before = await search_fund(client, fund["id"])
    assert read_before["backed_by_home_firm"] is False

    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": other["id"]},
    )
    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": endurance["id"], "status": "invested"},
    )

    read_after = await search_fund(client, fund["id"])
    assert read_after["backed_by_home_firm"] is True


async def test_backing_follows_the_home_firm_flag_not_the_name(client: AsyncClient) -> None:
    """Any customer's own firm counts, whatever it's called; a lookalike name alone never does."""
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    lookalike = await create_org(client, "Endurance Lookalike LLC", "investor")
    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": lookalike["id"], "status": "invested"},
    )
    read = await search_fund(client, fund["id"])
    assert read["backed_by_home_firm"] is False
    assert read["commitment_status"] is None

    own_firm = await create_org(client, "ABC Capital", "investor")
    assert own_firm["is_home_firm"] is False
    updated = await client.patch(
        f"/api/organizations/{own_firm['id']}", json={"is_home_firm": True}
    )
    assert updated.status_code == 200, updated.text
    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": own_firm["id"], "status": "committed"},
    )
    read = await search_fund(client, fund["id"])
    assert read["backed_by_home_firm"] is True
    assert read["commitment_status"] == "committed"


async def test_only_an_investor_can_be_the_home_firm(client: AsyncClient) -> None:
    refused = await client.post(
        "/api/organizations",
        json={"name": "Summit", "organization_type": "search_fund", "is_home_firm": True},
    )
    assert refused.status_code == 422, refused.text

    own_firm = await create_org(client, "ABC Capital", "investor", is_home_firm=True)
    retyped = await client.patch(
        f"/api/organizations/{own_firm['id']}", json={"organization_type": "advisor"}
    )
    assert retyped.status_code == 422, retyped.text
    cleared_and_retyped = await client.patch(
        f"/api/organizations/{own_firm['id']}",
        json={"organization_type": "advisor", "is_home_firm": False},
    )
    assert cleared_and_retyped.status_code == 200, cleared_and_retyped.text

    nulled = await client.patch(f"/api/organizations/{own_firm['id']}", json={"is_home_firm": None})
    assert nulled.status_code == 422, nulled.text


async def test_commitment_status_is_derived_from_endurances_own_investment(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    other = await create_org(client, "Peterson Partners ETA I", "investor")
    endurance = await create_org(client, "Endurance Capital Fund II", "investor", is_home_firm=True)

    read_before = await search_fund(client, fund["id"])
    assert read_before["commitment_status"] is None

    # An unrelated investor's status is never the fund's own commitment status.
    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": other["id"], "status": "invested"},
    )
    assert (await search_fund(client, fund["id"]))["commitment_status"] is None

    created = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": endurance["id"], "status": "committed"},
    )
    assert (await search_fund(client, fund["id"]))["commitment_status"] == "committed"

    # Editing Endurance's own investment status moves the fund's derived status with it — there's
    # nothing left to independently fall out of sync.
    await client.patch(f"/api/investments/{created.json()['id']}", json={"status": "invested"})
    assert (await search_fund(client, fund["id"]))["commitment_status"] == "invested"


async def test_editing_an_investment_does_not_duplicate_it(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    investor = await create_org(client, "Peterson Partners ETA I", "investor")
    created = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": investor["id"], "amount": "10000"},
    )
    investment_id = created.json()["id"]

    updated = await client.patch(
        f"/api/investments/{investment_id}", json={"amount": "20000", "notes": "Upsized"}
    )
    assert updated.status_code == 200, updated.text
    assert float(updated.json()["amount"]) == 20000
    assert updated.json()["notes"] == "Upsized"

    listed = await fund_investors(client, fund["id"])
    assert len(listed) == 1
    assert float(listed[0]["amount"]) == 20000


async def test_deleting_an_investment_removes_only_that_one(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    a = await create_org(client, "Investor A", "investor")
    b = await create_org(client, "Investor B", "investor")
    first = await client.post(
        f"/api/organizations/{fund['id']}/investments", json={"investor_organization_id": a["id"]}
    )
    await client.post(
        f"/api/organizations/{fund['id']}/investments", json={"investor_organization_id": b["id"]}
    )

    deleted = await client.delete(f"/api/investments/{first.json()['id']}")
    assert deleted.status_code == 204

    remaining = await fund_investors(client, fund["id"])
    assert len(remaining) == 1
    assert remaining[0]["investor_organization_name"] == "Investor B"


async def test_investment_records_who_entered_it(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    investor = await create_org(client, "Peterson Partners ETA I", "investor")
    team = (await client.get("/api/team-members")).json()

    created = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        # Naming someone else is ignored: who entered it is whoever is signed in.
        json={"investor_organization_id": investor["id"], "created_by_id": team[1]["id"]},
    )
    assert created.json()["created_by_name"] == team[0]["name"] == "Alex Vance"


async def test_a_negative_investment_amount_is_refused(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    investor = await create_org(client, "Peterson Partners ETA I", "investor")

    refused = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": investor["id"], "amount": "-1000"},
    )
    assert refused.status_code == 422
    assert await fund_investors(client, fund["id"]) == []

    created = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": investor["id"], "amount": "1000"},
    )
    refused_edit = await client.patch(
        f"/api/investments/{created.json()['id']}", json={"amount": "-1"}
    )
    assert refused_edit.status_code == 422
    assert float((await fund_investors(client, fund["id"]))[0]["amount"]) == 1000


async def test_unknown_investment_or_organization_is_a_404(client: AsyncClient) -> None:
    assert (await client.get(f"/api/organizations/{MISSING_ID}/investments")).status_code == 404
    assert (
        await client.patch(f"/api/investments/{MISSING_ID}", json={"notes": "x"})
    ).status_code == 404
    assert (await client.delete(f"/api/investments/{MISSING_ID}")).status_code == 404
