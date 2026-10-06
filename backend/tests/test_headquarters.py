"""Structured headquarters: optional city/state-region/country fields alongside the existing
free-text `headquarters`, additive only — no migration parses old free-text values into the new
fields, and old records keep displaying their free-text headquarters until someone structures it.
"""

from httpx import AsyncClient


async def test_headquarters_display_falls_back_to_the_free_text_value(client: AsyncClient) -> None:
    created = await client.post(
        "/api/organizations",
        json={
            "name": "ABC Fire & Safety",
            "organization_type": "operating_company",
            "headquarters": "Austin, TX",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["headquarters_city"] is None
    assert body["headquarters_state_region"] is None
    assert body["headquarters_country"] is None
    assert body["headquarters_display"] == "Austin, TX"


async def test_structured_fields_take_precedence_over_the_free_text_value(
    client: AsyncClient,
) -> None:
    created = await client.post(
        "/api/organizations",
        json={
            "name": "ABC Fire & Safety",
            "organization_type": "operating_company",
            "headquarters": "some old unstructured text",
            "headquarters_city": "Austin",
            "headquarters_state_region": "TX",
            "headquarters_country": "USA",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["headquarters_display"] == "Austin, TX, USA"


async def test_structured_headquarters_can_be_added_later_via_patch(client: AsyncClient) -> None:
    created = await client.post(
        "/api/organizations",
        json={
            "name": "ABC Fire & Safety",
            "organization_type": "operating_company",
            "headquarters": "Austin, TX",
        },
    )
    organization_id = created.json()["id"]

    updated = await client.patch(
        f"/api/organizations/{organization_id}",
        json={
            "headquarters_city": "Austin",
            "headquarters_state_region": "TX",
            "headquarters_country": "USA",
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["headquarters_display"] == "Austin, TX, USA"
    # The legacy free-text value is left alone, not cleared or overwritten.
    assert updated.json()["headquarters"] == "Austin, TX"


async def test_a_search_funds_structured_headquarters_round_trips(client: AsyncClient) -> None:
    created = await client.post(
        "/api/search-funds",
        json={
            "name": "Vanderbilt Partners",
            "headquarters_city": "Nashville",
            "headquarters_state_region": "TN",
            "headquarters_country": "USA",
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["headquarters_city"] == "Nashville"
    assert body["headquarters_display"] == "Nashville, TN, USA"

    read = await client.get(f"/api/search-funds/{body['organization_id']}")
    assert read.json()["headquarters_display"] == "Nashville, TN, USA"
