"""Search funds: a search that ends keeps its history honest. Concluding without a date leaves the
date unknown, and an ended search can't be reopened or invented through a generic edit."""

from httpx import AsyncClient


async def create_fund(client: AsyncClient, name: str = "Vanderbilt Partners", **fields) -> str:
    response = await client.post("/api/search-funds", json={"name": name, **fields})
    assert response.status_code == 201, response.text
    return response.json()["organization_id"]


async def create_searcher(client: AsyncClient, fund_id: str, started_on: str) -> dict:
    person = await client.post(
        "/api/people", json={"first_name": "Sarah", "last_name": "Chen", "lifecycle": {}}
    )
    assert person.status_code == 201, person.text
    moved = await client.post(
        f"/api/people/{person.json()['id']}/lifecycle/transitions",
        json={"stage": "searcher", "organization_id": fund_id, "effective_on": started_on},
    )
    assert moved.status_code == 201, moved.text
    return person.json()


async def test_concluding_without_a_date_leaves_every_end_date_unknown(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client)
    person = await create_searcher(client, fund, "2026-01-15")

    response = await client.post(f"/api/search-funds/{fund}/conclude", json={})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["phase"] == "closed"
    assert body["search_end_date"] is None

    periods = (await client.get(f"/api/people/{person['id']}")).json()["lifecycle"]
    searcher, prospect = periods[-2], periods[-1]
    assert searcher["stage"] == "searcher"
    assert searcher["ended_on"] is None
    assert prospect["stage"] == "prospect"
    assert prospect["started_on"] is None


async def test_a_conclusion_date_cannot_precede_the_search_or_be_in_the_future(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client, search_start_date="2026-03-01")

    before = await client.post(
        f"/api/search-funds/{fund}/conclude", json={"effective_on": "2026-02-01"}
    )
    future = await client.post(
        f"/api/search-funds/{fund}/conclude", json={"effective_on": "2999-01-01"}
    )

    assert before.status_code == 422
    assert "before the search began" in before.json()["detail"]
    assert future.status_code == 422
    assert "in the future" in future.json()["detail"]
    assert (await client.get(f"/api/search-funds/{fund}")).json()["phase"] == "pre_search"


async def test_a_failed_conclusion_changes_nothing(client: AsyncClient) -> None:
    fund = await create_fund(client)
    person = await create_searcher(client, fund, "2026-06-01")

    response = await client.post(
        f"/api/search-funds/{fund}/conclude", json={"effective_on": "2026-05-01"}
    )

    assert response.status_code == 422
    assert (await client.get(f"/api/search-funds/{fund}")).json()["phase"] == "pre_search"
    assert (await client.get(f"/api/people/{person['id']}")).json()["lifecycle_stage"] == "searcher"


async def test_an_ended_search_cannot_be_reopened_by_editing_its_status(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client)
    concluded = await client.post(
        f"/api/search-funds/{fund}/conclude", json={"effective_on": "2026-09-15"}
    )
    assert concluded.status_code == 200, concluded.text

    reopened = await client.patch(f"/api/search-funds/{fund}", json={"phase": "searching"})

    assert reopened.status_code == 422
    assert "already ended" in reopened.json()["detail"]
    body = (await client.get(f"/api/search-funds/{fund}")).json()
    assert body["phase"] == "closed"
    assert body["search_end_date"] == "2026-09-15"


async def test_other_edits_to_an_ended_search_still_work(client: AsyncClient) -> None:
    fund = await create_fund(client)
    await client.post(f"/api/search-funds/{fund}/conclude", json={})

    renamed = await client.patch(f"/api/search-funds/{fund}", json={"name": "Vanderbilt Capital"})

    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Vanderbilt Capital"


async def test_an_acquired_fund_cannot_be_moved_back_to_searching(client: AsyncClient) -> None:
    fund = await create_fund(client)
    company = (
        await client.post(
            "/api/organizations",
            json={"name": "ABC Services", "organization_type": "operating_company"},
        )
    ).json()["id"]
    acquired = await client.post(
        f"/api/search-funds/{fund}/portfolio-companies",
        json={"operating_company_id": company, "effective_on": "2026-09-01"},
    )
    assert acquired.status_code == 201, acquired.text

    response = await client.patch(f"/api/search-funds/{fund}", json={"phase": "searching"})

    assert response.status_code == 422
    assert (await client.get(f"/api/search-funds/{fund}")).json()["phase"] == "acquired"


async def test_a_new_fund_cannot_be_created_already_acquired_or_concluded(
    client: AsyncClient,
) -> None:
    for phase in ("acquired", "closed"):
        response = await client.post(
            "/api/search-funds", json={"name": f"Fund {phase}", "phase": phase}
        )
        assert response.status_code == 422, phase

    listed = (await client.get("/api/search-funds")).json()
    assert listed == []


async def test_an_unknown_conclusion_date_can_be_filled_in_later(client: AsyncClient) -> None:
    fund = await create_fund(client)
    person = await create_searcher(client, fund, "2026-01-15")
    await client.post(f"/api/search-funds/{fund}/conclude", json={})

    filled = await client.patch(
        f"/api/search-funds/{fund}/conclusion", json={"effective_on": "2026-03-01"}
    )

    assert filled.status_code == 200, filled.text
    assert filled.json()["search_end_date"] == "2026-03-01"
    # Who left when is not guessed: the person's own dates stay unknown until set on their record.
    searcher, prospect = (await client.get(f"/api/people/{person['id']}")).json()["lifecycle"][-2:]
    assert searcher["ended_on"] is None and prospect["started_on"] is None


async def test_a_corrected_conclusion_date_carries_to_the_searchers_it_returned(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client)
    person = await create_searcher(client, fund, "2026-01-15")
    await client.post(f"/api/search-funds/{fund}/conclude", json={"effective_on": "2026-03-01"})

    corrected = await client.patch(
        f"/api/search-funds/{fund}/conclusion", json={"effective_on": "2026-02-20"}
    )

    assert corrected.status_code == 200, corrected.text
    assert corrected.json()["search_end_date"] == "2026-02-20"
    searcher, prospect = (await client.get(f"/api/people/{person['id']}")).json()["lifecycle"][-2:]
    assert (searcher["stage"], searcher["ended_on"]) == ("searcher", "2026-02-20")
    assert (prospect["stage"], prospect["started_on"]) == ("prospect", "2026-02-20")


async def test_a_conclusion_date_correction_is_validated_and_changes_nothing_when_refused(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client, search_start_date="2026-01-01")
    person = await create_searcher(client, fund, "2026-01-15")
    path = f"/api/search-funds/{fund}/conclusion"

    still_searching = await client.patch(path, json={"effective_on": "2026-03-01"})
    assert still_searching.status_code == 409

    await client.post(f"/api/search-funds/{fund}/conclude", json={"effective_on": "2026-03-01"})
    future = await client.patch(path, json={"effective_on": "2999-01-01"})
    before_search = await client.patch(path, json={"effective_on": "2025-12-01"})
    before_searcher = await client.patch(path, json={"effective_on": "2026-01-05"})

    assert future.status_code == 422 and "future" in future.json()["detail"]
    assert (
        before_search.status_code == 422
        and "before the search began" in before_search.json()["detail"]
    )
    assert (
        before_searcher.status_code == 422 and "began searching" in before_searcher.json()["detail"]
    )
    assert (await client.get(f"/api/search-funds/{fund}")).json()["search_end_date"] == "2026-03-01"
    searcher, prospect = (await client.get(f"/api/people/{person['id']}")).json()["lifecycle"][-2:]
    assert searcher["ended_on"] == "2026-03-01" and prospect["started_on"] == "2026-03-01"


async def test_an_acquired_fund_has_no_conclusion_date_to_correct(client: AsyncClient) -> None:
    fund = await create_fund(client)
    company = (
        await client.post(
            "/api/organizations",
            json={"name": "ABC Services", "organization_type": "operating_company"},
        )
    ).json()["id"]
    await client.post(
        f"/api/search-funds/{fund}/portfolio-companies",
        json={"operating_company_id": company, "effective_on": "2026-09-01"},
    )

    response = await client.patch(
        f"/api/search-funds/{fund}/conclusion", json={"effective_on": "2026-09-02"}
    )

    assert response.status_code == 409
