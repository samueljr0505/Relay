"""Ownership stakes: how much of an acquired operating company its search fund owns.

Recording a stake requires the company to already be a child of the owner (i.e. actually
acquired), so a stake can never be claimed for a company that fund never acquired.
"""

from httpx import AsyncClient

MISSING_ID = "00000000-0000-0000-0000-000000000000"


async def create_org(client: AsyncClient, name: str, organization_type: str, **fields) -> str:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def search_fund(client: AsyncClient, fund_id: str) -> dict:
    response = await client.get(f"/api/search-funds/{fund_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def test_recording_a_stake_shows_up_on_the_fund(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Vanderbilt Partners", "search_fund")
    company_id = await create_org(
        client, "ABC Services", "operating_company", parent_organization_id=fund_id
    )

    created = await client.post(
        f"/api/organizations/{fund_id}/ownership",
        json={
            "owned_organization_id": company_id,
            "ownership_percentage": "82.5",
            "effective_from": "2026-01-15",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["owned_organization_name"] == "ABC Services"
    assert body["ownership_type"] == "Equity"
    assert float(body["ownership_percentage"]) == 82.5

    fund = await search_fund(client, fund_id)
    company = fund["portfolio_companies"][0]
    assert company["organization_id"] == company_id
    assert float(company["ownership_percentage"]) == 82.5
    assert company["ownership_effective_from"] == "2026-01-15"


async def test_a_stake_cannot_be_claimed_for_a_company_the_fund_never_acquired(
    client: AsyncClient,
) -> None:
    fund_id = await create_org(client, "Vanderbilt Partners", "search_fund")
    unrelated_company_id = await create_org(client, "Unrelated Co", "operating_company")

    refused = await client.post(
        f"/api/organizations/{fund_id}/ownership",
        json={"owned_organization_id": unrelated_company_id},
    )
    assert refused.status_code == 422
    assert "not acquired by this organization" in refused.json()["detail"]


async def test_a_non_operating_company_cannot_be_an_ownership_target(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Vanderbilt Partners", "search_fund")
    advisor_id = await create_org(client, "Advisor Co", "advisor", parent_organization_id=fund_id)

    refused = await client.post(
        f"/api/organizations/{fund_id}/ownership",
        json={"owned_organization_id": advisor_id},
    )
    assert refused.status_code == 422
    assert "not an operating company" in refused.json()["detail"]


async def test_editing_a_stake_does_not_duplicate_it(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Vanderbilt Partners", "search_fund")
    company_id = await create_org(
        client, "ABC Services", "operating_company", parent_organization_id=fund_id
    )
    created = await client.post(
        f"/api/organizations/{fund_id}/ownership",
        json={"owned_organization_id": company_id, "ownership_percentage": "50"},
    )
    ownership_id = created.json()["id"]

    updated = await client.patch(
        f"/api/ownership/{ownership_id}",
        json={"ownership_percentage": "65", "ownership_type": "Preferred Equity"},
    )
    assert updated.status_code == 200, updated.text
    assert float(updated.json()["ownership_percentage"]) == 65
    assert updated.json()["ownership_type"] == "Preferred Equity"

    listed = await client.get(f"/api/organizations/{fund_id}/ownership")
    assert len(listed.json()) == 1


async def test_a_closed_out_stake_is_not_the_companys_current_one(client: AsyncClient) -> None:
    """A stake with `effective_to` set is history, not the current figure shown on the fund."""
    fund_id = await create_org(client, "Vanderbilt Partners", "search_fund")
    company_id = await create_org(
        client, "ABC Services", "operating_company", parent_organization_id=fund_id
    )
    await client.post(
        f"/api/organizations/{fund_id}/ownership",
        json={
            "owned_organization_id": company_id,
            "ownership_percentage": "50",
            "effective_from": "2025-01-01",
            "effective_to": "2025-12-31",
        },
    )
    second = await client.post(
        f"/api/organizations/{fund_id}/ownership",
        json={
            "owned_organization_id": company_id,
            "ownership_percentage": "75",
            "effective_from": "2026-01-01",
        },
    )
    assert second.status_code == 201, second.text

    fund = await search_fund(client, fund_id)
    company = fund["portfolio_companies"][0]
    assert float(company["ownership_percentage"]) == 75
    assert company["ownership_effective_from"] == "2026-01-01"


async def test_deleting_a_stake_removes_only_that_one(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Vanderbilt Partners", "search_fund")
    company_one = await create_org(
        client, "ABC Services", "operating_company", parent_organization_id=fund_id
    )
    company_two = await create_org(
        client, "XYZ Logistics", "operating_company", parent_organization_id=fund_id
    )
    first = await client.post(
        f"/api/organizations/{fund_id}/ownership", json={"owned_organization_id": company_one}
    )
    await client.post(
        f"/api/organizations/{fund_id}/ownership", json={"owned_organization_id": company_two}
    )

    deleted = await client.delete(f"/api/ownership/{first.json()['id']}")
    assert deleted.status_code == 204

    remaining = (await client.get(f"/api/organizations/{fund_id}/ownership")).json()
    assert len(remaining) == 1
    assert remaining[0]["owned_organization_name"] == "XYZ Logistics"


async def test_unknown_ownership_or_organization_is_a_404(client: AsyncClient) -> None:
    assert (await client.get(f"/api/organizations/{MISSING_ID}/ownership")).status_code == 404
    assert (
        await client.patch(f"/api/ownership/{MISSING_ID}", json={"ownership_type": "Equity"})
    ).status_code == 404
    assert (await client.delete(f"/api/ownership/{MISSING_ID}")).status_code == 404
