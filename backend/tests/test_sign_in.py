"""Sign-in: every request must carry a WorkOS access token the API can verify, and the token alone
decides who the request is from and which workspace it acts in. See docs/multi-tenancy.md,
"Sign-in".
"""

import asyncio
from collections.abc import Callable
from typing import Any
from uuid import UUID

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth.principal import (
    SignInNotConfiguredError,
    get_token_verifier,
    verify_sign_in_configured,
)
from app.auth.tokens import InvalidAccessToken, SigningKeysUnavailable
from app.core.config import ENDURANCE_WORKSPACE_ID, settings
from app.main import app
from tests.conftest import ALEX, ENDURANCE_ORGANIZATION_ID, acting_in, signed_in_as
from tests.signing import (
    CLIENT_ID,
    FORGED_KEY,
    ISSUER,
    KEY_ID,
    SIGNING_KEY,
    FakeWorkOS,
    JwksEndpoint,
    SignInUser,
    jwks,
    sign_token,
    user_named,
)


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def memberships(owner_engine: AsyncEngine, workspace_id: UUID) -> list[dict]:
    async with owner_engine.connect() as connection:
        rows = await connection.execute(
            text(
                "SELECT m.workos_user_id, m.email, m.name, t.name AS team_member "
                "FROM workspace_memberships m JOIN team_members t ON t.id = m.team_member_id "
                "WHERE m.workspace_id = :workspace ORDER BY m.email"
            ),
            {"workspace": workspace_id},
        )
        return [dict(row._mapping) for row in rows]


# ---------------------------------------------------------------- refused tokens


def alex_token(**changes: Any) -> str:
    return sign_token(ALEX.id, ENDURANCE_ORGANIZATION_ID, **changes)


# Each forged token, built when the test runs (a token built at import could expire mid-run and
# pass for the wrong reason), with the reason the verifier gives for refusing it.
FORGED_TOKENS: dict[str, tuple[Callable[[], str], str]] = {
    "expired": (lambda: alex_token(expires_in=-120), "expired"),
    "wrong issuer": (lambda: alex_token(iss="https://evil.test"), "issuer"),
    "forged signature": (lambda: alex_token(key=FORGED_KEY), "Signature verification failed"),
    "another application": (lambda: alex_token(client_id="client_OTHER"), "different application"),
    "unknown key": (lambda: alex_token(key_id="unpublished"), "unknown key"),
    "impersonation": (lambda: alex_token(act={"sub": "admin@workos"}), "Impersonation"),
    "no session": (lambda: alex_token(sid=None), "sid"),
}


@pytest.mark.parametrize(
    "authorization",
    ["", "Bearer", "Basic dXNlcjpwYXNz", "Bearer not-a-jwt", *FORGED_TOKENS],
    ids=["missing", "empty bearer", "basic auth", "malformed", *FORGED_TOKENS],
)
async def test_requests_without_a_valid_token_are_refused(
    client: AsyncClient, authorization: str
) -> None:
    if authorization in FORGED_TOKENS:
        authorization = "Bearer " + FORGED_TOKENS[authorization][0]()
    response = await client.get("/api/people", headers={"Authorization": authorization})

    assert response.status_code == 401, response.text
    assert response.headers["WWW-Authenticate"] == "Bearer"
    assert response.json()["detail"] == "Sign in to use the CRM."


@pytest.mark.parametrize("case", FORGED_TOKENS)
async def test_each_forged_token_is_refused_for_its_own_reason(case: str) -> None:
    """The API answers every refusal the same way, so this checks the verifier's reason."""
    build, reason = FORGED_TOKENS[case]
    with pytest.raises(InvalidAccessToken, match=reason):
        await JwksEndpoint().verifier().verify(build())


async def test_unsigned_and_symmetric_tokens_are_refused(client: AsyncClient) -> None:
    """A token can't choose a weaker algorithm for itself."""
    claims = jwt.decode(
        sign_token(ALEX.id, ENDURANCE_ORGANIZATION_ID), options={"verify_signature": False}
    )
    unsigned = jwt.encode(claims, None, algorithm="none", headers={"kid": KEY_ID})
    symmetric = jwt.encode(
        claims,
        "a-shared-secret-anyone-could-guess-1234",
        algorithm="HS256",
        headers={"kid": KEY_ID},
    )

    for token in (unsigned, symmetric):
        assert (await client.get("/api/people", headers=bearer(token))).status_code == 401


async def test_every_api_route_requires_sign_in(client: AsyncClient) -> None:
    """Sign-in is checked before anything else, including the request's parameters and body."""
    for path, operations in app.openapi()["paths"].items():
        if not path.startswith("/api"):
            continue
        for method in operations:
            response = await client.request(
                method.upper(), path, headers={"Authorization": ""}, json={}
            )
            assert response.status_code == 401, f"{method.upper()} {path}: {response.text}"


async def test_the_health_check_needs_no_sign_in(client: AsyncClient) -> None:
    assert (await client.get("/health", headers={"Authorization": ""})).status_code == 200


async def test_a_token_without_an_organization_is_refused(client: AsyncClient) -> None:
    response = await client.get("/api/people", headers=bearer(sign_token(ALEX.id, None)))

    assert response.status_code == 403
    assert "invitation" in response.json()["detail"]


async def test_an_organization_with_no_workspace_is_refused(client: AsyncClient) -> None:
    response = await client.get("/api/people", headers=bearer(sign_token(ALEX.id, "org_UNKNOWN")))

    assert response.status_code == 403
    assert response.json()["detail"] == "Your organization doesn't have a CRM workspace."


@pytest.mark.parametrize("issuer", [ISSUER, ISSUER + "/", f"{ISSUER}/user_management/{CLIENT_ID}"])
async def test_each_form_of_the_workos_issuer_is_accepted(client: AsyncClient, issuer: str) -> None:
    """WorkOS documents its issuer in all three forms."""
    token = alex_token(iss=issuer)
    assert (await client.get("/api/people", headers=bearer(token))).status_code == 200


# ---------------------------------------------------------------- the token decides the workspace


async def test_the_workspace_comes_from_the_token_alone(
    client: AsyncClient, other_workspace: UUID
) -> None:
    """Nothing the client sends can move a request into another workspace: only the organization
    WorkOS signed into the token."""
    acting_in(other_workspace)
    abc = (await client.get("/api/workspace")).json()
    assert abc["id"] == str(other_workspace)

    forged = await client.get(
        "/api/workspace",
        headers={"X-Workspace-Id": str(ENDURANCE_WORKSPACE_ID)},
        params={"workspace_id": str(ENDURANCE_WORKSPACE_ID)},
    )
    assert forged.json()["id"] == str(other_workspace)


async def test_one_person_has_a_separate_membership_in_each_workspace(
    client: AsyncClient, other_workspace: UUID, owner_engine: AsyncEngine
) -> None:
    """An advisor to two firms signs in to each separately, and each firm sees only its own record
    of them."""
    advisor = user_named("Riley Advisor")
    signed_in_as(advisor, ENDURANCE_WORKSPACE_ID)
    endurance_me = (await client.get("/api/me")).json()
    signed_in_as(advisor, other_workspace)
    abc_me = (await client.get("/api/me")).json()

    assert endurance_me["team_member_id"] != abc_me["team_member_id"]
    assert [m["email"] for m in (await client.get("/api/workspace/members")).json()] == [
        advisor.email
    ]
    assert [m["workos_user_id"] for m in await memberships(owner_engine, other_workspace)] == [
        advisor.id
    ]


# ---------------------------------------------------------------- first sign-in


async def test_first_sign_in_records_the_person_and_reuses_it_after(
    client: AsyncClient, owner_engine: AsyncEngine
) -> None:
    me = await client.get("/api/me")

    assert me.status_code == 200
    assert me.json() == {
        "name": "Alex Vance",
        "email": ALEX.email,
        "team_member_id": me.json()["team_member_id"],
        "team_member_name": "Alex Vance",
        "is_admin": True,
    }
    await client.get("/api/me")
    assert len(await memberships(owner_engine, ENDURANCE_WORKSPACE_ID)) == 1


async def test_concurrent_first_requests_create_one_membership(
    client: AsyncClient, owner_engine: AsyncEngine
) -> None:
    """A browser's first page load fires several requests at once."""
    signed_in_as(user_named("Casey Newcomer"))

    responses = await asyncio.gather(*(client.get("/api/me") for _ in range(6)))

    assert [response.status_code for response in responses] == [200] * 6
    assert len({response.json()["team_member_id"] for response in responses}) == 1
    assert [m["name"] for m in await memberships(owner_engine, ENDURANCE_WORKSPACE_ID)] == [
        "Casey Newcomer"
    ]


async def test_first_sign_in_claims_the_roster_entry_with_their_email(
    client: AsyncClient, owner_engine: AsyncEngine
) -> None:
    async with owner_engine.begin() as connection:
        await connection.execute(
            text(
                "UPDATE team_members SET email = 'J.Reed@Endurance.test' WHERE name = 'Jordan Reed'"
            )
        )
    signed_in_as(user_named("Jordan R.", email="j.reed@endurance.test"))

    assert (await client.get("/api/me")).json()["team_member_name"] == "Jordan Reed"


async def test_a_name_alone_never_claims_someone_elses_roster_entry(
    client: AsyncClient,
) -> None:
    """People choose their own name when they create a WorkOS account. Typing a teammate's name
    must not inherit the teammate's history or let them record things as the teammate."""
    team = {m["name"]: m["id"] for m in (await client.get("/api/team-members")).json()}
    signed_in_as(user_named("Claire Sterling", email="impostor@example.test"))

    me = (await client.get("/api/me")).json()
    assert me["team_member_id"] != team["Claire Sterling"]
    assert me["team_member_name"] == "Claire Sterling (impostor@example.test)"

    # The real Claire, signing in with the email on her roster entry, still gets it.
    signed_in_as(user_named("Claire Sterling"))
    assert (await client.get("/api/me")).json()["team_member_id"] == team["Claire Sterling"]


async def test_a_very_long_name_still_gets_a_roster_entry(client: AsyncClient) -> None:
    long_name = "Maximilian " + "Bartholomew-" * 20 + "Smith"
    first, last = long_name.split(" ", 1)
    for email in ("long.one@example.test", "long.two@example.test"):
        signed_in_as(SignInUser(f"user_{email.split('@')[0].upper()}", email, first, last))
        me = await client.get("/api/me")
        assert me.status_code == 200, me.text
        assert len(me.json()["team_member_name"]) <= 150
    # The second namesake is told apart by their email, kept whole.
    assert me.json()["team_member_name"].endswith("(long.two@example.test)")


async def test_a_new_person_gets_a_new_roster_entry_told_apart_from_a_namesake(
    client: AsyncClient,
) -> None:
    # Alex Vance (the default user) has already claimed the "Alex Vance" entry.
    await client.get("/api/me")
    signed_in_as(user_named("Alex Vance", email="other.alex@endurance.test"))

    me = (await client.get("/api/me")).json()
    assert me["team_member_name"] == "Alex Vance (other.alex@endurance.test)"
    names = [member["name"] for member in (await client.get("/api/team-members")).json()]
    assert names.count("Alex Vance") == 1


async def test_first_sign_in_waits_for_workos_rather_than_guessing(
    client: AsyncClient, workos: FakeWorkOS, owner_engine: AsyncEngine
) -> None:
    signed_in_as(user_named("Dana Down"))
    workos.unavailable = True

    response = await client.get("/api/me")

    assert response.status_code == 503
    assert await memberships(owner_engine, ENDURANCE_WORKSPACE_ID) == []


async def test_what_someone_records_is_attributed_to_them(client: AsyncClient) -> None:
    signed_in_as(user_named("Sarah Jenkins"))
    person = (
        await client.post("/api/people", json={"first_name": "Pat", "last_name": "Lee"})
    ).json()

    logged = await client.post(
        f"/api/people/{person['id']}/interactions", json={"interaction_type": "call"}
    )
    fund = (
        await client.post(
            "/api/organizations", json={"name": "Summit Search", "organization_type": "search_fund"}
        )
    ).json()
    moved = await client.post(
        f"/api/people/{person['id']}/lifecycle/transitions",
        # An actor named in the body is ignored.
        json={
            "stage": "searcher",
            "organization_id": fund["id"],
            "actor_id": "00000000-0000-0000-0000-000000000000",
        },
    )

    assert logged.json()["logged_by_name"] == "Sarah Jenkins"
    current = next(period for period in moved.json()["lifecycle"] if period["is_current"])
    assert current["created_by_name"] == "Sarah Jenkins"


# ---------------------------------------------------------------- members and invitations


async def test_members_lists_who_has_signed_in_to_this_workspace(
    client: AsyncClient, other_workspace: UUID
) -> None:
    await client.get("/api/me")
    signed_in_as(user_named("Sarah Jenkins"))
    members = (await client.get("/api/workspace/members")).json()
    assert [(m["name"], m["team_member_name"]) for m in members] == [
        ("Alex Vance", "Alex Vance"),
        ("Sarah Jenkins", "Sarah Jenkins"),
    ]

    acting_in(other_workspace)
    assert [m["name"] for m in (await client.get("/api/workspace/members")).json()] == [
        "Morgan Avery"
    ]


async def test_an_admin_invites_people_to_their_own_organization(
    client: AsyncClient, workos: FakeWorkOS, other_workspace: UUID
) -> None:
    response = await client.post(
        "/api/workspace/invitations",
        # An organization in the body is ignored: invitations are always to the admin's own.
        json={"email": " new.hire@endurance.test ", "organization_id": "org_ELSEWHERE"},
    )

    assert response.status_code == 201, response.text
    assert response.json()["state"] == "pending"
    assert workos.invitations == [
        {
            "email": "new.hire@endurance.test",
            "organization_id": ENDURANCE_ORGANIZATION_ID,
            "role_slug": "member",
        }
    ]


async def test_only_admins_can_invite(client: AsyncClient, workos: FakeWorkOS) -> None:
    signed_in_as(user_named("Sarah Jenkins", role="member"))

    response = await client.post("/api/workspace/invitations", json={"email": "x@example.test"})

    assert response.status_code == 403
    assert workos.invitations == []
    assert (await client.get("/api/me")).json()["is_admin"] is False


async def test_an_invitation_needs_an_email_and_a_known_role(client: AsyncClient) -> None:
    for body in ({"email": "not-an-email"}, {"email": "x@example.test", "role": "owner"}):
        assert (await client.post("/api/workspace/invitations", json=body)).status_code == 422


async def test_a_failed_invitation_is_reported(client: AsyncClient, workos: FakeWorkOS) -> None:
    await client.get("/api/me")  # Sign in before WorkOS goes down.
    workos.unavailable = True

    response = await client.post("/api/workspace/invitations", json={"email": "x@example.test"})

    assert response.status_code == 502


# ---------------------------------------------------------------- signing keys


async def test_signing_keys_are_fetched_once_and_refetched_for_a_new_key() -> None:
    endpoint = JwksEndpoint()
    verifier = endpoint.verifier()

    for _ in range(3):
        await verifier.verify(sign_token(ALEX.id, ENDURANCE_ORGANIZATION_ID))
    assert endpoint.fetches == 1

    # WorkOS rotates its key: the new key ID triggers a refetch... once the rate limit allows.
    rotated = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    endpoint.document = jwks((KEY_ID, SIGNING_KEY), ("rotated", rotated))
    token = sign_token(ALEX.id, ENDURANCE_ORGANIZATION_ID, key=rotated, key_id="rotated")
    with pytest.raises(InvalidAccessToken):
        await verifier.verify(token)  # Within a minute of the last fetch: not refetched.
    assert endpoint.fetches == 1

    verifier._keys._attempted_at -= 120  # A minute later.
    claims = await verifier.verify(token)
    assert claims.user_id == ALEX.id and endpoint.fetches == 2


async def test_unreachable_signing_keys_are_a_temporary_failure(client: AsyncClient) -> None:
    def unreachable(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down", request=request)

    endpoint = JwksEndpoint()
    endpoint.handle = unreachable  # type: ignore[method-assign]
    verifier = endpoint.verifier()
    with pytest.raises(SigningKeysUnavailable):
        await verifier.verify(sign_token(ALEX.id, ENDURANCE_ORGANIZATION_ID))

    app.dependency_overrides[get_token_verifier] = lambda: verifier
    assert (await client.get("/api/people")).status_code == 503


async def test_failing_to_load_signing_keys_is_retried_with_a_pause() -> None:
    """While WorkOS is unreachable, requests don't each retry it."""
    endpoint = JwksEndpoint()
    publish = endpoint.handle
    down = True
    attempts = 0

    def flaky(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if down:
            raise httpx.ConnectError("down", request=request)
        return publish(request)

    endpoint.handle = flaky  # type: ignore[method-assign]
    verifier = endpoint.verifier()
    token = sign_token(ALEX.id, ENDURANCE_ORGANIZATION_ID)
    for _ in range(5):
        with pytest.raises(SigningKeysUnavailable):
            await verifier.verify(token)
    assert attempts == 1

    down = False
    verifier._keys._attempted_at -= 10  # The retry pause has passed.
    assert (await verifier.verify(token)).user_id == ALEX.id
    assert attempts == 2


def test_the_api_refuses_to_start_without_workos_credentials(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "workos_client_id", None)
    monkeypatch.setattr(settings, "workos_api_key", None)

    with pytest.raises(SignInNotConfiguredError, match="WORKOS_CLIENT_ID and WORKOS_API_KEY"):
        verify_sign_in_configured()
