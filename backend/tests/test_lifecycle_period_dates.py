"""Filling in or correcting a stage's dates: the shared boundary moves on both sides, impossible
orders are refused, and a refused change leaves the history exactly as it was."""

from httpx import AsyncClient


async def create_person(client: AsyncClient, first_name: str = "Sarah") -> str:
    response = await client.post(
        "/api/people", json={"first_name": first_name, "last_name": "Chen", "lifecycle": {}}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def create_fund(client: AsyncClient, name: str = "Vanderbilt Partners") -> str:
    response = await client.post("/api/search-funds", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["organization_id"]


async def move(client: AsyncClient, person_id: str, **body) -> dict:
    response = await client.post(f"/api/people/{person_id}/lifecycle/transitions", json=body)
    assert response.status_code == 201, response.text
    return response.json()


async def history(client: AsyncClient, person_id: str) -> list[dict]:
    return (await client.get(f"/api/people/{person_id}")).json()["lifecycle"]


async def patch_period(client: AsyncClient, person_id: str, period_id: str, **body):
    return await client.patch(f"/api/people/{person_id}/lifecycle/periods/{period_id}", json=body)


async def searcher_with_unknown_date(client: AsyncClient) -> tuple[str, str]:
    fund = await create_fund(client)
    person = await create_person(client)
    await move(client, person, stage="searcher", organization_id=fund, date_unknown=True)
    return person, fund


async def test_an_unknown_start_can_be_filled_in_and_moves_the_neighbour(
    client: AsyncClient,
) -> None:
    person, _ = await searcher_with_unknown_date(client)
    prospect, searcher = await history(client, person)
    assert searcher["started_on"] is None

    response = await patch_period(client, person, searcher["id"], started_on="2026-02-01")

    assert response.status_code == 200, response.text
    prospect, searcher = await history(client, person)
    assert searcher["started_on"] == "2026-02-01"
    assert prospect["ended_on"] == "2026-02-01"


async def test_a_date_can_be_cleared_back_to_unknown(client: AsyncClient) -> None:
    fund = await create_fund(client)
    person = await create_person(client)
    await move(client, person, stage="searcher", organization_id=fund, effective_on="2026-02-01")
    _, searcher = await history(client, person)

    response = await patch_period(client, person, searcher["id"], started_on=None)

    assert response.status_code == 200, response.text
    prospect, searcher = await history(client, person)
    assert searcher["started_on"] is None
    assert prospect["ended_on"] is None


async def test_omitted_dates_are_left_alone(client: AsyncClient) -> None:
    fund = await create_fund(client)
    person = await create_person(client)
    await move(client, person, stage="searcher", organization_id=fund, effective_on="2026-02-01")
    await move(client, person, stage="prospect", effective_on="2026-05-01")
    _, searcher, _ = await history(client, person)

    response = await patch_period(client, person, searcher["id"], ended_on="2026-04-15")

    assert response.status_code == 200, response.text
    prospect, searcher, later = await history(client, person)
    assert searcher["started_on"] == "2026-02-01"
    assert searcher["ended_on"] == "2026-04-15"
    assert later["started_on"] == "2026-04-15"
    assert prospect["ended_on"] == "2026-02-01"


async def test_future_dates_and_backwards_ranges_are_refused_and_change_nothing(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client)
    person = await create_person(client)
    await move(client, person, stage="searcher", organization_id=fund, effective_on="2026-02-01")
    await move(client, person, stage="prospect", effective_on="2026-05-01")
    before = await history(client, person)
    searcher = before[1]

    future = await patch_period(client, person, searcher["id"], started_on="2999-01-01")
    backwards = await patch_period(client, person, searcher["id"], started_on="2026-06-01")
    too_early = await patch_period(
        client, person, searcher["id"], started_on="2026-01-01", ended_on="2026-04-01"
    )

    assert future.status_code == 422
    assert "in the future" in future.json()["detail"]
    assert backwards.status_code == 422
    assert "before the start date" in backwards.json()["detail"]
    assert too_early.status_code == 200
    changed = await history(client, person)
    assert changed[1]["started_on"] == "2026-01-01"
    assert changed[0]["ended_on"] == "2026-01-01"
    assert changed[2]["started_on"] == "2026-04-01"


async def test_a_start_cannot_precede_when_the_earlier_stage_began(client: AsyncClient) -> None:
    fund = await create_fund(client)
    person = await create_person(client)
    await move(client, person, stage="searcher", organization_id=fund, effective_on="2026-02-01")
    await move(client, person, stage="prospect", effective_on="2026-05-01")
    searcher, later = (await history(client, person))[1:]

    filled = await patch_period(client, person, searcher["id"], started_on="2026-01-01")
    assert filled.status_code == 200, filled.text
    first = (await history(client, person))[0]
    assert first["ended_on"] == "2026-01-01"

    first_started = await patch_period(client, person, first["id"], started_on="2025-06-01")
    assert first_started.status_code == 200, first_started.text
    refused = await patch_period(client, person, searcher["id"], started_on="2025-01-01")

    assert refused.status_code == 422
    assert "earlier stage began on 2025-06-01" in refused.json()["detail"]
    assert (await history(client, person))[1]["started_on"] == "2026-01-01"


async def test_the_current_stage_has_no_end_date(client: AsyncClient) -> None:
    person = await create_person(client)
    (current,) = await history(client, person)

    response = await patch_period(client, person, current["id"], ended_on="2026-01-01")

    assert response.status_code == 422
    assert (await history(client, person))[0]["ended_on"] is None


async def test_a_period_belonging_to_someone_else_is_not_found(client: AsyncClient) -> None:
    person = await create_person(client)
    other = await create_person(client, "Alex")
    (other_period,) = await history(client, other)

    response = await patch_period(client, person, other_period["id"], started_on="2026-01-01")

    assert response.status_code == 404
    assert (await history(client, other))[0]["started_on"] is None


async def test_an_acquisitions_operator_start_is_corrected_on_the_company(
    client: AsyncClient,
) -> None:
    fund = await create_fund(client)
    person = await create_person(client)
    await move(client, person, stage="searcher", organization_id=fund, effective_on="2026-01-01")
    company = (
        await client.post(
            "/api/organizations",
            json={"name": "ABC Services", "organization_type": "operating_company"},
        )
    ).json()["id"]
    acquired = await client.post(
        f"/api/search-funds/{fund}/portfolio-companies",
        json={
            "operating_company_id": company,
            "effective_on": "2026-09-01",
            "operator_person_id": person,
        },
    )
    assert acquired.status_code == 201, acquired.text
    periods = await history(client, person)
    operator = next(p for p in periods if p["stage"] == "operator")
    assert operator["started_on"] == "2026-09-01"

    response = await patch_period(client, person, operator["id"], started_on="2026-08-01")

    assert response.status_code == 409
    assert "acquisition date" in response.json()["detail"]
    searcher = next(p for p in await history(client, person) if p["stage"] == "searcher")
    assert searcher["ended_on"] == "2026-09-01"
