import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.main import app


def test_local_frontend_origins_are_allowed_by_default() -> None:
    assert Settings().cors_origins == [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ]


def test_origins_come_from_a_comma_separated_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "CORS_ALLOWED_ORIGINS", " https://crm.example.com/ ,https://app.example.com,, "
    )

    assert Settings().cors_origins == ["https://crm.example.com", "https://app.example.com"]


def test_a_wildcard_origin_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "https://crm.example.com,*")

    with pytest.raises(ValueError, match="explicit origins"):
        _ = Settings().cors_origins


async def test_the_running_app_answers_preflight_for_an_allowed_origin_only() -> None:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        headers = {"Access-Control-Request-Method": "GET"}
        allowed = await client.options(
            "/api/people", headers={**headers, "Origin": "http://localhost:3001"}
        )
        blocked = await client.options(
            "/api/people", headers={**headers, "Origin": "https://evil.example.com"}
        )

    assert allowed.headers["access-control-allow-origin"] == "http://localhost:3001"
    assert "access-control-allow-origin" not in blocked.headers
