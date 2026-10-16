from uuid import UUID

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# The first workspace, created by migration 3b24070173dd with every pre-existing record in it.
ENDURANCE_WORKSPACE_ID = UUID("0cae89dd-0a95-480e-9888-bff6db27a171")


class Settings(BaseSettings):
    # The API connects as a login granted the `crm_app` role, which row-level security confines to
    # one workspace. Never the schema owner or a superuser: those bypass row-level security, so the
    # API refuses to start as one. See docs/multi-tenancy.md.
    database_url: str = (
        "postgresql+asyncpg://crm_app_local:crm-app-local-password@localhost:5432/crm"
    )
    # Alembic runs as the schema owner, which creates tables, policies and the `crm_app` role.
    migration_database_url: str = "postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm"

    # Sign-in is through WorkOS (see docs/multi-tenancy.md, "Sign-in"). Each environment (staging,
    # production) has its own client ID and API key, from the WorkOS dashboard. The client ID is
    # public; the API key is a secret and is only used server-side.
    workos_client_id: str | None = None
    workos_api_key: SecretStr | None = None
    workos_api_url: str = "https://api.workos.com"
    # Who issues access tokens. WorkOS's own domain unless the environment uses a custom auth domain.
    workos_issuer: str = "https://api.workos.com"

    # Browser origins allowed to call the API, comma-separated. The default is the local dev
    # frontend; a deployment sets CORS_ALLOWED_ORIGINS to its own site(s).
    cors_allowed_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001"
    )

    @property
    def cors_origins(self) -> list[str]:
        origins = [origin.strip().rstrip("/") for origin in self.cors_allowed_origins.split(",")]
        origins = [origin for origin in origins if origin]
        # The API allows credentials, which a wildcard origin must never be combined with.
        if "*" in origins:
            raise ValueError("CORS_ALLOWED_ORIGINS must list explicit origins, not '*'.")
        return origins

    @property
    def workos_jwks_url(self) -> str:
        """WorkOS's public keys for this client's access tokens."""
        if not self.workos_client_id:
            raise ValueError(
                "WORKOS_CLIENT_ID must be set: the API can't check sign-ins without it."
            )
        return f"{self.workos_api_url.rstrip('/')}/sso/jwks/{self.workos_client_id}"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

__all__ = ["ENDURANCE_WORKSPACE_ID", "Settings", "settings"]
