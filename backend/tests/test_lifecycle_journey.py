"""One person's and one company's whole journey across the three pages: search, acquire, exit,
reactivate, undo, and search again. After every step the people, fund and company views must still
describe the same facts."""

from httpx import AsyncClient


async def post(client: AsyncClient, path: str, body: dict, expected: int = 200) -> dict:
    response = await client.post(path, json=body)
    assert response.status_code == expected, f"{path}: {response.text}"
    return response.json() if response.content else {}


async def patch(client: AsyncClient, path: str, body: dict, expected: int = 200) -> dict:
    response = await client.patch(path, json=body)
    assert response.status_code == expected, f"{path}: {response.text}"
    return response.json()


async def new_fund(client: AsyncClient, name: str) -> str:
    return (await post(client, "/api/search-funds", {"name": name}, 201))["organization_id"]


async def new_searcher(client: AsyncClient, fund_id: str, first: str, started_on: str) -> str:
    person = await post(
        client,
        "/api/people",
        {"first_name": first, "last_name": "Test", "lifecycle": {"stage": "prospect"}},
        201,
    )
    await post(
        client,
        f"/api/people/{person['id']}/lifecycle/transitions",
        {"stage": "searcher", "organization_id": fund_id, "effective_on": started_on},
        201,
    )
    return person["id"]


async def person_view(client: AsyncClient, person_id: str) -> dict:
    return (await client.get(f"/api/people/{person_id}")).json()


async def stage_of(client: AsyncClient, person_id: str) -> str:
    return (await person_view(client, person_id))["lifecycle_stage"]


async def stages_of(client: AsyncClient, person_id: str) -> list[str]:
    return [p["stage"] for p in (await person_view(client, person_id))["lifecycle"]]


async def company_view(client: AsyncClient, company_id: str) -> dict:
    rows = (await client.get("/api/operating-companies")).json()
    return next(row for row in rows if row["organization_id"] == company_id)


async def assert_pages_agree(client: AsyncClient, people: list[str]) -> None:
    """The company page's operators are exactly the people whose current stage is Operator there,
    and a fund's phase follows from its companies."""
    companies = (await client.get("/api/operating-companies")).json()
    for company in companies:
        listed = sorted(o["person_id"] for o in company["operators"])
        actual = []
        for person_id in people:
            person = await person_view(client, person_id)
            current = next((p for p in person["lifecycle"] if p["is_current"]), None)
            if (
                current
                and current["stage"] == "operator"
                and current["organization_name"] == company["name"]
            ):
                actual.append(person_id)
        assert listed == sorted(actual), f"{company['name']} operators disagree with people"
    for fund in (await client.get("/api/search-funds")).json():
        full = (await client.get(f"/api/search-funds/{fund['organization_id']}")).json()
        if full["portfolio_companies"]:
            assert full["phase"] == "acquired", (
                f"{full['name']} has a company but is {full['phase']}"
            )
            assert full["search_end_date"] == min(
                (c["acquired_on"] for c in full["portfolio_companies"] if c["acquired_on"]),
                default=None,
            )
        else:
            assert full["phase"] != "acquired", f"{full['name']} is acquired with no company"


async def test_a_company_and_its_people_through_acquire_exit_reactivate_and_undo(
    client: AsyncClient,
) -> None:
    fund = await new_fund(client, "Summit")
    ann = await new_searcher(client, fund, "Ann", "2025-01-15")
    bo = await new_searcher(client, fund, "Bo", "2025-01-15")
    people = [ann, bo]
    await assert_pages_agree(client, people)

    company = await post(
        client,
        "/api/operating-companies",
        {"name": "ABC Fire", "search_fund_id": fund, "acquired_on": "2025-09-01"},
        201,
    )
    await assert_pages_agree(client, people)
    assert await stage_of(client, ann) == "operator"

    await patch(
        client,
        f"/api/operating-companies/{company['id']}/acquisition",
        {"acquired_on": "2025-08-15"},
    )
    await assert_pages_agree(client, people)

    await post(
        client,
        f"/api/operating-companies/{company['id']}/exit",
        {"exited_on": "2026-03-01", "end_operators": True},
    )
    assert await stage_of(client, ann) == "exited_operator"
    await patch(
        client, f"/api/operating-companies/{company['id']}/exit", {"exited_on": "2026-02-01"}
    )
    await assert_pages_agree(client, people)
    await post(
        client, f"/api/operating-companies/{company['id']}/reactivate", {"restore_roles": True}
    )
    assert await stage_of(client, ann) == "operator"
    assert (await company_view(client, company["id"]))["status"] == "active"
    await assert_pages_agree(client, people)

    undone = await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    assert undone.status_code == 200, undone.text
    for person_id in people:
        assert await stage_of(client, person_id) == "searcher"
    fund_state = (await client.get(f"/api/search-funds/{fund}")).json()
    assert fund_state["phase"] != "acquired" and fund_state["search_end_date"] is None
    await assert_pages_agree(client, people)

    # The same people can acquire again: Ann moves to the company, and Bo goes with her.
    moved = await client.post(
        f"/api/people/{ann}/lifecycle/transitions",
        json={
            "stage": "operator",
            "organization_id": company["id"],
            "effective_on": "2025-10-01",
        },
    )
    assert moved.status_code == 201, moved.text
    await assert_pages_agree(client, people)
    assert await stages_of(client, ann) == ["prospect", "searcher", "operator"]

    # Then, as serial entrepreneurs, Ann exits and searches again with a new fund.
    await post(
        client,
        f"/api/people/{ann}/lifecycle/transitions",
        {
            "stage": "exited_operator",
            "organization_id": company["id"],
            "effective_on": "2026-01-01",
        },
        201,
    )
    next_fund = await new_fund(client, "Next Fund")
    await post(
        client,
        f"/api/people/{ann}/lifecycle/transitions",
        {"stage": "searcher", "organization_id": next_fund, "effective_on": "2026-02-01"},
        201,
    )
    assert await stages_of(client, ann) == [
        "prospect",
        "searcher",
        "operator",
        "exited_operator",
        "searcher",
    ]
    await assert_pages_agree(client, people)


async def test_a_search_that_ends_and_the_people_who_search_again(client: AsyncClient) -> None:
    fund = await new_fund(client, "Summit")
    ann = await new_searcher(client, fund, "Ann", "2025-01-15")
    bo = await new_searcher(client, fund, "Bo", "2025-02-01")
    people = [ann, bo]

    await post(client, f"/api/search-funds/{fund}/conclude", {})
    for person_id in people:
        assert await stage_of(client, person_id) == "prospect"
    fund_state = (await client.get(f"/api/search-funds/{fund}")).json()
    assert fund_state["phase"] == "closed" and fund_state["search_end_date"] is None

    # Filling in the fund's date doesn't invent when each person's stage ended: those stay unknown
    # and are listed under the People filter until someone sets them.
    await patch(client, f"/api/search-funds/{fund}/conclusion", {"effective_on": "2026-01-10"})
    for person_id in people:
        returned = (await person_view(client, person_id))["lifecycle"]
        assert (returned[-2]["stage"], returned[-2]["ended_on"]) == ("searcher", None)
        assert (returned[-1]["stage"], returned[-1]["started_on"]) == ("prospect", None)
    flagged = (await client.get("/api/people", params={"missing_dates": True})).json()
    assert sorted(p["id"] for p in flagged["items"]) == sorted(people)

    # Setting one person's date from their own record clears them from that list.
    ann_view = await person_view(client, ann)
    searcher_period = ann_view["lifecycle"][-2]
    await patch(
        client,
        f"/api/people/{ann}/lifecycle/periods/{searcher_period['id']}",
        {"ended_on": "2026-01-10"},
    )
    flagged = (await client.get("/api/people", params={"missing_dates": True})).json()
    assert [p["id"] for p in flagged["items"]] == [bo]
    await assert_pages_agree(client, people)

    # The returned prospects can search again with another fund.
    other = await new_fund(client, "Second Try")
    for person_id in people:
        await post(
            client,
            f"/api/people/{person_id}/lifecycle/transitions",
            {"stage": "searcher", "organization_id": other, "effective_on": "2026-02-01"},
            201,
        )
    assert await stages_of(client, ann) == ["prospect", "searcher", "prospect", "searcher"]
    await assert_pages_agree(client, people)

    # Their new fund buys a company; the ended fund is unaffected.
    await post(
        client,
        "/api/operating-companies",
        {"name": "Second Co", "search_fund_id": other, "acquired_on": "2026-06-01"},
        201,
    )
    await assert_pages_agree(client, people)
    ended = (await client.get(f"/api/search-funds/{fund}")).json()
    assert ended["phase"] == "closed" and ended["search_end_date"] == "2026-01-10"


async def test_deleting_a_person_or_a_company_leaves_the_other_pages_consistent(
    client: AsyncClient,
) -> None:
    fund = await new_fund(client, "Summit")
    ann = await new_searcher(client, fund, "Ann", "2025-01-15")
    bo = await new_searcher(client, fund, "Bo", "2025-01-15")
    company = await post(
        client,
        "/api/operating-companies",
        {"name": "ABC Fire", "search_fund_id": fund, "acquired_on": "2025-09-01"},
        201,
    )

    assert (await client.delete(f"/api/people/{bo}")).status_code == 204
    await assert_pages_agree(client, [ann])
    assert [o["person_id"] for o in (await company_view(client, company["id"]))["operators"]] == [
        ann
    ]

    # A company people are still linked to can't be deleted, and nothing changes when it's refused.
    refused = await client.delete(f"/api/organizations/{company['id']}")
    assert refused.status_code == 409, refused.text
    assert await stage_of(client, ann) == "operator"
    await assert_pages_agree(client, [ann])

    # Undo the acquisition and the same company can go; the fund is searching again.
    await client.delete(f"/api/operating-companies/{company['id']}/acquisition")
    assert (await client.delete(f"/api/organizations/{company['id']}")).status_code == 204
    fund_state = (await client.get(f"/api/search-funds/{fund}")).json()
    assert fund_state["portfolio_companies"] == [] and fund_state["phase"] != "acquired"
    assert await stage_of(client, ann) == "searcher"
    await assert_pages_agree(client, [ann])
