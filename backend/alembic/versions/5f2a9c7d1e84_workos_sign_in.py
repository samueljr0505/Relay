"""sign-in through WorkOS: workspace memberships

People now sign in. WorkOS (the identity provider) owns accounts, passwords and invitations, and
each WorkOS organization is one workspace. See docs/multi-tenancy.md, "Sign-in".

- `workspaces.workos_organization_id` links a workspace to its WorkOS organization. A signed-in
  request names its organization; this column is how the API finds the workspace.
- `crm_workspace_for_organization()` answers that lookup for the API's restricted login, which
  row-level security otherwise keeps from reading any workspace but its own. It returns the
  workspace ID and nothing else.
- `workspace_memberships` is this workspace's record of a person who signs in: their WorkOS user,
  the email and name WorkOS holds for them, and the team member they act as. It is workspace-scoped
  like every customer table, so one customer never sees who else uses the product.

Run this as the schema owner (the migration login), never as `crm_app`.

Revision ID: 5f2a9c7d1e84
Revises: c9e4a7b21f63
Create Date: 2026-10-15 12:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "5f2a9c7d1e84"
down_revision: str | Sequence[str] | None = "c9e4a7b21f63"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = "crm_app"


def upgrade() -> None:
    op.execute("ALTER TABLE workspaces ADD COLUMN workos_organization_id varchar(64)")
    op.execute(
        "ALTER TABLE workspaces "
        "ADD CONSTRAINT uq_workspaces_workos_organization_id UNIQUE (workos_organization_id), "
        "ADD CONSTRAINT ck_workspaces_workos_organization_id_format "
        "CHECK (workos_organization_id ~ '^org_[A-Za-z0-9]+$')"
    )

    # SECURITY DEFINER runs as the function's owner (the schema owner), which row-level security
    # does not apply to. A pinned search_path (temporary schema last) keeps a caller from
    # substituting its own `workspaces`; `$1` can't be shadowed by a column name.
    op.execute(
        """
        CREATE FUNCTION crm_workspace_for_organization(organization_id text) RETURNS uuid
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, public, pg_temp
        AS $$ SELECT id FROM public.workspaces WHERE workos_organization_id = $1 $$
        """
    )
    op.execute(
        "COMMENT ON FUNCTION crm_workspace_for_organization(text) IS "
        "'The workspace linked to a WorkOS organization, or NULL. Used by sign-in before a "
        "workspace is chosen.'"
    )
    op.execute("REVOKE ALL ON FUNCTION crm_workspace_for_organization(text) FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION crm_workspace_for_organization(text) TO {APP_ROLE}")

    op.execute(
        """
        CREATE TABLE workspace_memberships (
            id uuid PRIMARY KEY,
            workspace_id uuid NOT NULL DEFAULT crm_current_workspace_id(),
            workos_user_id varchar(64) NOT NULL,
            email varchar(320) NOT NULL,
            name varchar(200),
            team_member_id uuid NOT NULL,
            last_signed_in_at timestamptz NOT NULL DEFAULT now(),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT fk_workspace_memberships_workspace_id
                FOREIGN KEY (workspace_id) REFERENCES workspaces (id),
            CONSTRAINT fk_workspace_memberships_team_member_id
                FOREIGN KEY (workspace_id, team_member_id)
                REFERENCES team_members (workspace_id, id) ON DELETE RESTRICT,
            CONSTRAINT uq_workspace_memberships_workos_user_id
                UNIQUE (workspace_id, workos_user_id),
            CONSTRAINT uq_workspace_memberships_team_member_id
                UNIQUE (workspace_id, team_member_id)
        )
        """
    )
    op.execute("ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY workspace_isolation ON workspace_memberships "
        "USING (workspace_id = crm_current_workspace_id()) "
        "WITH CHECK (workspace_id = crm_current_workspace_id())"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_memberships TO {APP_ROLE}")


def downgrade() -> None:
    op.execute(f"REVOKE ALL ON workspace_memberships FROM {APP_ROLE}")
    op.execute("DROP TABLE workspace_memberships")
    op.execute("DROP FUNCTION crm_workspace_for_organization(text)")
    op.execute(
        "ALTER TABLE workspaces "
        "DROP CONSTRAINT ck_workspaces_workos_organization_id_format, "
        "DROP CONSTRAINT uq_workspaces_workos_organization_id, "
        "DROP COLUMN workos_organization_id"
    )
