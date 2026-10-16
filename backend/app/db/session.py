"""Database sessions, each confined to one workspace.

Row-level security (see docs/multi-tenancy.md) lets a connection see and write only the rows of the
workspace named in the `app.workspace_id` setting. Every session carries its workspace in
`session.info`, and `scope_transaction_to_workspace` writes it into each transaction the session
begins. Which workspace a request gets is decided by its sign-in (see app.auth.principal). The setting is transaction-local, so a pooled connection never carries one request's
workspace into the next, and a session without a workspace sees no rows and can insert none.
"""

from uuid import UUID

from sqlalchemy import event, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import Session, SessionTransaction

from app.core.config import settings

WORKSPACE_ID_KEY = "workspace_id"

engine = create_async_engine(settings.database_url, pool_pre_ping=True)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


@event.listens_for(Session, "after_begin")
def scope_transaction_to_workspace(
    session: Session, _transaction: SessionTransaction, connection: Connection
) -> None:
    """Runs at the start of every transaction, including the new one after each commit."""
    workspace_id = session.info.get(WORKSPACE_ID_KEY)
    if workspace_id is None:
        return  # Unscoped: row-level security shows nothing and refuses every insert.
    connection.execute(
        text("SELECT set_config('app.workspace_id', :workspace_id, true)"),
        {"workspace_id": str(workspace_id)},
    )


def open_workspace_session(
    factory: async_sessionmaker[AsyncSession], workspace_id: UUID
) -> AsyncSession:
    """A session confined to `workspace_id`. The only way application code should get one."""
    return factory(info={WORKSPACE_ID_KEY: workspace_id})


async def confine_to_workspace(session: AsyncSession, workspace_id: UUID) -> None:
    """Confines a session opened without a workspace to `workspace_id`, from its current
    transaction on. For sign-in, which only learns the workspace after its first query."""
    if session.info.get(WORKSPACE_ID_KEY) is not None:
        raise RuntimeError("This session is already confined to a workspace.")
    session.info[WORKSPACE_ID_KEY] = workspace_id
    if session.in_transaction():
        await session.execute(
            text("SELECT set_config('app.workspace_id', :workspace_id, true)"),
            {"workspace_id": str(workspace_id)},
        )


class UnconfinedDatabaseRoleError(RuntimeError):
    """The API's database login would not be limited by row-level security."""


async def verify_role_is_confined(connection: AsyncConnection) -> None:
    """Refuses a database login that row-level security would not confine to one workspace.

    Superusers and BYPASSRLS roles skip every policy, and so does a table's owner (or a member of
    the owning role). Connected as any of them, the API would see every workspace's data.
    """
    row = (
        await connection.execute(
            text(
                """
                SELECT current_user AS login,
                       r.rolsuper AS is_superuser,
                       r.rolbypassrls AS bypasses_rls,
                       (SELECT count(*) FROM pg_tables t
                         WHERE t.schemaname = 'public'
                           AND pg_has_role(current_user, t.tableowner, 'USAGE')) AS owned_tables
                FROM pg_roles r
                WHERE r.rolname = current_user
                """
            )
        )
    ).one()
    reasons = []
    if row.is_superuser:
        reasons.append("is a superuser")
    if row.bypasses_rls:
        reasons.append("has BYPASSRLS")
    if row.owned_tables:
        reasons.append(f"owns {row.owned_tables} table(s)")
    if reasons:
        raise UnconfinedDatabaseRoleError(
            f"Database login {row.login!r} {', '.join(reasons)}, so row-level security would not "
            "keep workspaces apart. Connect the API as a login granted the crm_app role "
            "(see docs/multi-tenancy.md)."
        )


__all__ = [
    "AsyncSessionLocal",
    "UnconfinedDatabaseRoleError",
    "WORKSPACE_ID_KEY",
    "confine_to_workspace",
    "engine",
    "open_workspace_session",
    "verify_role_is_confined",
]
