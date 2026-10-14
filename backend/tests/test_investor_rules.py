"""Investors: an investment needs a real investor and a different recipient, the home firm's status
follows its newest investment, and an investor with investments can't quietly become something else."""

from httpx import AsyncClient


async def create_org(client: AsyncClient, name: str, organization_type: str, **fields) -> dict:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_an_organization_cannot_invest_in_itself(client: AsyncClient) -> None:
    investor = await create_org(client, "Peterson Partners", "investor")

    response = await client.post(
        f"/api/organizations/{investor['id']}/investments",
        json={"investor_organization_id": investor["id"]},
    )

    assert response.status_code == 422
    assert "cannot invest in itself" in response.json()["detail"]


async def test_an_investment_cannot_be_edited_into_a_self_investment(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    investor = await create_org(client, "Peterson Partners", "investor")
    created = await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": investor["id"]},
    )
    assert created.status_code == 201, created.text

    response = await client.patch(
        f"/api/investments/{created.json()['id']}",
        json={"investor_organization_id": fund["id"]},
    )

    assert response.status_code == 422
    listed = (await client.get(f"/api/organizations/{fund['id']}/investments")).json()
    assert listed[0]["investor_organization_id"] == investor["id"]


async def test_the_home_firms_status_is_its_newest_investment(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    home = await create_org(client, "Endurance Capital", "investor", is_home_firm=True)
    for invested_at, status in (("2026-03-01", "passed"), ("2026-06-01", "committed")):
        response = await client.post(
            f"/api/organizations/{fund['id']}/investments",
            json={
                "investor_organization_id": home["id"],
                "invested_at": invested_at,
                "status": status,
            },
        )
        assert response.status_code == 201, response.text

    read = (await client.get(f"/api/search-funds/{fund['id']}")).json()

    assert read["commitment_status"] == "committed"
    assert read["investor_count"] == 1


async def test_an_investor_with_investments_cannot_change_type(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    investor = await create_org(client, "Peterson Partners", "investor")
    await client.post(
        f"/api/organizations/{fund['id']}/investments",
        json={"investor_organization_id": investor["id"]},
    )

    response = await client.patch(
        f"/api/organizations/{investor['id']}", json={"organization_type": "advisor"}
    )

    assert response.status_code == 409
    assert "stay an investor" in response.json()["detail"]
    kept = (await client.get(f"/api/organizations/{investor['id']}")).json()
    assert kept["organization_type"] == "investor"


async def test_an_investor_without_investments_can_change_type(client: AsyncClient) -> None:
    investor = await create_org(client, "Peterson Partners", "investor")

    response = await client.patch(
        f"/api/organizations/{investor['id']}", json={"organization_type": "advisor"}
    )

    assert response.status_code == 200, response.text
    assert response.json()["organization_type"] == "advisor"
