from uuid import UUID

from httpx import AsyncClient

from app.core.config import ENDURANCE_WORKSPACE_ID
from tests.conftest import acting_in


async def test_the_api_names_the_workspace_it_is_acting_in(client: AsyncClient) -> None:
    body = (await client.get("/api/workspace")).json()

    assert body["id"] == str(ENDURANCE_WORKSPACE_ID)
    assert body["name"] == "Endurance"
    assert body["slug"] == "endurance"


async def test_another_workspace_sees_its_own_name_not_endurances(
    client: AsyncClient, other_workspace: UUID
) -> None:
    acting_in(other_workspace)

    body = (await client.get("/api/workspace")).json()

    assert body["id"] == str(other_workspace)
    assert body["name"] == "ABC Capital"
