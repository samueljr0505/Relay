-- Local development only: the login the API connects as.
--
-- The API never connects as the schema owner (`crm`): owners and superusers bypass row-level
-- security, and the API refuses to start as one. `crm_app` holds the table privileges (granted by
-- the Alembic migrations); `crm_app_local` is a login that inherits them. In production the login
-- and its password are created by infrastructure and kept in a secret manager, never here.
--
-- Docker runs this automatically only when it creates a new, empty database volume. For an
-- existing volume, run it once from the repository root:
--   docker compose -f infrastructure/compose.yml exec -T postgres psql -U crm -d crm \
--     < infrastructure/postgres/init/10-app-login.sql
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
        CREATE ROLE crm_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_local') THEN
        CREATE ROLE crm_app_local LOGIN PASSWORD 'crm-app-local-password' IN ROLE crm_app;
    END IF;
END
$$;
