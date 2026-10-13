"""Opportunities: a search fund's target-company deal pipeline, independent of any actual
acquisition. Covers CRUD, the organization-type guards (target must be an operating company, owner
must be a real person), and that an opportunity never silently touches the fund's own lifecycle.
"""

from httpx import AsyncClient

MISSING_ID = "00000000-0000-0000-0000-000000000000"


async def create_org(client: AsyncClient, name: str, organization_type: str) -> dict:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_person(client: AsyncClient, first_name: str, last_name: str) -> dict:
    response = await client.post(
        "/api/people", json={"first_name": first_name, "last_name": last_name}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def fund_opportunities(client: AsyncClient, fund_id: str) -> list[dict]:
    response = await client.get(f"/api/search-funds/{fund_id}/opportunities")
    assert response.status_code == 200, response.text
    return response.json()


async def test_recording_an_opportunity_shows_up_on_the_fund(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    target = await create_org(client, "ABC Fire & Safety", "operating_company")

    created = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": target["id"], "source": "broker"},
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["target_company_name"] == "ABC Fire & Safety"
    assert body["stage"] == "sourced"
    assert body["source"] == "broker"
    assert body["owner_person_name"] is None

    listed = await fund_opportunities(client, fund["id"])
    assert len(listed) == 1
    assert listed[0]["id"] == body["id"]


async def test_only_an_operating_company_can_be_a_target(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    not_a_target = await create_org(client, "Peterson Partners ETA I", "investor")

    refused = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": not_a_target["id"]},
    )
    assert refused.status_code == 422
    assert "not an operating company" in refused.json()["detail"]
    assert await fund_opportunities(client, fund["id"]) == []


async def test_an_owner_can_be_assigned_and_must_be_a_real_person(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    target = await create_org(client, "ABC Fire & Safety", "operating_company")
    person = await create_person(client, "Jamie", "Rivera")

    refused = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": target["id"], "owner_person_id": MISSING_ID},
    )
    assert refused.status_code == 422
    assert "owner_person_id not found" in refused.json()["detail"]

    created = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": target["id"], "owner_person_id": person["id"]},
    )
    assert created.status_code == 201, created.text
    assert created.json()["owner_person_name"] == "Jamie Rivera"


async def test_editing_an_opportunity_does_not_duplicate_it(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    target = await create_org(client, "ABC Fire & Safety", "operating_company")
    created = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": target["id"]},
    )
    opportunity_id = created.json()["id"]

    updated = await client.patch(
        f"/api/opportunities/{opportunity_id}",
        json={"stage": "under_loi", "purchase_price": "4500000"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["stage"] == "under_loi"
    assert float(updated.json()["purchase_price"]) == 4500000

    listed = await fund_opportunities(client, fund["id"])
    assert len(listed) == 1
    assert listed[0]["stage"] == "under_loi"


async def test_closing_an_opportunity_does_not_touch_the_fund_lifecycle(
    client: AsyncClient,
) -> None:
    """Closing a deal in the pipeline is a fact about that one opportunity, not an acquisition —
    recording the actual acquisition still only happens through Record Acquisition."""
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    target = await create_org(client, "ABC Fire & Safety", "operating_company")
    created = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": target["id"]},
    )

    closed = await client.patch(
        f"/api/opportunities/{created.json()['id']}", json={"stage": "closed"}
    )
    assert closed.status_code == 200, closed.text

    fund_read = await client.get(f"/api/search-funds/{fund['id']}")
    assert fund_read.json()["phase"] not in ("acquired",)
    assert fund_read.json()["portfolio_companies"] == []


async def test_deleting_an_opportunity_removes_only_that_one(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    a = await create_org(client, "Target A", "operating_company")
    b = await create_org(client, "Target B", "operating_company")
    first = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities", json={"target_company_id": a["id"]}
    )
    await client.post(
        f"/api/search-funds/{fund['id']}/opportunities", json={"target_company_id": b["id"]}
    )

    deleted = await client.delete(f"/api/opportunities/{first.json()['id']}")
    assert deleted.status_code == 204

    remaining = await fund_opportunities(client, fund["id"])
    assert len(remaining) == 1
    assert remaining[0]["target_company_name"] == "Target B"


async def test_a_negative_purchase_price_is_refused(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    target = await create_org(client, "ABC Fire & Safety", "operating_company")

    refused = await client.post(
        f"/api/search-funds/{fund['id']}/opportunities",
        json={"target_company_id": target["id"], "purchase_price": "-1"},
    )
    assert refused.status_code == 422
    assert await fund_opportunities(client, fund["id"]) == []


async def test_unknown_opportunity_or_search_fund_is_a_404(client: AsyncClient) -> None:
    assert (await client.get(f"/api/search-funds/{MISSING_ID}/opportunities")).status_code == 404
    assert (
        await client.patch(f"/api/opportunities/{MISSING_ID}", json={"notes": "x"})
    ).status_code == 404
    assert (await client.delete(f"/api/opportunities/{MISSING_ID}")).status_code == 404


async def test_a_past_pursuit_of_an_already_acquired_company_can_be_recorded(
    client: AsyncClient,
) -> None:
    winner = await create_org(client, "Summit", "search_fund")
    passed = await create_org(client, "Harbor", "search_fund")
    company = (
        await client.post(
            "/api/operating-companies",
            json={"name": "ABC Fire", "search_fund_id": winner["id"], "acquired_on": "2025-09-01"},
        )
    ).json()

    recorded = await client.post(
        f"/api/search-funds/{passed['id']}/opportunities",
        json={"target_company_id": company["id"], "stage": "passed", "notes": "Priced too high"},
    )
    assert recorded.status_code == 201, recorded.text

    pipeline = await client.get(f"/api/operating-companies/{company['id']}/opportunities")
    assert pipeline.status_code == 200, pipeline.text
    assert [(row["search_fund_name"], row["stage"]) for row in pipeline.json()] == [
        ("Harbor", "passed")
    ]
    # Recording the pursuit changes nothing about who actually owns the company.
    unchanged = (await client.get(f"/api/organizations/{company['id']}")).json()
    assert unchanged["parent_organization_id"] == winner["id"]
