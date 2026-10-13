from uuid import UUID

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
    # There is no sign-in yet, so a deployment serves the one workspace named here. Authentication
    # replaces this with the signed-in user's membership (see app.db.session.current_workspace_id).
    workspace_id: UUID = ENDURANCE_WORKSPACE_ID

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

__all__ = ["ENDURANCE_WORKSPACE_ID", "Settings", "settings"]
