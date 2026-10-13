"""workspaces and row-level security

The CRM stops being single-customer. Every customer (a search fund investor such as Endurance) is
a workspace, and every customer-owned row now belongs to exactly one. See docs/multi-tenancy.md.

- `workspaces` is created, with Endurance as the first one. Every existing row is moved into it.
- Every customer-owned table gains `workspace_id`. New rows take it from the request's workspace
  (`crm_current_workspace_id()`), so application code never passes it and cannot pass a wrong one.
- References between customer-owned rows become composite `(workspace_id, id)` foreign keys, so a
  row can only point at rows in its own workspace. Postgres checks foreign keys without
  row-level security, so without this, a write could reference another workspace's row by ID.
- Case-insensitive name uniqueness (schools, industries, lead sources, team members) is per
  workspace: one customer's "Stanford GSB" no longer blocks, or reveals, another's.
- `crm_app` is the role the running application uses. It can read and write rows, but is not a
  superuser, cannot bypass row-level security, and owns nothing. Row-level security limits it to the
  workspace in `app.workspace_id`, which the application sets at the start of every transaction.
  With no workspace set, every query returns nothing. Login roles are created per environment and
  granted `crm_app`; passwords never live in migrations.
- `organizations.is_home_firm` marks the investor organizations that represent the customer itself.
  It replaces the "investor name starts with Endurance" check. Organizations matching that old rule
  are marked here, so what reads as Endurance-backed does not change.

Run this as the schema owner (the migration login), never as `crm_app`.

Revision ID: 3b24070173dd
Revises: a3f1c2d4e5b6
Create Date: 2026-10-12 18:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "3b24070173dd"
down_revision: str | Sequence[str] | None = "a3f1c2d4e5b6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Fixed so every environment agrees on which workspace the pre-existing data belongs to.
ENDURANCE_WORKSPACE_ID = "0cae89dd-0a95-480e-9888-bff6db27a171"

APP_ROLE = "crm_app"

# Every customer-owned table.
WORKSPACE_TABLES = (
    "lead_sources",
    "schools",
    "industries",
    "team_members",
    "organizations",
    "people",
    "search_funds",
    "search_fund_criteria",
    "search_fund_target_industries",
    "search_fund_target_geographies",
    "person_lifecycle_periods",
    "lifecycle_corrections",
    "organization_roles",
    "investments",
    "ownership_relationships",
    "opportunities",
    "person_leads",
    "person_education",
    "person_employment",
    "interactions",
    "interaction_organizations",
)

# Tables other rows point at. Each exposes (workspace_id, id) as a key for composite references.
REFERENCED_TABLES = (
    "lead_sources",
    "schools",
    "industries",
    "team_members",
    "organizations",
    "people",
    "search_funds",
    "interactions",
)

# (table, column, referenced table, ON DELETE action, name of the single-column key it replaces)
REFERENCES = (
    ("people", "lead_source_id", "lead_sources", "SET NULL", "fk_people_lead_source_id_lead_sources"),
    ("organizations", "parent_organization_id", "organizations", None, "organizations_parent_organization_id_fkey"),
    ("organizations", "industry_id", "industries", "SET NULL", "fk_organizations_industry_id_industries"),
    ("search_funds", "organization_id", "organizations", None, "search_funds_organization_id_fkey"),
    ("search_fund_criteria", "search_fund_id", "search_funds", "CASCADE", "search_fund_criteria_search_fund_id_fkey"),
    ("search_fund_target_industries", "search_fund_id", "search_funds", "CASCADE", "search_fund_target_industries_search_fund_id_fkey"),
    ("search_fund_target_industries", "industry_id", "industries", "RESTRICT", "search_fund_target_industries_industry_id_fkey"),
    ("search_fund_target_geographies", "search_fund_id", "search_funds", "CASCADE", "search_fund_target_geographies_search_fund_id_fkey"),
    ("person_lifecycle_periods", "person_id", "people", "CASCADE", "person_lifecycle_periods_person_id_fkey"),
    ("person_lifecycle_periods", "organization_id", "organizations", "RESTRICT", "person_lifecycle_periods_organization_id_fkey"),
    ("person_lifecycle_periods", "created_by_id", "team_members", "SET NULL", "fk_person_lifecycle_periods_created_by_id_team_members"),
    ("lifecycle_corrections", "person_id", "people", "CASCADE", "lifecycle_corrections_person_id_fkey"),
    ("lifecycle_corrections", "performed_by_id", "team_members", "SET NULL", "lifecycle_corrections_performed_by_id_fkey"),
    ("organization_roles", "person_id", "people", None, "organization_roles_person_id_fkey"),
    ("organization_roles", "organization_id", "organizations", None, "organization_roles_organization_id_fkey"),
    ("investments", "investor_organization_id", "organizations", None, "investments_investor_organization_id_fkey"),
    ("investments", "recipient_organization_id", "organizations", None, "investments_recipient_organization_id_fkey"),
    ("investments", "created_by_id", "team_members", "SET NULL", "fk_investments_created_by_id_team_members"),
    ("ownership_relationships", "owner_organization_id", "organizations", None, "ownership_relationships_owner_organization_id_fkey"),
    ("ownership_relationships", "owned_organization_id", "organizations", None, "ownership_relationships_owned_organization_id_fkey"),
    ("opportunities", "search_fund_id", "search_funds", None, "opportunities_search_fund_id_fkey"),
    ("opportunities", "target_company_id", "organizations", None, "opportunities_target_company_id_fkey"),
    ("opportunities", "owner_person_id", "people", None, "opportunities_owner_person_id_fkey"),
    ("person_leads", "person_id", "people", "CASCADE", "person_leads_person_id_fkey"),
    ("person_leads", "team_member_id", "team_members", "RESTRICT", "person_leads_team_member_id_fkey"),
    ("person_education", "person_id", "people", "CASCADE", "person_education_person_id_fkey"),
    ("person_education", "school_id", "schools", "RESTRICT", "person_education_school_id_fkey"),
    ("person_employment", "person_id", "people", "CASCADE", "person_employment_person_id_fkey"),
    ("person_employment", "organization_id", "organizations", "SET NULL", "person_employment_organization_id_fkey"),
    ("interactions", "person_id", "people", "CASCADE", "interactions_person_id_fkey"),
    ("interactions", "logged_by_id", "team_members", "SET NULL", "interactions_logged_by_id_fkey"),
    ("interaction_organizations", "interaction_id", "interactions", "CASCADE", "interaction_organizations_interaction_id_fkey"),
    ("interaction_organizations", "organization_id", "organizations", "CASCADE", "interaction_organizations_organization_id_fkey"),
)

# Case-insensitive name uniqueness, which becomes per workspace.
NAME_UNIQUE_TABLES = ("team_members", "schools", "lead_sources", "industries")


def composite_on_delete(column: str, action: str | None) -> str:
    if action is None:
        return ""
    if action == "SET NULL":
        # Only the reference is cleared. Clearing workspace_id too would break NOT NULL.
        return f" ON DELETE SET NULL ({column})"
    return f" ON DELETE {action}"


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION crm_current_workspace_id() RETURNS uuid
        LANGUAGE sql STABLE
        AS $$ SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid $$
        """
    )
    op.execute(
        "COMMENT ON FUNCTION crm_current_workspace_id() IS "
        "'The workspace of the current transaction, or NULL when none is set.'"
    )

    op.execute(
        """
        CREATE TABLE workspaces (
            id uuid PRIMARY KEY,
            name varchar(200) NOT NULL,
            slug varchar(63) NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT uq_workspaces_slug UNIQUE (slug),
            CONSTRAINT ck_workspaces_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
        )
        """
    )
    op.execute(
        f"INSERT INTO workspaces (id, name, slug) "
        f"VALUES ('{ENDURANCE_WORKSPACE_ID}', 'Endurance', 'endurance')"
    )

    # Add, backfill, then require the column, before any key or policy depends on it.
    for table in WORKSPACE_TABLES:
        op.execute(f"ALTER TABLE {table} ADD COLUMN workspace_id uuid")
        op.execute(f"UPDATE {table} SET workspace_id = '{ENDURANCE_WORKSPACE_ID}'")
        op.execute(
            f"ALTER TABLE {table} "
            "ALTER COLUMN workspace_id SET NOT NULL, "
            "ALTER COLUMN workspace_id SET DEFAULT crm_current_workspace_id()"
        )
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT fk_{table}_workspace_id "
            "FOREIGN KEY (workspace_id) REFERENCES workspaces (id)"
        )

    for table in REFERENCED_TABLES:
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT uq_{table}_workspace_id_id UNIQUE (workspace_id, id)"
        )

    for table, column, target, action, old_name in REFERENCES:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT {old_name}")
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT fk_{table}_{column} "
            f"FOREIGN KEY (workspace_id, {column}) REFERENCES {target} (workspace_id, id)"
            f"{composite_on_delete(column, action)}"
        )

    for table in NAME_UNIQUE_TABLES:
        op.execute(f"DROP INDEX uq_{table}_name_lower")
        op.execute(f"CREATE UNIQUE INDEX uq_{table}_name_lower ON {table} (workspace_id, lower(name))")

    op.execute(
        "ALTER TABLE organizations ADD COLUMN is_home_firm boolean NOT NULL DEFAULT false"
    )
    op.execute(
        "ALTER TABLE organizations ADD CONSTRAINT ck_organizations_home_firm_is_investor "
        "CHECK (NOT is_home_firm OR organization_type = 'INVESTOR')"
    )
    # The rule the API used to apply on every read, applied once.
    op.execute(
        "UPDATE organizations SET is_home_firm = true "
        "WHERE organization_type = 'INVESTOR' AND lower(btrim(name)) LIKE 'endurance%'"
    )

    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{APP_ROLE}') THEN
                CREATE ROLE {APP_ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
            END IF;
        END
        $$
        """
    )
    op.execute(f"GRANT USAGE ON SCHEMA public TO {APP_ROLE}")
    op.execute(f"GRANT EXECUTE ON FUNCTION crm_current_workspace_id() TO {APP_ROLE}")

    # The application reads its own workspace, but workspaces are created and changed only by
    # platform tooling.
    op.execute("ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY workspace_isolation ON workspaces "
        "USING (id = crm_current_workspace_id())"
    )
    op.execute(f"GRANT SELECT ON workspaces TO {APP_ROLE}")

    for table in WORKSPACE_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY workspace_isolation ON {table} "
            "USING (workspace_id = crm_current_workspace_id()) "
            "WITH CHECK (workspace_id = crm_current_workspace_id())"
        )
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {table} TO {APP_ROLE}")


def downgrade() -> None:
    connection = op.get_bind()
    other_workspaces = connection.exec_driver_sql(
        f"SELECT count(*) FROM workspaces WHERE id <> '{ENDURANCE_WORKSPACE_ID}'"
    ).scalar_one()
    if other_workspaces:
        raise RuntimeError(
            f"Refusing to downgrade: {other_workspaces} workspace(s) besides Endurance exist, and "
            "removing workspaces would merge their data into one CRM. Export and delete them first."
        )

    for table in WORKSPACE_TABLES:
        op.execute(f"REVOKE ALL ON {table} FROM {APP_ROLE}")
        op.execute(f"DROP POLICY workspace_isolation ON {table}")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
    op.execute(f"REVOKE ALL ON workspaces FROM {APP_ROLE}")
    op.execute(f"REVOKE EXECUTE ON FUNCTION crm_current_workspace_id() FROM {APP_ROLE}")
    op.execute(f"REVOKE USAGE ON SCHEMA public FROM {APP_ROLE}")
    # The role is left in place: roles are shared by every database on the server, and another
    # database may still use it.

    op.execute("ALTER TABLE organizations DROP CONSTRAINT ck_organizations_home_firm_is_investor")
    op.execute("ALTER TABLE organizations DROP COLUMN is_home_firm")

    for table in NAME_UNIQUE_TABLES:
        op.execute(f"DROP INDEX uq_{table}_name_lower")
        op.execute(f"CREATE UNIQUE INDEX uq_{table}_name_lower ON {table} (lower(name))")

    for table, column, target, action, old_name in REFERENCES:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT fk_{table}_{column}")
        on_delete = f" ON DELETE {action}" if action else ""
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT {old_name} "
            f"FOREIGN KEY ({column}) REFERENCES {target} (id){on_delete}"
        )

    for table in REFERENCED_TABLES:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT uq_{table}_workspace_id_id")

    for table in WORKSPACE_TABLES:
        op.execute(f"ALTER TABLE {table} DROP COLUMN workspace_id")

    op.execute("DROP TABLE workspaces")
    op.execute("DROP FUNCTION crm_current_workspace_id()")
