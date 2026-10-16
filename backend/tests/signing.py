"""Stand-ins for WorkOS in tests: a signing key the API trusts, real signed access tokens, and a
fake WorkOS API.

Tests don't bypass sign-in. Every request carries an RS256 token signed with a key published
through a test JWKS endpoint, and the API verifies it exactly as it verifies WorkOS's tokens.
"""

import time
from dataclasses import dataclass, field
from typing import Any

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

from app.auth.tokens import AccessTokenVerifier, JwksCache
from app.auth.workos import (
    WorkOSClient,
    WorkOSError,
    WorkOSInvitation,
    WorkOSOrganization,
    WorkOSUser,
)

ISSUER = "https://auth.test"
CLIENT_ID = "client_TEST"
JWKS_URL = "https://auth.test/sso/jwks/client_TEST"
KEY_ID = "test-key-1"

SIGNING_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
# A key WorkOS never published: tokens signed with it must be refused.
FORGED_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def jwks(*keys: tuple[str, rsa.RSAPrivateKey]) -> dict[str, Any]:
    published = []
    for key_id, private_key in keys:
        jwk = jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
        published.append({**jwk, "kid": key_id, "use": "sig", "alg": "RS256"})
    return {"keys": published}


class JwksEndpoint:
    """The test JWKS endpoint. Counts fetches so caching can be checked."""

    def __init__(self) -> None:
        self.document = jwks((KEY_ID, SIGNING_KEY))
        self.fetches = 0

    def handle(self, request: httpx.Request) -> httpx.Response:
        assert str(request.url) == JWKS_URL
        self.fetches += 1
        return httpx.Response(200, json=self.document)

    def verifier(self) -> AccessTokenVerifier:
        http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))
        return AccessTokenVerifier(JwksCache(JWKS_URL, http), issuer=ISSUER, client_id=CLIENT_ID)


def sign_token(
    user_id: str,
    organization_id: str | None,
    *,
    role: str | None = "admin",
    key: rsa.RSAPrivateKey = SIGNING_KEY,
    key_id: str = KEY_ID,
    expires_in: int = 300,
    **claims: Any,
) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {
        "iss": ISSUER,
        "sub": user_id,
        "sid": f"session_{user_id}",
        "client_id": CLIENT_ID,
        "iat": now,
        "exp": now + expires_in,
        **claims,
    }
    if organization_id is not None:
        payload["org_id"] = organization_id
    if role is not None:
        payload["role"] = role
    return jwt.encode(payload, key, algorithm="RS256", headers={"kid": key_id})


@dataclass(frozen=True)
class SignInUser:
    id: str
    email: str
    first_name: str | None
    last_name: str | None
    role: str = "admin"


def user_named(name: str, *, role: str = "admin", email: str | None = None) -> SignInUser:
    first, _, last = name.partition(" ")
    email = email or f"{name.lower().replace(' ', '.')}@example.test"
    return SignInUser(
        # WorkOS IDs are opaque; deriving one from the email keeps each test user distinct.
        id="user_" + "".join(ch for ch in email.upper() if ch.isalnum()),
        email=email,
        first_name=first or None,
        last_name=last or None,
        role=role,
    )


@dataclass
class FakeWorkOS(WorkOSClient):
    """Answers the WorkOS calls the API makes, from users the tests sign in as."""

    users: dict[str, SignInUser] = field(default_factory=dict)
    organizations: dict[str, str] = field(default_factory=dict)
    invitations: list[dict[str, Any]] = field(default_factory=list)
    unavailable: bool = False

    def __post_init__(self) -> None:
        super().__init__(api_key="sk_test", base_url="https://api.workos.test")

    async def get_user(self, user_id: str) -> WorkOSUser:
        if self.unavailable:
            raise WorkOSError("WorkOS is down")
        user = self.users.get(user_id)
        if user is None:
            raise WorkOSError(f"No user {user_id}")
        return WorkOSUser(user.id, user.email, user.first_name, user.last_name)

    async def create_organization(self, name: str, *, external_id: str) -> WorkOSOrganization:
        organization_id = f"org_{len(self.organizations) + 1:04d}TEST"
        self.organizations[organization_id] = name
        return WorkOSOrganization(organization_id, name)

    async def get_organization(self, organization_id: str) -> WorkOSOrganization:
        if organization_id not in self.organizations:
            raise WorkOSError(f"No organization {organization_id}")
        return WorkOSOrganization(organization_id, self.organizations[organization_id])

    async def send_invitation(
        self, email: str, *, organization_id: str, role_slug: str | None = None
    ) -> WorkOSInvitation:
        if self.unavailable:
            raise WorkOSError("WorkOS is down")
        self.invitations.append(
            {"email": email, "organization_id": organization_id, "role_slug": role_slug}
        )
        return WorkOSInvitation(
            id=f"invitation_{len(self.invitations)}",
            email=email,
            state="pending",
            expires_at="2026-10-22T00:00:00.000Z",
            accept_invitation_url=None,
        )
