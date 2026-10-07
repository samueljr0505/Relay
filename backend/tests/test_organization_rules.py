"""Deleting and re-parenting organizations, through both the plain and the Search Funds routes.

A refused change must say why (409/422) and leave the data exactly as it was, never crash.
"""

from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

MISSING_ID = "00000000-0000-0000-0000-000000000000"


async def create_org(client: AsyncClient, name: str, organization_type: str, **fields) -> str:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def add_searcher(client: AsyncClient, fund_id: str, first_name: str = "Sam") -> str:
    response = await client.post(
        "/api/people",
        json={
            "first_name": first_name,
            "last_name": "Lee",
            "lifecycle": {"stage": "searcher", "organization_id": fund_id},
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def organization(client: AsyncClient, organization_id: str) -> dict | None:
    response = await client.get(f"/api/organizations/{organization_id}")
    return response.json() if response.status_code == 200 else None


async def scalar(session_factory: async_sessionmaker[AsyncSession], sql: str):
    async with session_factory() as session:
        return (await session.execute(text(sql))).scalar_one()


# ---------------------------------------------------------------- deleting through /organizations


async def test_deleting_an_unused_organization_works(client: AsyncClient) -> None:
    org_id = await create_org(client, "Lonely Co", "operating_company")
    assert (await client.delete(f"/api/organizations/{org_id}")).status_code == 204
    assert await organization(client, org_id) is None


async def test_deleting_an_unknown_organization_is_a_404(client: AsyncClient) -> None:
    assert (await client.delete(f"/api/organizations/{MISSING_ID}")).status_code == 404


async def test_a_fund_with_a_searcher_is_refused_not_a_crash(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    await add_searcher(client, fund_id)

    response = await client.delete(f"/api/organizations/{fund_id}")

    assert response.status_code == 409
    assert "Summit" in response.json()["detail"]
    assert await organization(client, fund_id) is not None
    assert await scalar(session_factory, "SELECT count(*) FROM search_funds") == 1


async def test_a_company_a_person_operates_is_refused(client: AsyncClient) -> None:
    company_id = await create_org(client, "ABC Fire", "operating_company")
    response = await client.post(
        "/api/people",
        json={
            "first_name": "Sam",
            "last_name": "Lee",
            "lifecycle": {"stage": "operator", "organization_id": company_id},
        },
    )
    assert response.status_code == 201
    assert (await client.delete(f"/api/organizations/{company_id}")).status_code == 409
    assert await organization(client, company_id) is not None


async def test_an_organization_with_an_investment_is_refused(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    investor_id = await create_org(client, "Endurance Fund", "investor")
    fund_id = await create_org(client, "Summit", "search_fund")
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO investments (id, investor_organization_id, recipient_organization_id, "
                "investment_type) VALUES (gen_random_uuid(), :investor, :fund, 'search_capital')"
            ),
            {"investor": investor_id, "fund": fund_id},
        )
        await session.commit()
    assert (await client.delete(f"/api/organizations/{investor_id}")).status_code == 409
    assert (await client.delete(f"/api/organizations/{fund_id}")).status_code == 409
    async with session_factory() as session:
        await session.execute(text("DELETE FROM investments"))
        await session.commit()


async def test_deleting_a_fund_keeps_its_company_but_unlinks_it(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    company_id = await create_org(
        client, "ABC Fire", "operating_company", parent_organization_id=fund_id
    )

    assert (await client.delete(f"/api/organizations/{fund_id}")).status_code == 204

    company = await organization(client, company_id)
    assert company is not None and company["parent_organization_id"] is None
    assert await scalar(session_factory, "SELECT count(*) FROM search_funds") == 0


# ---------------------------------------------------------------- deleting through /search-funds


async def test_search_fund_delete_is_refused_while_people_are_linked(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    person_id = await add_searcher(client, fund_id)

    single = await client.delete(f"/api/search-funds/{fund_id}")
    bulk = await client.request(
        "DELETE", "/api/search-funds/bulk", json={"organization_ids": [fund_id]}
    )
    assert single.status_code == bulk.status_code == 409
    assert await organization(client, fund_id) is not None

    await client.delete(f"/api/people/{person_id}")
    assert (await client.delete(f"/api/search-funds/{fund_id}")).status_code == 204


async def test_bulk_delete_is_all_or_nothing(client: AsyncClient) -> None:
    free_id = await create_org(client, "Free Fund", "search_fund")
    busy_id = await create_org(client, "Busy Fund", "search_fund")
    await add_searcher(client, busy_id)

    refused = await client.request(
        "DELETE", "/api/search-funds/bulk", json={"organization_ids": [free_id, busy_id]}
    )
    assert refused.status_code == 409
    assert await organization(client, free_id) is not None

    allowed = await client.request(
        "DELETE", "/api/search-funds/bulk", json={"organization_ids": [free_id]}
    )
    assert allowed.json() == {"deleted_count": 1}


async def test_search_fund_delete_ignores_organizations_that_are_not_funds(
    client: AsyncClient,
) -> None:
    company_id = await create_org(client, "ABC Fire", "operating_company")
    response = await client.request(
        "DELETE", "/api/search-funds/bulk", json={"organization_ids": [company_id]}
    )
    assert response.json() == {"deleted_count": 0}
    assert await organization(client, company_id) is not None
    assert (await client.delete(f"/api/search-funds/{company_id}")).status_code == 404


# ---------------------------------------------------------------- re-parenting through /organizations


async def test_a_fund_can_get_a_second_operating_company(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    first_id = await create_org(client, "Co One", "operating_company")
    second_id = await create_org(client, "Co Two", "operating_company")

    linked = await client.patch(
        f"/api/organizations/{first_id}", json={"parent_organization_id": fund_id}
    )
    assert linked.status_code == 200

    also_linked = await client.patch(
        f"/api/organizations/{second_id}", json={"parent_organization_id": fund_id}
    )
    assert also_linked.status_code == 200
    assert (await organization(client, second_id))["parent_organization_id"] == fund_id


async def test_saving_the_same_parent_again_is_fine(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    company_id = await create_org(
        client, "ABC Fire", "operating_company", parent_organization_id=fund_id
    )
    again = await client.patch(
        f"/api/organizations/{company_id}",
        json={"parent_organization_id": fund_id, "industry": "Business Services"},
    )
    assert again.status_code == 200
    assert again.json()["parent_organization_id"] == fund_id


async def test_a_fund_cannot_be_marked_acquired_without_an_operating_company(
    client: AsyncClient,
) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")

    refused = await client.patch(f"/api/search-funds/{fund_id}", json={"phase": "acquired"})
    assert refused.status_code == 422
    assert "recording an acquisition" in refused.json()["detail"]

    company_id = await create_org(
        client, "ABC Fire", "operating_company", parent_organization_id=fund_id
    )
    allowed = await client.patch(f"/api/search-funds/{fund_id}", json={"phase": "acquired"})
    assert allowed.status_code == 200
    assert allowed.json()["phase"] == "acquired"
    assert allowed.json()["portfolio_companies"][0]["organization_id"] == company_id


async def test_a_fund_can_own_a_second_operating_company(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    await create_org(client, "Co One", "operating_company", parent_organization_id=fund_id)
    response = await client.post(
        "/api/organizations",
        json={
            "name": "Co Two",
            "organization_type": "operating_company",
            "parent_organization_id": fund_id,
        },
    )
    assert response.status_code == 201, response.text

    fund = (await client.get(f"/api/search-funds/{fund_id}")).json()
    assert {company["name"] for company in fund["portfolio_companies"]} == {"Co One", "Co Two"}


async def test_changing_an_organization_to_a_second_company_is_allowed(
    client: AsyncClient,
) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    await create_org(client, "Co One", "operating_company", parent_organization_id=fund_id)
    other_id = await create_org(client, "Advisor", "advisor", parent_organization_id=fund_id)
    response = await client.patch(
        f"/api/organizations/{other_id}", json={"organization_type": "operating_company"}
    )
    assert response.status_code == 200, response.text


async def test_an_organization_cannot_be_its_own_parent_or_ancestor(client: AsyncClient) -> None:
    top_id = await create_org(client, "Top", "holding_company")
    child_id = await create_org(client, "Child", "holding_company", parent_organization_id=top_id)

    itself = await client.patch(
        f"/api/organizations/{top_id}", json={"parent_organization_id": top_id}
    )
    loop = await client.patch(
        f"/api/organizations/{top_id}", json={"parent_organization_id": child_id}
    )
    assert itself.status_code == loop.status_code == 422
    assert (await organization(client, top_id))["parent_organization_id"] is None


async def test_an_unknown_parent_is_a_404_and_clearing_a_parent_works(client: AsyncClient) -> None:
    fund_id = await create_org(client, "Summit", "search_fund")
    company_id = await create_org(
        client, "ABC Fire", "operating_company", parent_organization_id=fund_id
    )
    unknown = await client.patch(
        f"/api/organizations/{company_id}", json={"parent_organization_id": MISSING_ID}
    )
    assert unknown.status_code == 404

    cleared = await client.patch(
        f"/api/organizations/{company_id}", json={"parent_organization_id": None}
    )
    assert cleared.status_code == 200
    assert cleared.json()["parent_organization_id"] is None
