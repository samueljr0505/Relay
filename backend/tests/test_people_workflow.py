"""People: search finds what the table shows, and a person added mid-journey never gets an invented
date."""

from httpx import AsyncClient

MISSING_ID = "00000000-0000-0000-0000-000000000000"


async def create_org(client: AsyncClient, name: str, organization_type: str) -> str:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def create_person(client: AsyncClient, first: str = "Sarah", **fields) -> dict:
    response = await client.post(
        "/api/people", json={"first_name": first, "last_name": "Chen", **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def search(client: AsyncClient, query: str) -> list[str]:
    response = await client.get("/api/people", params={"q": query})
    assert response.status_code == 200, response.text
    return [person["first_name"] for person in response.json()["items"]]


async def fund_and_company(client: AsyncClient) -> tuple[str, str]:
    fund = await create_org(client, "Summit Search", "search_fund")
    company = await create_org(client, "ABC Fire", "operating_company")
    return fund, company


async def acquisition_dates(client: AsyncClient, fund: str, company: str) -> tuple:
    fund_body = (await client.get(f"/api/search-funds/{fund}")).json()
    acquired = fund_body["portfolio_companies"][0]
    assert acquired["organization_id"] == company
    return acquired["acquired_on"], fund_body["search_end_date"]


async def test_people_search_finds_them_by_lead_lead_source_or_undergrad_school(
    client: AsyncClient,
) -> None:
    await create_person(client, "Ann", leads=["Sarah Jenkins"])
    await create_person(client, "Bo", lead_source="Conference")
    await create_person(client, "Cy", undergrad_school="Dartmouth")
    await create_person(client, "Di")

    assert await search(client, "jenkins") == ["Ann"]
    assert await search(client, "conference") == ["Bo"]
    assert await search(client, "dartmouth") == ["Cy"]


async def test_a_person_with_several_matches_is_listed_once(client: AsyncClient) -> None:
    await create_person(client, "Ann", leads=["Sarah Jenkins", "Alex Vance"], lead_source="Alex")

    response = await client.get("/api/people", params={"q": "alex"})

    assert [person["first_name"] for person in response.json()["items"]] == ["Ann"]
    assert response.json()["total"] == 1


async def test_stage_counts_follow_the_search_but_not_the_stage_filter(
    client: AsyncClient,
) -> None:
    fund, _ = await fund_and_company(client)
    await create_person(client, "Ann", leads=["Sarah Jenkins"])
    await create_person(
        client,
        "Bo",
        leads=["Sarah Jenkins"],
        lifecycle={"stage": "searcher", "organization_id": fund},
    )
    await create_person(client, "Cy")

    response = await client.get(
        "/api/people", params={"q": "jenkins", "lifecycle_stage": "searcher"}
    )

    body = response.json()
    assert [person["first_name"] for person in body["items"]] == ["Bo"]
    assert body["lifecycle_counts"] == {"prospect": 1, "searcher": 1}


async def test_an_operator_added_without_a_date_has_no_invented_dates(
    client: AsyncClient,
) -> None:
    fund, company = await fund_and_company(client)

    person = await create_person(
        client, lifecycle={"stage": "operator", "organization_id": company, "search_fund_id": fund}
    )

    assert [(p["started_on"], p["ended_on"]) for p in person["lifecycle"]] == [
        (None, None),
        (None, None),
    ]
    assert await acquisition_dates(client, fund, company) == (None, None)


async def test_an_operator_added_with_a_start_date_ends_the_search_that_day(
    client: AsyncClient,
) -> None:
    fund, company = await fund_and_company(client)

    person = await create_person(
        client,
        lifecycle={
            "stage": "operator",
            "organization_id": company,
            "search_fund_id": fund,
            "started_on": "2026-03-01",
        },
    )

    assert [(p["stage"], p["started_on"], p["ended_on"]) for p in person["lifecycle"]] == [
        ("searcher", None, "2026-03-01"),
        ("operator", "2026-03-01", None),
    ]
    assert await acquisition_dates(client, fund, company) == ("2026-03-01", "2026-03-01")


async def test_an_exited_operator_does_not_pass_their_exit_date_off_as_the_acquisition(
    client: AsyncClient,
) -> None:
    fund, company = await fund_and_company(client)

    person = await create_person(
        client,
        lifecycle={
            "stage": "exited_operator",
            "organization_id": company,
            "search_fund_id": fund,
            "started_on": "2026-09-15",
        },
    )

    assert [(p["stage"], p["started_on"], p["ended_on"]) for p in person["lifecycle"]] == [
        ("searcher", None, None),
        ("operator", None, "2026-09-15"),
        ("exited_operator", "2026-09-15", None),
    ]
    assert await acquisition_dates(client, fund, company) == (None, None)


async def test_people_can_be_filtered_to_those_with_unknown_stage_dates(
    client: AsyncClient,
) -> None:
    fund = await create_org(client, "Summit Search", "search_fund")
    await create_person(client, "Prospect", lifecycle={"stage": "prospect"})
    known = await create_person(client, "Dated", lifecycle={"stage": "prospect"})
    unknown = await create_person(client, "Unknown", lifecycle={"stage": "prospect"})
    for person, body in (
        (known, {"effective_on": "2025-01-15"}),
        (unknown, {"date_unknown": True}),
    ):
        moved = await client.post(
            f"/api/people/{person['id']}/lifecycle/transitions",
            json={"stage": "searcher", "organization_id": fund, **body},
        )
        assert moved.status_code == 201, moved.text

    response = await client.get("/api/people", params={"missing_dates": True})

    assert response.status_code == 200, response.text
    body = response.json()
    # A prospect never has a start date, by design, so only the searcher with an unknown date shows.
    assert [person["first_name"] for person in body["items"]] == ["Unknown"]
    assert body["total"] == 1
    assert body["lifecycle_counts"] == {"searcher": 1}

    # It combines with the stage tabs and search.
    assert (
        await client.get(
            "/api/people", params={"missing_dates": True, "lifecycle_stage": "operator"}
        )
    ).json()["total"] == 0
    everyone = (await client.get("/api/people")).json()
    assert everyone["total"] == 3


# ---- bulk add leads


async def lead_names(client: AsyncClient, person_id: str) -> list[str]:
    response = await client.get(f"/api/people/{person_id}")
    assert response.status_code == 200, response.text
    return response.json()["leads"] or []


async def test_bulk_add_leads_keeps_existing_leads_and_ignores_repeats(client: AsyncClient) -> None:
    ann = await create_person(client, "Ann", leads=["Sarah Jenkins"])
    bo = await create_person(client, "Bo")

    response = await client.patch(
        "/api/people/bulk",
        json={"person_ids": [ann["id"], bo["id"]], "add_leads": ["Alex Vance", "sarah jenkins"]},
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"updated_count": 2}
    assert await lead_names(client, ann["id"]) == ["Alex Vance", "Sarah Jenkins"]
    assert await lead_names(client, bo["id"]) == ["Alex Vance", "Sarah Jenkins"]


async def test_bulk_add_leads_changes_nothing_when_a_person_is_missing(client: AsyncClient) -> None:
    ann = await create_person(client, "Ann")

    response = await client.patch(
        "/api/people/bulk",
        json={"person_ids": [ann["id"], MISSING_ID], "add_leads": ["Alex Vance"]},
    )

    assert response.status_code == 404
    assert await lead_names(client, ann["id"]) == []


async def test_bulk_add_leads_changes_nothing_for_an_unknown_team_member(
    client: AsyncClient,
) -> None:
    ann = await create_person(client, "Ann")
    bo = await create_person(client, "Bo")

    response = await client.patch(
        "/api/people/bulk",
        json={"person_ids": [ann["id"], bo["id"]], "add_leads": ["Alex Vance", "Nobody Here"]},
    )

    assert response.status_code == 422
    assert "Nobody Here" in response.json()["detail"]
    assert await lead_names(client, ann["id"]) == []
    assert await lead_names(client, bo["id"]) == []


async def test_bulk_add_leads_needs_people_and_leads(client: AsyncClient) -> None:
    ann = await create_person(client, "Ann")

    assert (
        await client.patch("/api/people/bulk", json={"person_ids": [], "add_leads": ["Alex Vance"]})
    ).status_code == 422
    assert (
        await client.patch("/api/people/bulk", json={"person_ids": [ann["id"]], "add_leads": []})
    ).status_code == 422


# ---- bulk lead source


async def lead_source_of(client: AsyncClient, person_id: str) -> str | None:
    response = await client.get(f"/api/people/{person_id}")
    assert response.status_code == 200, response.text
    return response.json()["lead_source"]


async def test_bulk_set_lead_source_replaces_it_and_can_clear_it(client: AsyncClient) -> None:
    ann = await create_person(client, "Ann", lead_source="Referral")
    bo = await create_person(client, "Bo")
    ids = [ann["id"], bo["id"]]

    response = await client.patch(
        "/api/people/bulk/lead-source", json={"person_ids": ids, "lead_source": " LinkedIn "}
    )

    assert response.status_code == 200, response.text
    assert response.json() == {"updated_count": 2}
    assert await lead_source_of(client, ann["id"]) == "LinkedIn"
    assert await lead_source_of(client, bo["id"]) == "LinkedIn"

    cleared = await client.patch(
        "/api/people/bulk/lead-source", json={"person_ids": ids, "lead_source": None}
    )

    assert cleared.status_code == 200, cleared.text
    assert await lead_source_of(client, ann["id"]) is None
    assert await lead_source_of(client, bo["id"]) is None


async def test_bulk_set_lead_source_changes_nothing_when_a_person_is_missing(
    client: AsyncClient,
) -> None:
    ann = await create_person(client, "Ann", lead_source="Referral")

    response = await client.patch(
        "/api/people/bulk/lead-source",
        json={"person_ids": [ann["id"], MISSING_ID], "lead_source": "LinkedIn"},
    )

    assert response.status_code == 404
    assert await lead_source_of(client, ann["id"]) == "Referral"


async def test_bulk_set_lead_source_needs_people(client: AsyncClient) -> None:
    assert (
        await client.patch(
            "/api/people/bulk/lead-source", json={"person_ids": [], "lead_source": "LinkedIn"}
        )
    ).status_code == 422
