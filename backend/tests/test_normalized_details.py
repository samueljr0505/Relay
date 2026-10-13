"""Child and lookup tables behind people, organizations and search funds.

The API keeps its flat fields (`mba_school`, `industry`, ...). These tests check that they land in
shared lookup rows, that the new endpoints work, and that deleting a person removes their children.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


async def count(session_factory: async_sessionmaker[AsyncSession], sql: str) -> int:
    async with session_factory() as session:
        return (await session.execute(text(sql))).scalar_one()


async def team_member_id(client: AsyncClient) -> str:
    """Any seeded CRM user — manual activities must say who logged them."""
    return (await client.get("/api/team-members")).json()[0]["id"]


async def acting(client: AsyncClient) -> dict[str, str]:
    """Request headers naming the CRM user the request is made as; activities are logged by them."""
    return {"X-Acting-Team-Member": await team_member_id(client)}


async def create_person(client: AsyncClient, first: str = "Sarah", **fields) -> dict:
    response = await client.post(
        "/api/people", json={"first_name": first, "last_name": "Chen", **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_org(client: AsyncClient, name: str, organization_type: str, **fields) -> dict:
    response = await client.post(
        "/api/organizations", json={"name": name, "organization_type": organization_type, **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


# ---------------------------------------------------------------- education


async def test_education_keeps_the_flat_shape(client: AsyncClient) -> None:
    person = await create_person(
        client,
        mba_school="Stanford GSB",
        undergrad_school="Princeton University",
        graduation_year=2020,
    )
    assert person["mba_school"] == "Stanford GSB"
    assert person["undergrad_school"] == "Princeton University"
    assert person["graduation_year"] == 2020


async def test_a_school_is_stored_once_however_it_is_typed(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    await create_person(client, "Ann", mba_school="Stanford GSB")
    second = await create_person(client, "Bo", mba_school="  stanford   gsb ")
    assert second["mba_school"] == "Stanford GSB"
    assert await count(session_factory, "SELECT count(*) FROM schools") == 1


async def test_people_search_finds_them_by_mba_school(client: AsyncClient) -> None:
    await create_person(client, "Ann", mba_school="Wharton")
    await create_person(client, "Bo", mba_school="Stanford GSB")
    response = await client.get("/api/people", params={"q": "wharton"})
    assert [p["first_name"] for p in response.json()["items"]] == ["Ann"]


async def test_people_search_matches_a_full_first_and_last_name(client: AsyncClient) -> None:
    await create_person(client, "Ryan", last_name="Paul")
    await create_person(client, "Ryan", last_name="Smith")
    response = await client.get("/api/people", params={"q": "Ryan Paul"})
    assert [p["first_name"] + " " + p["last_name"] for p in response.json()["items"]] == [
        "Ryan Paul"
    ]


async def test_people_search_finds_them_by_search_fund_or_employer(client: AsyncClient) -> None:
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")
    await create_person(
        client, "Ann", lifecycle={"stage": "searcher", "organization_id": fund["id"]}
    )
    bo = await create_person(client, "Bo")
    await client.post(
        f"/api/people/{bo['id']}/employment", json={"employer_name": "McKinsey & Company"}
    )

    by_fund = await client.get("/api/people", params={"q": "vanderbilt"})
    assert [p["first_name"] for p in by_fund.json()["items"]] == ["Ann"]

    by_employer = await client.get("/api/people", params={"q": "mckinsey"})
    assert [p["first_name"] for p in by_employer.json()["items"]] == ["Bo"]


async def test_people_can_sort_by_last_contact(client: AsyncClient) -> None:
    await create_person(client, "Ann")
    bo = await create_person(client, "Bo")
    await client.post(
        f"/api/people/{bo['id']}/interactions",
        json={
            "interaction_type": "call",
            "occurred_at": "2026-01-10T15:00:00Z",
        },
        headers=await acting(client),
    )

    newest_first = await client.get("/api/people", params={"sort": "last_contact_at_desc"})
    names = [p["first_name"] for p in newest_first.json()["items"]]
    # Bo has a real last contact; Ann's is null and sorts last regardless of direction.
    assert names.index("Bo") < names.index("Ann")


async def test_updating_and_clearing_the_mba_school(client: AsyncClient) -> None:
    person = await create_person(client, mba_school="Wharton", graduation_year=2019)
    updated = await client.patch(f"/api/people/{person['id']}", json={"mba_school": "Kellogg"})
    assert updated.json()["mba_school"] == "Kellogg"
    assert updated.json()["graduation_year"] == 2019
    cleared = await client.patch(f"/api/people/{person['id']}", json={"mba_school": None})
    assert cleared.json()["mba_school"] is None
    assert cleared.json()["graduation_year"] == 2019


async def test_a_graduation_year_alone_is_kept(client: AsyncClient) -> None:
    person = await create_person(client, graduation_year=2021)
    assert person["graduation_year"] == 2021
    assert person["mba_school"] is None


async def test_education_records_can_be_listed_added_edited_and_deleted(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(client, mba_school="Wharton", graduation_year=2020)
    base = f"/api/people/{person['id']}/education"

    # The MBA set via the flat person fields already shows up as a real education record.
    listed = (await client.get(base)).json()
    assert [(row["degree_type"], row["school_name"]) for row in listed] == [("mba", "Wharton")]

    added = await client.post(
        base, json={"degree_type": "other", "school": "  INSEAD  ", "graduation_year": 2015}
    )
    assert added.status_code == 201, added.text
    assert added.json()["school_name"] == "INSEAD"
    assert (
        await count(session_factory, "SELECT count(*) FROM schools WHERE lower(name) = 'insead'")
        == 1
    )

    updated = await client.patch(
        f"/api/education/{added.json()['id']}", json={"graduation_year": 2016}
    )
    assert updated.json()["graduation_year"] == 2016
    assert updated.json()["school_name"] == "INSEAD"

    assert len((await client.get(base)).json()) == 2
    assert (await client.delete(f"/api/education/{added.json()['id']}")).status_code == 204
    assert len((await client.get(base)).json()) == 1


async def test_education_validation(client: AsyncClient) -> None:
    person = await create_person(client, mba_school="Wharton")
    base = f"/api/people/{person['id']}/education"
    # A second MBA conflicts with the one already on file.
    duplicate = await client.post(base, json={"degree_type": "mba", "school": "Kellogg"})
    assert duplicate.status_code == 409
    assert (
        await client.post(base, json={"degree_type": "carrier pigeon", "school": "X"})
    ).status_code == 422
    missing_id = "00000000-0000-0000-0000-000000000000"
    assert (
        await client.post(
            f"/api/people/{missing_id}/education", json={"degree_type": "mba", "school": "X"}
        )
    ).status_code == 404
    assert (
        await client.patch(f"/api/education/{missing_id}", json={"graduation_year": 2020})
    ).status_code == 404
    assert (await client.delete(f"/api/education/{missing_id}")).status_code == 404


# ---------------------------------------------------------------- leads and lead source


async def test_endurance_leads_link_to_the_team_roster(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(client, endurance_leads=["Sarah Jenkins", "alex vance"])
    assert person["endurance_leads"] == ["Alex Vance", "Sarah Jenkins"]
    assert await count(session_factory, "SELECT count(*) FROM person_leads") == 2


async def test_an_unknown_lead_is_refused_and_nothing_is_created(client: AsyncClient) -> None:
    response = await client.post(
        "/api/people",
        json={"first_name": "Sam", "last_name": "Lee", "endurance_leads": ["Nobody Here"]},
    )
    assert response.status_code == 422
    assert "Nobody Here" in response.text
    assert (await client.get("/api/people")).json()["total"] == 0


async def test_a_person_with_no_leads_reports_none(client: AsyncClient) -> None:
    assert (await create_person(client))["endurance_leads"] is None


async def test_a_lead_source_is_stored_once_however_it_is_typed(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    first = await create_person(client, "Ann", lead_source="Referral")
    second = await create_person(client, "Bo", lead_source="referral ")
    assert first["lead_source"] == second["lead_source"] == "Referral"
    assert await count(session_factory, "SELECT count(*) FROM lead_sources") == 1


async def test_team_members_endpoint_lists_the_roster(client: AsyncClient) -> None:
    names = [member["name"] for member in (await client.get("/api/team-members")).json()]
    assert {"Alex Vance", "Claire Sterling", "Jordan Reed", "Sarah Jenkins"} <= set(names)
    assert names == sorted(names)


# ---------------------------------------------------------------- industries and fund targets


async def test_industry_is_shared_between_organizations(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    first = await create_org(client, "Co A", "operating_company", industry="Media")
    second = await create_org(client, "Co B", "operating_company", industry="media")
    assert first["industry"] == second["industry"] == "Media"
    assert await count(session_factory, "SELECT count(*) FROM industries") == 1

    cleared = await client.patch(f"/api/organizations/{first['id']}", json={"industry": None})
    assert cleared.json()["industry"] is None
    assert (await client.get(f"/api/organizations/{second['id']}")).json()["industry"] == "Media"


async def test_search_fund_targets_round_trip(client: AsyncClient) -> None:
    response = await client.post(
        "/api/search-funds",
        json={
            "name": "Fund A",
            "target_industries": ["Healthcare", "Manufacturing"],
            "target_geographies": ["Texas", "Southeast"],
            "target_revenue_min": "1000000",
            "target_ebitda_max": "500000",
        },
    )
    assert response.status_code == 201, response.text
    fund = response.json()
    assert fund["target_industries"] == ["Healthcare", "Manufacturing"]
    assert fund["target_geographies"] == ["Southeast", "Texas"]
    assert float(fund["target_revenue_min"]) == 1_000_000
    assert fund["target_revenue_max"] is None
    assert float(fund["target_ebitda_max"]) == 500_000


async def test_search_fund_no_longer_has_its_own_industry_field(client: AsyncClient) -> None:
    """A still-searching fund has Target Industries, not one intrinsic Industry — the field was
    superseded and is no longer part of the search-fund API surface (Operating Companies still
    have their own `industry`/sector via the generic `/api/organizations` endpoint)."""
    response = await client.post(
        "/api/search-funds", json={"name": "Fund Z", "industry": "Finance"}
    )
    assert response.status_code == 201, response.text
    assert "industry" not in response.json()


async def test_target_revenue_and_ebitda_reject_an_inverted_range(client: AsyncClient) -> None:
    refused = await client.post(
        "/api/search-funds",
        json={"name": "Fund C", "target_revenue_min": "5000000", "target_revenue_max": "1000000"},
    )
    assert refused.status_code == 422
    assert "Target Revenue Min" in refused.json()["detail"]

    fund = (
        await client.post("/api/search-funds", json={"name": "Fund D", "target_ebitda_min": "100"})
    ).json()
    # Patching just the max, against an existing min, must still catch the inversion.
    patched = await client.patch(
        f"/api/search-funds/{fund['organization_id']}", json={"target_ebitda_max": "50"}
    )
    assert patched.status_code == 422
    assert "Target EBITDA Min" in patched.json()["detail"]
    unchanged = (await client.get(f"/api/search-funds/{fund['organization_id']}")).json()
    assert float(unchanged["target_ebitda_min"]) == 100
    assert unchanged["target_ebitda_max"] is None

    # A one-sided range (the other left null) is always fine.
    one_sided = await client.post(
        "/api/search-funds", json={"name": "Fund E", "target_revenue_min": "1000000"}
    )
    assert one_sided.status_code == 201, one_sided.text


async def test_search_fund_dates_can_be_patched_after_creation(client: AsyncClient) -> None:
    """A PATCH that resends an existing search_start_date must not 500 — dates come back from
    `model_dump(mode="json")` as strings, which need to be re-typed before a bare setattr."""
    created = await client.post(
        "/api/search-funds",
        json={"name": "Fund B", "search_start_date": "2025-05-07"},
    )
    fund_id = created.json()["organization_id"]

    patched = await client.patch(
        f"/api/search-funds/{fund_id}", json={"search_start_date": "2025-05-07"}
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["search_start_date"] == "2025-05-07"

    repatched = await client.patch(
        f"/api/search-funds/{fund_id}", json={"search_start_date": "2025-06-01"}
    )
    assert repatched.status_code == 200, repatched.text
    assert repatched.json()["search_start_date"] == "2025-06-01"


async def test_search_end_date_is_not_a_generic_editable_field(client: AsyncClient) -> None:
    """search_end_date is set only by the acquisition/conclude-search actions (see lifecycle.py) —
    a generic edit sending it is silently ignored, exactly like commitment_status, so it can never
    drift from a company's own acquired_on."""
    created = await client.post(
        "/api/search-funds", json={"name": "Fund B", "search_end_date": "2025-09-01"}
    )
    assert created.json()["search_end_date"] is None

    patched = await client.patch(
        f"/api/search-funds/{created.json()['organization_id']}",
        json={"search_end_date": "2025-09-01"},
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["search_end_date"] is None


async def test_search_fund_targets_can_be_replaced_and_cleared(client: AsyncClient) -> None:
    fund = (
        await client.post(
            "/api/search-funds",
            json={
                "name": "Fund A",
                "target_industries": ["Healthcare"],
                "target_geographies": ["Texas", "Ohio"],
                "target_revenue_min": "100",
            },
        )
    ).json()
    url = f"/api/search-funds/{fund['organization_id']}"
    changed = (
        await client.patch(
            url, json={"target_geographies": ["Ohio", "Utah"], "target_industries": ["Logistics"]}
        )
    ).json()
    assert changed["target_geographies"] == ["Ohio", "Utah"]
    assert changed["target_industries"] == ["Logistics"]
    assert float(changed["target_revenue_min"]) == 100

    cleared = (
        await client.patch(
            url,
            json={"target_revenue_min": None, "target_geographies": [], "target_industries": None},
        )
    ).json()
    assert cleared["target_revenue_min"] is None
    assert cleared["target_geographies"] is None
    assert cleared["target_industries"] is None


async def test_search_fund_bulk_delete_cleans_up_targets(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    fund = (
        await client.post(
            "/api/search-funds",
            json={
                "name": "Fund A",
                "target_industries": ["Finance"],
                "target_geographies": ["Ohio"],
                "target_ebitda_min": "5",
            },
        )
    ).json()
    deleted = await client.request(
        "DELETE", "/api/search-funds/bulk", json={"organization_ids": [fund["organization_id"]]}
    )
    assert deleted.json() == {"deleted_count": 1}
    for table in (
        "search_fund_target_industries",
        "search_fund_target_geographies",
        "search_fund_criteria",
    ):
        assert await count(session_factory, f"SELECT count(*) FROM {table}") == 0
    # The shared industry list survives.
    assert await count(session_factory, "SELECT count(*) FROM industries") == 1


# ---------------------------------------------------------------- roles


@pytest.mark.parametrize("role_type", ["searcher", "operator"])
async def test_lifecycle_stages_are_not_accepted_as_roles(
    client: AsyncClient, role_type: str
) -> None:
    fund = await create_org(client, "Fund", "search_fund")
    response = await client.post(
        "/api/people",
        json={
            "first_name": "Sam",
            "last_name": "Lee",
            "roles": [{"organization_id": fund["id"], "role_type": role_type}],
        },
    )
    assert response.status_code == 422


async def test_a_board_seat_is_a_valid_role(client: AsyncClient) -> None:
    company = await create_org(client, "Co", "operating_company")
    person = await create_person(
        client, roles=[{"organization_id": company["id"], "role_type": "board_member"}]
    )
    assert [role["role_type"] for role in person["roles"]] == ["board_member"]


# ---------------------------------------------------------------- interactions


async def test_last_contact_is_derived_from_interactions(client: AsyncClient) -> None:
    person = await create_person(client)
    assert person["last_contact_at"] is None
    base = f"/api/people/{person['id']}/interactions"

    older = await client.post(
        base,
        json={
            "interaction_type": "call",
            "occurred_at": "2026-01-10T15:00:00Z",
        },
        headers=await acting(client),
    )
    newer = await client.post(
        base,
        json={
            "interaction_type": "meeting",
            "summary": "Coffee",
            "occurred_at": "2026-03-05T18:30:00Z",
        },
        headers=await acting(client),
    )
    assert older.status_code == newer.status_code == 201

    listed = (await client.get(base)).json()
    assert [item["interaction_type"] for item in listed] == ["meeting", "call"]
    person_now = (await client.get(f"/api/people/{person['id']}")).json()
    assert person_now["last_contact_at"].startswith("2026-03-05T18:30")

    assert (await client.delete(f"/api/interactions/{newer.json()['id']}")).status_code == 204
    person_after = (await client.get(f"/api/people/{person['id']}")).json()
    assert person_after["last_contact_at"].startswith("2026-01-10T15:00")


async def test_last_contact_ignores_notes_and_other(client: AsyncClient) -> None:
    person = await create_person(client)
    base = f"/api/people/{person['id']}/interactions"
    await client.post(
        base,
        json={
            "interaction_type": "call",
            "occurred_at": "2026-01-10T15:00:00Z",
        },
        headers=await acting(client),
    )
    # A later Note (or "other") shouldn't move Last Contact forward - it isn't real outreach.
    await client.post(
        base,
        json={
            "interaction_type": "note",
            "occurred_at": "2026-03-05T18:30:00Z",
        },
        headers=await acting(client),
    )
    await client.post(
        base,
        json={
            "interaction_type": "other",
            "occurred_at": "2026-03-06T18:30:00Z",
        },
        headers=await acting(client),
    )
    person_now = (await client.get(f"/api/people/{person['id']}")).json()
    assert person_now["last_contact_at"].startswith("2026-01-10T15:00")


async def test_last_contact_shows_in_the_people_list(client: AsyncClient) -> None:
    logged = await create_person(client, "Ann")
    await create_person(client, "Bo")
    await client.post(
        f"/api/people/{logged['id']}/interactions",
        json={"interaction_type": "email"},
        headers=await acting(client),
    )
    items = {p["first_name"]: p for p in (await client.get("/api/people")).json()["items"]}
    assert items["Ann"]["last_contact_at"] is not None
    assert items["Bo"]["last_contact_at"] is None


async def test_an_interaction_records_who_and_about_whom(client: AsyncClient) -> None:
    person = await create_person(client)
    fund = await create_org(client, "Summit", "search_fund")
    team = (await client.get("/api/team-members")).json()
    response = await client.post(
        f"/api/people/{person['id']}/interactions",
        json={
            "interaction_type": "note",
            "summary": "Strong intro",
            "organization_ids": [fund["id"]],
        },
        headers=await acting(client),
    )
    body = response.json()
    assert [org["name"] for org in body["organizations"]] == ["Summit"]
    assert body["logged_by_name"] == team[0]["name"]


async def test_an_interaction_about_an_organization_appears_in_both_activity_views(
    client: AsyncClient,
) -> None:
    person = await create_person(client)
    fund = await create_org(client, "Vanderbilt Partners", "search_fund")

    created = await client.post(
        f"/api/people/{person['id']}/interactions",
        json={
            "interaction_type": "call",
            "summary": "Call about the fund",
            "organization_ids": [fund["id"]],
        },
        headers=await acting(client),
    )
    assert created.status_code == 201
    interaction_id = created.json()["id"]
    assert created.json()["person_name"] == f"{person['first_name']} {person['last_name']}"

    # Same record, visible either way round.
    from_person = await client.get(f"/api/people/{person['id']}/interactions")
    from_fund = await client.get(f"/api/organizations/{fund['id']}/interactions")
    assert [item["id"] for item in from_person.json()] == [interaction_id]
    assert [item["id"] for item in from_fund.json()] == [interaction_id]
    assert from_fund.json()[0]["person_name"] == f"{person['first_name']} {person['last_name']}"

    # Editing from either "side" is the same underlying row.
    await client.patch(f"/api/interactions/{interaction_id}", json={"summary": "Updated"})
    assert (await client.get(f"/api/organizations/{fund['id']}/interactions")).json()[0][
        "summary"
    ] == "Updated"

    # Deleting removes it from both views, not just one.
    await client.delete(f"/api/interactions/{interaction_id}")
    assert (await client.get(f"/api/people/{person['id']}/interactions")).json() == []
    assert (await client.get(f"/api/organizations/{fund['id']}/interactions")).json() == []

    missing_id = "00000000-0000-0000-0000-000000000000"
    assert (await client.get(f"/api/organizations/{missing_id}/interactions")).status_code == 404


async def test_one_activity_can_link_several_organizations_without_duplicating(
    client: AsyncClient,
) -> None:
    person = await create_person(client)
    fund = await create_org(client, "Summit", "search_fund")
    company = await create_org(client, "Acme", "operating_company")
    created = await client.post(
        f"/api/people/{person['id']}/interactions",
        json={
            "interaction_type": "meeting",
            "organization_ids": [fund["id"], company["id"], fund["id"]],
        },
        headers=await acting(client),
    )
    assert created.status_code == 201
    # A repeated organization collapses to one link.
    assert sorted(org["name"] for org in created.json()["organizations"]) == ["Acme", "Summit"]
    interaction_id = created.json()["id"]

    for subject in (person, fund, company):
        path = "people" if subject is person else "organizations"
        feed = (await client.get(f"/api/{path}/{subject['id']}/interactions")).json()
        assert [item["id"] for item in feed] == [interaction_id]

    # Deleting the one record removes it from every feed.
    await client.delete(f"/api/interactions/{interaction_id}")
    assert (await client.get(f"/api/organizations/{company['id']}/interactions")).json() == []
    assert (await client.get(f"/api/organizations/{fund['id']}/interactions")).json() == []


async def test_an_interaction_can_be_edited(client: AsyncClient) -> None:
    person = await create_person(client)
    fund = await create_org(client, "Summit", "search_fund")
    created = await client.post(
        f"/api/people/{person['id']}/interactions",
        json={
            "interaction_type": "call",
            "summary": "Typo",
        },
        headers=await acting(client),
    )
    interaction_id = created.json()["id"]

    updated = await client.patch(
        f"/api/interactions/{interaction_id}",
        json={"summary": "Fixed summary", "organization_ids": [fund["id"]]},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["summary"] == "Fixed summary"
    assert [org["name"] for org in body["organizations"]] == ["Summit"]
    assert body["interaction_type"] == "call"

    # Omitted fields are left alone; an empty list clears every organization link.
    cleared = await client.patch(
        f"/api/interactions/{interaction_id}", json={"organization_ids": []}
    )
    assert cleared.json()["organizations"] == []
    assert cleared.json()["summary"] == "Fixed summary"

    missing_id = "00000000-0000-0000-0000-000000000000"
    assert (
        await client.patch(f"/api/interactions/{missing_id}", json={"summary": "x"})
    ).status_code == 404
    assert (
        await client.patch(
            f"/api/interactions/{interaction_id}", json={"organization_ids": [missing_id]}
        )
    ).status_code == 422
    # Who logged it is never part of an edit: the field isn't accepted, so it can't be reassigned.
    other = (await client.get("/api/team-members")).json()[1]["id"]
    unchanged = await client.patch(
        f"/api/interactions/{interaction_id}", json={"logged_by_id": other}
    )
    assert unchanged.status_code == 200
    assert unchanged.json()["logged_by_id"] != other


async def test_interaction_validation(client: AsyncClient) -> None:
    person = await create_person(client)
    base = f"/api/people/{person['id']}/interactions"
    missing_id = "00000000-0000-0000-0000-000000000000"
    by = await acting(client)
    assert (
        await client.post(
            base, json={"interaction_type": "call", "organization_ids": [missing_id]}, headers=by
        )
    ).status_code == 422
    # A manually logged activity is made as a known CRM user: no acting user, or an unknown one, is
    # refused rather than guessed.
    assert (await client.post(base, json={"interaction_type": "call"})).status_code == 422
    assert (
        await client.post(
            base,
            json={"interaction_type": "call"},
            headers={"X-Acting-Team-Member": missing_id},
        )
    ).status_code == 422
    assert (
        await client.post(base, json={"interaction_type": "carrier pigeon"}, headers=by)
    ).status_code == 422
    assert (
        await client.post(
            f"/api/people/{missing_id}/interactions",
            json={"interaction_type": "call"},
            headers=by,
        )
    ).status_code == 404
    assert (await client.delete(f"/api/interactions/{missing_id}")).status_code == 404


# ---------------------------------------------------------------- employment


async def test_employment_history(client: AsyncClient) -> None:
    person = await create_person(client)
    company = await create_org(client, "Bain & Company", "other")
    base = f"/api/people/{person['id']}/employment"

    earlier = await client.post(
        base,
        json={
            "employer_name": "Local Bank",
            "title": "Analyst",
            "starts_on": "2012-06-01",
            "ends_on": "2014-05-31",
        },
    )
    later = await client.post(
        base,
        json={"organization_id": company["id"], "title": "Consultant", "starts_on": "2014-07-01"},
    )
    assert earlier.status_code == later.status_code == 201
    assert later.json()["employer_name"] == "Bain & Company"

    listed = (await client.get(base)).json()
    assert [job["employer_name"] for job in listed] == ["Bain & Company", "Local Bank"]
    assert (await client.delete(f"/api/employment/{earlier.json()['id']}")).status_code == 204
    assert len((await client.get(base)).json()) == 1


async def test_employment_validation(client: AsyncClient) -> None:
    person = await create_person(client)
    base = f"/api/people/{person['id']}/employment"
    assert (await client.post(base, json={"title": "CEO"})).status_code == 422
    backwards = {"employer_name": "X", "starts_on": "2020-01-01", "ends_on": "2019-01-01"}
    assert (await client.post(base, json=backwards)).status_code == 422
    unknown = {"organization_id": "00000000-0000-0000-0000-000000000000"}
    assert (await client.post(base, json=unknown)).status_code == 422


async def test_employment_can_be_edited(client: AsyncClient) -> None:
    person = await create_person(client)
    created = await client.post(
        f"/api/people/{person['id']}/employment",
        json={"employer_name": "Local Bank", "title": "Analyst"},
    )
    employment_id = created.json()["id"]

    updated = await client.patch(
        f"/api/employment/{employment_id}",
        json={"title": "Senior Analyst", "starts_on": "2020-06-01"},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["title"] == "Senior Analyst"
    assert body["employer_name"] == "Local Bank"
    assert body["starts_on"] == "2020-06-01"

    backwards = await client.patch(
        f"/api/employment/{employment_id}", json={"ends_on": "2019-01-01"}
    )
    assert backwards.status_code == 422

    missing_id = "00000000-0000-0000-0000-000000000000"
    assert (
        await client.patch(f"/api/employment/{missing_id}", json={"title": "X"})
    ).status_code == 404


# ---------------------------------------------------------------- cleanup


async def test_deleting_a_person_removes_their_child_rows(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(
        client,
        mba_school="Wharton",
        undergrad_school="Duke",
        lead_source="Referral",
        endurance_leads=["Alex Vance"],
    )
    await client.post(
        f"/api/people/{person['id']}/interactions",
        json={"interaction_type": "call"},
        headers=await acting(client),
    )
    await client.post(
        f"/api/people/{person['id']}/employment", json={"employer_name": "Local Bank"}
    )
    assert (await client.delete(f"/api/people/{person['id']}")).status_code == 204

    for table in ("person_education", "person_leads", "interactions", "person_employment"):
        assert await count(session_factory, f"SELECT count(*) FROM {table}") == 0
    # Shared lookup rows and the team roster are not deleted with the person.
    assert await count(session_factory, "SELECT count(*) FROM schools") == 2
    assert await count(session_factory, "SELECT count(*) FROM team_members") >= 4


async def test_bulk_deleting_people_removes_their_child_rows(
    client: AsyncClient, session_factory: async_sessionmaker[AsyncSession]
) -> None:
    person = await create_person(client, mba_school="Wharton", endurance_leads=["Alex Vance"])
    await client.post(
        f"/api/people/{person['id']}/interactions",
        json={"interaction_type": "call"},
        headers=await acting(client),
    )
    response = await client.request(
        "DELETE", "/api/people/bulk", json={"person_ids": [person["id"]]}
    )
    assert response.json() == {"deleted_count": 1}
    for table in ("person_education", "person_leads", "interactions"):
        assert await count(session_factory, f"SELECT count(*) FROM {table}") == 0


# ---------------------------------------------------------------- editing detail fields


async def test_patch_can_set_every_detail_field(client: AsyncClient) -> None:
    person = await create_person(client)
    response = await client.patch(
        f"/api/people/{person['id']}",
        json={
            "undergrad_school": "Duke University",
            "graduation_year": 2018,
            "lead_source": "Conference",
            "endurance_leads": ["Jordan Reed"],
            "endurance_backed": True,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["undergrad_school"] == "Duke University"
    assert body["graduation_year"] == 2018
    assert body["lead_source"] == "Conference"
    assert body["endurance_leads"] == ["Jordan Reed"]
    assert body["endurance_backed"] is True


async def test_patch_with_an_unknown_lead_is_refused_and_changes_nothing(
    client: AsyncClient,
) -> None:
    person = await create_person(client, mba_school="Wharton")
    response = await client.patch(
        f"/api/people/{person['id']}", json={"endurance_leads": ["Nobody Here"]}
    )
    assert response.status_code == 422
    assert "Nobody Here" in response.text
    unchanged = (await client.get(f"/api/people/{person['id']}")).json()
    assert unchanged["mba_school"] == "Wharton"
    assert unchanged["endurance_leads"] is None
