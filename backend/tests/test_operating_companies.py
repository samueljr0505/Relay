"""Operating Companies: the list endpoint and the organization-roles endpoint behind its "Board
Members" column — both read-only aggregations over real related records, same principle as the
Search Funds list (see test_investments.py's endurance_backed tests for the established pattern).
"""

from httpx import AsyncClient


async def create_org(client: AsyncClient, name: str, organization_type: str) -> dict:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_person(client: AsyncClient, first_name: str, last_name: str, **fields) -> dict:
    response = await client.post(
        "/api/people", json={"first_name": first_name, "last_name": last_name, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def list_companies(client: AsyncClient) -> list[dict]:
    response = await client.get("/api/operating-companies")
    assert response.status_code == 200, response.text
    return response.json()


async def test_a_company_with_no_relationships_shows_zeroed_counts(client: AsyncClient) -> None:
    await create_org(client, "ABC Fire & Safety", "operating_company")

    companies = await list_companies(client)
    company = next(c for c in companies if c["name"] == "ABC Fire & Safety")
    assert company["parent_organization_name"] is None
    assert company["acquired_on"] is None
    assert company["operators"] == []
    assert company["investor_count"] == 0
    assert company["board_member_count"] == 0


async def test_the_list_reflects_a_real_acquisition(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    person = await create_person(client, "Sarah", "Chen", lifecycle={"stage": "prospect"})
    await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "searcher", "organization_id": fund["id"], "effective_on": "2025-01-15"},
    )
    await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "operator", "organization_id": company["id"], "effective_on": "2025-09-01"},
    )

    companies = await list_companies(client)
    row = next(c for c in companies if c["organization_id"] == company["id"])
    assert row["parent_organization_id"] == fund["id"]
    assert row["parent_organization_name"] == "Vanderbilt Partners"
    assert row["acquired_on"] == "2025-09-01"
    assert [o["name"] for o in row["operators"]] == ["Sarah Chen"]
    assert row["operators"][0]["person_id"] == person["id"]


async def test_investor_and_board_member_counts_come_from_real_records(client: AsyncClient) -> None:
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    investor = await create_org(client, "Peterson Partners ETA I", "investor")
    await client.post(
        f"/api/organizations/{company['id']}/investments",
        json={"investor_organization_id": investor["id"], "amount": "500000"},
    )
    board_member = await create_person(
        client,
        "Dan",
        "Rivera",
        roles=[{"organization_id": company["id"], "role_type": "board_member"}],
    )

    companies = await list_companies(client)
    row = next(c for c in companies if c["organization_id"] == company["id"])
    assert row["investor_count"] == 1
    assert row["board_member_count"] == 1

    roles = await client.get(f"/api/organizations/{company['id']}/roles")
    assert roles.status_code == 200, roles.text
    assert len(roles.json()) == 1
    assert roles.json()[0]["person_id"] == board_member["id"]
    assert roles.json()[0]["role_type"] == "board_member"


async def test_endurance_backed_is_derived_from_a_real_investment(client: AsyncClient) -> None:
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    other = await create_org(client, "Peterson Partners ETA I", "investor")

    before = next(c for c in await list_companies(client) if c["organization_id"] == company["id"])
    assert before["endurance_backed"] is False

    await client.post(
        f"/api/organizations/{company['id']}/investments",
        json={"investor_organization_id": other["id"]},
    )
    still_false = next(
        c for c in await list_companies(client) if c["organization_id"] == company["id"]
    )
    assert still_false["endurance_backed"] is False

    endurance = await create_org(client, "Endurance Capital Fund II", "investor")
    await client.post(
        f"/api/organizations/{company['id']}/investments",
        json={"investor_organization_id": endurance["id"]},
    )
    after = next(c for c in await list_companies(client) if c["organization_id"] == company["id"])
    assert after["endurance_backed"] is True


async def test_an_exited_operator_no_longer_counts_as_a_current_operator(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    person = await create_person(client, "Sarah", "Chen", lifecycle={"stage": "prospect"})
    await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "searcher", "organization_id": fund["id"], "effective_on": "2025-01-15"},
    )
    await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={"stage": "operator", "organization_id": company["id"], "effective_on": "2025-09-01"},
    )
    await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        json={
            "stage": "exited_operator",
            "organization_id": company["id"],
            "effective_on": "2026-01-01",
        },
    )

    companies = await list_companies(client)
    row = next(c for c in companies if c["organization_id"] == company["id"])
    assert row["operators"] == []


async def test_a_board_member_can_be_added_from_the_company_and_removed(
    client: AsyncClient,
) -> None:
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    person = await create_person(client, "Dan", "Rivera")

    created = await client.post(
        f"/api/organizations/{company['id']}/roles",
        json={"person_id": person["id"], "role_type": "board_member", "title": "Chair"},
    )
    assert created.status_code == 201, created.text
    assert created.json()["person_name"] == "Dan Rivera"
    assert created.json()["title"] == "Chair"

    row = next(c for c in await list_companies(client) if c["organization_id"] == company["id"])
    assert row["board_member_count"] == 1

    # The same seat is also visible from the Person record.
    detail = (await client.get(f"/api/people/{person['id']}")).json()
    assert [r["organization_id"] for r in detail["roles"]] == [company["id"]]

    deleted = await client.delete(f"/api/organizations/roles/{created.json()['id']}")
    assert deleted.status_code == 204
    assert (await client.get(f"/api/organizations/{company['id']}/roles")).json() == []
    row = next(c for c in await list_companies(client) if c["organization_id"] == company["id"])
    assert row["board_member_count"] == 0


async def test_role_creation_is_guarded(client: AsyncClient) -> None:
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    person = await create_person(client, "Dan", "Rivera")
    missing = "00000000-0000-0000-0000-000000000000"

    unknown_person = await client.post(
        f"/api/organizations/{company['id']}/roles", json={"person_id": missing}
    )
    assert unknown_person.status_code == 422

    unknown_org = await client.post(
        f"/api/organizations/{missing}/roles", json={"person_id": person["id"]}
    )
    assert unknown_org.status_code == 404

    backwards = await client.post(
        f"/api/organizations/{company['id']}/roles",
        json={"person_id": person["id"], "starts_at": "2026-01-01", "ends_at": "2025-01-01"},
    )
    assert backwards.status_code == 422

    first = await client.post(
        f"/api/organizations/{company['id']}/roles", json={"person_id": person["id"]}
    )
    assert first.status_code == 201
    duplicate = await client.post(
        f"/api/organizations/{company['id']}/roles", json={"person_id": person["id"]}
    )
    assert duplicate.status_code == 409

    # A seat that has ended doesn't block a new one.
    ended = await client.post(
        f"/api/organizations/{company['id']}/roles",
        json={"person_id": person["id"], "starts_at": "2020-01-01", "ends_at": "2021-01-01"},
    )
    assert ended.status_code == 201

    assert (await client.delete(f"/api/organizations/roles/{missing}")).status_code == 404


async def test_bulk_delete_removes_unused_companies_and_is_all_or_nothing(
    client: AsyncClient,
) -> None:
    free_a = await create_org(client, "Free A", "operating_company")
    free_b = await create_org(client, "Free B", "operating_company")
    in_use = await create_org(client, "In Use", "operating_company")
    investor = await create_org(client, "Peterson Partners ETA I", "investor")
    await client.post(
        f"/api/organizations/{in_use['id']}/investments",
        json={"investor_organization_id": investor["id"]},
    )

    refused = await client.request(
        "DELETE",
        "/api/operating-companies/bulk",
        json={"organization_ids": [free_a["id"], in_use["id"]]},
    )
    assert refused.status_code == 409, refused.text
    names = {c["name"] for c in await list_companies(client)}
    assert {"Free A", "In Use"} <= names

    deleted = await client.request(
        "DELETE",
        "/api/operating-companies/bulk",
        json={"organization_ids": [free_a["id"], free_b["id"], investor["id"]]},
    )
    assert deleted.status_code == 200, deleted.text
    # The investor isn't an operating company, so it's ignored rather than deleted.
    assert deleted.json()["deleted_count"] == 2
    assert (await client.get(f"/api/organizations/{investor['id']}")).status_code == 200
    names = {c["name"] for c in await list_companies(client)}
    assert "Free A" not in names and "Free B" not in names and "In Use" in names


async def test_a_company_can_be_marked_exited(client: AsyncClient) -> None:
    company = await create_org(client, "ABC Fire & Safety", "operating_company")
    updated = await client.patch(f"/api/organizations/{company['id']}", json={"status": "exited"})
    assert updated.status_code == 200, updated.text
    row = next(c for c in await list_companies(client) if c["organization_id"] == company["id"])
    assert row["status"] == "exited"
