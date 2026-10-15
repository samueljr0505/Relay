"""People: search finds what the table shows, and a person added mid-journey never gets an invented
date."""

from httpx import AsyncClient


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
