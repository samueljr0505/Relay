"""The few WorkOS API calls the CRM makes, over WorkOS's REST API.

WorkOS owns accounts and organizations. The API asks it for a user's email and name at their
first sign-in; platform tooling asks it to create organizations and invite people. Each call is
authenticated with the environment's secret API key, which never leaves the server.
"""

from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import httpx

from app.core.config import settings

TIMEOUT_SECONDS = 10


class WorkOSError(Exception):
    """WorkOS refused a request or could not be reached."""


class WorkOSNotConfigured(WorkOSError):
    """WORKOS_API_KEY is not set, so the API cannot call WorkOS."""


@dataclass(frozen=True, slots=True)
class WorkOSUser:
    id: str
    email: str
    first_name: str | None
    last_name: str | None

    @property
    def name(self) -> str | None:
        name = " ".join(part for part in (self.first_name, self.last_name) if part).strip()
        return name or None


@dataclass(frozen=True, slots=True)
class WorkOSOrganization:
    id: str
    name: str


@dataclass(frozen=True, slots=True)
class WorkOSInvitation:
    id: str
    email: str
    state: str
    expires_at: str
    accept_invitation_url: str | None


class WorkOSClient:
    def __init__(self, api_key: str | None, base_url: str) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")

    async def get_user(self, user_id: str) -> WorkOSUser:
        body = await self._request("GET", f"/user_management/users/{user_id}")
        return WorkOSUser(
            id=body["id"],
            email=body["email"],
            first_name=body.get("first_name"),
            last_name=body.get("last_name"),
        )

    async def create_organization(self, name: str, *, external_id: str) -> WorkOSOrganization:
        """`external_id` is the workspace ID, so the organization can be traced back to it."""
        body = await self._request(
            "POST", "/organizations", json={"name": name, "external_id": external_id}
        )
        return WorkOSOrganization(id=body["id"], name=body["name"])

    async def get_organization(self, organization_id: str) -> WorkOSOrganization:
        body = await self._request("GET", f"/organizations/{organization_id}")
        return WorkOSOrganization(id=body["id"], name=body["name"])

    async def send_invitation(
        self, email: str, *, organization_id: str, role_slug: str | None = None
    ) -> WorkOSInvitation:
        """WorkOS emails the invitation. Accepting it creates the account (if needed) and the
        organization membership."""
        payload: dict[str, Any] = {"email": email, "organization_id": organization_id}
        if role_slug is not None:
            payload["role_slug"] = role_slug
        body = await self._request("POST", "/user_management/invitations", json=payload)
        return WorkOSInvitation(
            id=body["id"],
            email=body["email"],
            state=body["state"],
            expires_at=body["expires_at"],
            accept_invitation_url=body.get("accept_invitation_url"),
        )

    async def _request(
        self, method: str, path: str, *, json: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        if not self._api_key:
            raise WorkOSNotConfigured("Set WORKOS_API_KEY to call WorkOS.")
        try:
            async with httpx.AsyncClient(base_url=self._base_url, timeout=TIMEOUT_SECONDS) as http:
                response = await http.request(
                    method,
                    path,
                    json=json,
                    headers={"Authorization": f"Bearer {self._api_key}"},
                )
        except httpx.HTTPError as error:
            raise WorkOSError(f"WorkOS {method} {path} failed: {error}") from error
        if response.is_error:
            # WorkOS error bodies name the problem ("code", "message") and contain no secrets.
            raise WorkOSError(
                f"WorkOS {method} {path} returned {response.status_code}: {response.text[:500]}"
            )
        return response.json()


@lru_cache(maxsize=1)
def _default_client() -> WorkOSClient:
    api_key = settings.workos_api_key.get_secret_value() if settings.workos_api_key else None
    return WorkOSClient(api_key, settings.workos_api_url)


def get_workos_client() -> WorkOSClient:
    """A dependency, so tests can stand in for WorkOS."""
    return _default_client()


__all__ = [
    "WorkOSClient",
    "WorkOSError",
    "WorkOSInvitation",
    "WorkOSNotConfigured",
    "WorkOSOrganization",
    "WorkOSUser",
    "get_workos_client",
]
