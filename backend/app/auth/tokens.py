"""Verifies the access tokens WorkOS issues when someone signs in.

The frontend holds the session and sends its access token with every API request. The token is a
JWT signed by WorkOS. Its signature is checked against WorkOS's published keys (the JWKS), so the
API trusts nothing in it that WorkOS didn't sign: not the user, not the organization.
"""

import asyncio
import time
from dataclasses import dataclass
from typing import Any

import httpx
import jwt

# WorkOS signs access tokens with RS256. Only that is accepted, so a token can't pick a weaker
# algorithm (or "none") for itself.
ALGORITHMS = ["RS256"]
# Tolerates small clock differences between WorkOS and this server.
LEEWAY_SECONDS = 30
# A token signed with a key the cache doesn't know triggers one refetch, at most this often, so a
# stream of forged key IDs can't turn into a stream of requests to WorkOS.
MIN_REFETCH_SECONDS = 60
# Before any keys have loaded (WorkOS unreachable at startup), retry this often instead.
COLD_RETRY_SECONDS = 5
JWKS_TIMEOUT_SECONDS = 5


class InvalidAccessToken(Exception):
    """The token is missing, malformed, expired, or not signed by WorkOS for this application."""


class SigningKeysUnavailable(Exception):
    """WorkOS's signing keys could not be fetched, so no token can be checked right now."""


@dataclass(frozen=True, slots=True)
class AccessTokenClaims:
    user_id: str
    session_id: str
    # The WorkOS organization the session is signed in to. None when the user belongs to none.
    organization_id: str | None
    # The user's role in that organization, such as "admin" or "member".
    role: str | None


class JwksCache:
    """WorkOS's public signing keys, fetched once and refetched when an unknown key ID appears
    (which is how a key rotation shows up)."""

    def __init__(self, jwks_url: str, http: httpx.AsyncClient | None = None) -> None:
        self._url = jwks_url
        self._http = http
        self._keys: dict[str, jwt.PyJWK] = {}
        # When a fetch was last tried, successful or not, so failures are rate-limited too.
        self._attempted_at = -float("inf")
        self._lock = asyncio.Lock()

    async def key(self, key_id: str) -> jwt.PyJWK:
        if key_id not in self._keys:
            async with self._lock:
                wait = MIN_REFETCH_SECONDS if self._keys else COLD_RETRY_SECONDS
                if key_id not in self._keys and time.monotonic() - self._attempted_at >= wait:
                    self._attempted_at = time.monotonic()
                    self._keys = await self._fetch()
        if not self._keys:
            raise SigningKeysUnavailable("WorkOS signing keys haven't loaded yet.")
        try:
            return self._keys[key_id]
        except KeyError:
            raise InvalidAccessToken("Token is signed with an unknown key.") from None

    async def _fetch(self) -> dict[str, jwt.PyJWK]:
        try:
            if self._http is not None:
                response = await self._http.get(self._url, timeout=JWKS_TIMEOUT_SECONDS)
            else:
                async with httpx.AsyncClient() as http:
                    response = await http.get(self._url, timeout=JWKS_TIMEOUT_SECONDS)
            response.raise_for_status()
            keys = jwt.PyJWKSet.from_dict(response.json()).keys
        except (httpx.HTTPError, ValueError, jwt.PyJWTError) as error:
            raise SigningKeysUnavailable(f"Could not load WorkOS signing keys: {error}") from error
        return {key.key_id: key for key in keys if key.key_id}


class AccessTokenVerifier:
    def __init__(self, keys: JwksCache, *, issuer: str, client_id: str) -> None:
        self._keys = keys
        # WorkOS documents its issuer three ways: the bare domain, with a trailing slash, and with
        # the client's path. All name this application's WorkOS environment.
        base = issuer.rstrip("/")
        self._issuers = [base, base + "/", f"{base}/user_management/{client_id}"]
        self._client_id = client_id

    async def verify(self, token: str) -> AccessTokenClaims:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as error:
            raise InvalidAccessToken("Token is malformed.") from error
        key_id = header.get("kid")
        if not isinstance(key_id, str):
            raise InvalidAccessToken("Token does not name its signing key.")
        key = await self._keys.key(key_id)
        try:
            claims: dict[str, Any] = jwt.decode(
                token,
                key=key.key,
                algorithms=ALGORITHMS,
                issuer=self._issuers,
                leeway=LEEWAY_SECONDS,
                options={"require": ["exp", "iat", "iss", "sub", "sid"]},
            )
        except jwt.PyJWTError as error:
            raise InvalidAccessToken(f"Token rejected: {error}") from error

        # WorkOS access tokens carry no `aud`. Where they name the client they were issued to, it
        # must be this application, not another one in the same WorkOS account.
        if "client_id" in claims and claims["client_id"] != self._client_id:
            raise InvalidAccessToken("Token was issued to a different application.")
        # WorkOS staff or dashboard users impersonating someone. Refused rather than recorded as
        # that person: platform access to customer data goes through the owner login, logged (see
        # docs/multi-tenancy.md, Decisions).
        if "act" in claims:
            raise InvalidAccessToken("Impersonation sessions aren't accepted.")

        return AccessTokenClaims(
            user_id=_required_string(claims, "sub"),
            session_id=_required_string(claims, "sid"),
            organization_id=_optional_string(claims, "org_id"),
            role=_optional_string(claims, "role"),
        )


def _required_string(claims: dict[str, Any], name: str) -> str:
    value = claims.get(name)
    if not isinstance(value, str) or not value:
        raise InvalidAccessToken(f"Token claim {name!r} is missing.")
    return value


def _optional_string(claims: dict[str, Any], name: str) -> str | None:
    value = claims.get(name)
    if value is None:
        return None
    if not isinstance(value, str) or not value:
        raise InvalidAccessToken(f"Token claim {name!r} is malformed.")
    return value


__all__ = [
    "AccessTokenClaims",
    "AccessTokenVerifier",
    "InvalidAccessToken",
    "JwksCache",
    "SigningKeysUnavailable",
]
