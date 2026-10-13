# Multi-Tenancy

Status: **phase 1 built** (workspaces, row-level security, isolation tests). Sign-in, user
accounts and invitations are phase 2. See [Build order](#build-order).

The CRM was built for one customer, Endurance. It is becoming a product that many search fund
investors (family offices, funds) use, each in its own sealed CRM. In this document, each
customer is a **workspace**.

## Goals

1. **Strict isolation.** Endurance's data and ABC Capital's data have nothing to do with
   each other. A user in one workspace can never read, write, count, search or reference a
   row in another, even if the application code has a bug.
2. **Self-contained onboarding.** A new investor gets an empty workspace, invites their team,
   and starts working. No code change, deploy, or database setup per customer.
3. **No Endurance-specific code.** Everything that says "Endurance" becomes "this workspace's
   own firm".
4. **Room to upgrade isolation.** A customer that requires its own database can be moved to
   one without changing the data model.

Sharing data between workspaces is ruled out deliberately: the same searcher may appear in
five workspaces, and those are five independent records.

## Decision: one shared database, isolated by the database itself

Every customer's data lives in the same Postgres database. Every customer-owned row carries
a `workspace_id`, and Postgres **row-level security (RLS)** makes rows of other workspaces
invisible to the application's database login.

### Why not a database per customer

| Threat | Shared DB + RLS | Database per customer |
| --- | --- | --- |
| Application bug forgets a `WHERE workspace_id = ...` | Blocked by RLS: Postgres returns no foreign rows | Blocked: the connection only sees one database |
| A workspace ID is guessed or tampered with in a request | Blocked: the workspace never comes from the request | Same |
| SQL injection | Limited to the current workspace (RLS still applies) | Limited to that database |
| Application database password leaks | All workspaces exposed | All workspaces: the backend holds every credential |
| Backend server compromised | All workspaces | All workspaces |
| Cloud account compromised | All workspaces | All workspaces |

The protection a separate database adds over RLS is small. Its cost grows with every
customer: N migrations per deploy, N connection pools, N backups to verify, and every
background job routed to the right database.

**Upgrade path:** because every row carries `workspace_id`, a customer that contractually
requires a dedicated database can be copied to its own instance. The backend then routes
that workspace's requests to a different connection URL. The schema and code stay the same.
This is designed for, not built.

## Data model

### `workspaces`

One row per customer: `id`, `name`, `slug` (unique, lowercase and hyphens). Endurance is
workspace `0cae89dd-0a95-480e-9888-bff6db27a171`, created by migration `3b24070173dd` with every
pre-existing record moved into it.

The API can read its own workspace's row and nothing else. Only platform tooling, connected
as the schema owner, creates or changes workspaces.

### Every customer-owned table has `workspace_id`

| Kind | Tables |
| --- | --- |
| Things | `people`, `organizations`, `team_members` |
| Details | `search_funds`, `search_fund_criteria` |
| Child rows | `person_education`, `person_employment`, `person_leads`, `interactions`, `interaction_organizations`, `person_lifecycle_periods`, `lifecycle_corrections`, `search_fund_target_industries`, `search_fund_target_geographies` |
| Lists | `schools`, `lead_sources`, `industries` |
| Links | `organization_roles`, `investments`, `ownership_relationships`, `opportunities` |

`workspace_id` is `NOT NULL` and defaults to `crm_current_workspace_id()`, the workspace of the
current transaction. Application code never sets it, so it can't set the wrong one. In the
models, the `WorkspaceScoped` mixin (`backend/app/models/entities.py`) declares it.

**Lists are per workspace too.** `schools`, `lead_sources` and `industries` look like harmless
shared reference data. But each firm defines its own sector taxonomy and lead sources, and a
shared list would leak what other customers typed. Their case-insensitive name uniqueness is
`(workspace_id, lower(name))`, as is `team_members`'. One customer's "Stanford GSB" never
blocks, or reveals, another's.

Child and link tables carry `workspace_id` even though they could inherit it through their
parent. That lets RLS check each table on its own, without joins, and lets composite foreign
keys enforce consistency.

### Composite foreign keys: no cross-workspace references

RLS hides other workspaces' rows from queries, but **Postgres checks foreign keys without RLS.**
With plain keys, a write could point at another workspace's row by ID, for example an
investment whose investor belongs to another customer. So every reference between
customer-owned tables is a composite key:

```sql
-- Each referenced table exposes (workspace_id, id) as a key:
ALTER TABLE organizations ADD CONSTRAINT uq_organizations_workspace_id_id UNIQUE (workspace_id, id);

-- Each reference includes the workspace:
ALTER TABLE investments ADD CONSTRAINT fk_investments_investor_organization_id
  FOREIGN KEY (workspace_id, investor_organization_id)
  REFERENCES organizations (workspace_id, id);
```

A row and everything it references are therefore always in the same workspace. Optional
references use `ON DELETE SET NULL (column)`, which clears only the reference and leaves
`workspace_id` alone.

In the models, `workspace_reference()` declares these keys. Every relationship over one names
`foreign_keys` explicitly, so SQLAlchemy joins on `id` alone and never copies or clears
`workspace_id` through a relationship.

### The workspace's own firm: `organizations.is_home_firm`

The API used to decide "is this Endurance?" by checking whether an investor's name starts with
"endurance". That is wrong for every other customer, and it broke if the record was renamed.

Instead, investor organizations that represent the customer itself have `is_home_firm = true`.
"Backed by us" means an investment from one of them, and the fund's commitment status is that
investment's status. Several can be set, because one family office often invests through
several vehicles (Fund I, Fund II). Only investors can carry the flag: the database enforces it,
and the API returns `422`. The migration marked every investor whose name starts with
"endurance", the same rule as before, so nothing that read as Endurance-backed changed.

This replaces the proposal's `workspaces.home_organization_id`. A single pointer couldn't
represent several vehicles, and it would have made `workspaces` and `organizations` reference
each other.

The API fields keep their names for now (`endurance_backed`, `endurance_leads`) so the
frontend keeps working. They are renamed together with the UI in phase 3. The UI no longer shows
the name: it reads the workspace from `GET /api/workspace` and labels these fields "{name} Backed"
and similar.

## Enforcement: how a request is isolated

```text
Request ──► FastAPI
             1. current_workspace_id(): the workspace this request acts in
                (today: the WORKSPACE_ID setting; phase 2: the signed-in user's membership)
             2. A session is opened with the workspace in session.info
             3. Every transaction the session begins starts with
                set_config('app.workspace_id', <id>, true)   -- transaction-local
             4. Every query is filtered by RLS; every insert must match the workspace
```

Step 3 runs on every transaction, including the new one that begins after a route commits.
Because the setting is transaction-local, a pooled connection never carries one request's
workspace into the next. The code is in `backend/app/db/session.py`. The workspace must never
come from anything the client sends unchecked.

### Row-level security policies

On every customer-owned table:

```sql
ALTER TABLE people ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspace_isolation ON people
  USING (workspace_id = crm_current_workspace_id())
  WITH CHECK (workspace_id = crm_current_workspace_id());
```

- `USING` hides other workspaces' rows from `SELECT`, `UPDATE` and `DELETE`.
- `WITH CHECK` rejects an `INSERT` or `UPDATE` that would write another workspace's ID.
- With no workspace set, `crm_current_workspace_id()` is NULL, so every query returns nothing
  and every insert is refused. **Forgetting to set the workspace fails closed.**

### Database logins

| Role | Used by | Privileges |
| --- | --- | --- |
| Schema owner (`crm` locally; the RDS master or a migration user in production) | Alembic migrations, platform tooling | Owns the tables, so RLS doesn't apply to it. Never used by the running API |
| `crm_app` (no login) | Granted to the API's login | `SELECT/INSERT/UPDATE/DELETE` on customer tables, `SELECT` on `workspaces`, nothing on `alembic_version`. Not a superuser, no `BYPASSRLS`, owns nothing |
| `crm_app_local`, `crm_app_test`, a production login | The API, tests | Log in and inherit `crm_app`. Created per environment; passwords never live in migrations |

The migration creates `crm_app` and its grants. Logins are environment configuration:
`infrastructure/postgres/init/10-app-login.sql` creates `crm_app_local` for local development,
the test harness creates `crm_app_test`, and production infrastructure creates its own login
with a password kept in the secret manager.

**The API refuses to start on an unconfined login.** At startup, `verify_role_is_confined`
checks that the login is not a superuser, does not have `BYPASSRLS`, and doesn't own (or belong
to the owner of) any table. Any of those would bypass RLS and see every workspace.

**Why not `FORCE ROW LEVEL SECURITY`.** The proposal said to force RLS on the table owner too.
That was dropped on purpose. `FORCE` doesn't affect superusers at all, so it wouldn't have caught
the API running as `crm` locally. On a managed database such as RDS, the owner is not a
superuser, so forced RLS would make a data migration that runs without a workspace silently
update zero rows. The startup check covers the risk `FORCE` was meant for, the API connecting
as the owner, and also covers superusers.

## Adding a table

Every new customer-owned table needs all of the following, or
`test_every_table_is_protected` fails:

1. Model: inherit `WorkspaceScoped` (or `workspace_id_column()` for a plain `Table`). Use
   `workspace_reference()` for every reference to another customer-owned table, and name
   `foreign_keys` on every relationship. A table other rows will reference also needs
   `workspace_key()`.
2. Migration, after creating the table:

   ```sql
   ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;
   CREATE POLICY workspace_isolation ON <table>
     USING (workspace_id = crm_current_workspace_id())
     WITH CHECK (workspace_id = crm_current_workspace_id());
   GRANT SELECT, INSERT, UPDATE, DELETE ON <table> TO crm_app;
   ```

There are no default privileges. A table someone forgets to grant fails loudly with
"permission denied" rather than quietly working without isolation.

## Testing isolation

`backend/tests/test_workspace_isolation.py` runs as the API's restricted login, never a
superuser, so it proves RLS itself and not just application filtering. Endurance gets one
record of every kind; then a second workspace, ABC Capital, tries every way in:

- **Every GET route**, discovered from the OpenAPI schema, is requested with Endurance's IDs
  from ABC's workspace. Each must return `404`, or `200` with nothing of Endurance's in the
  body. Each must also return `200` from Endurance's own workspace, so the check can't pass
  vacuously. A new route with an unfamiliar path parameter fails the test until it is mapped.
- **Edits and deletes** of Endurance's records from ABC return `404`, and Endurance's data is
  unchanged afterwards.
- **References**: ABC records that point at Endurance's investor, fund, person or company are
  refused, and so is acting as an Endurance team member.
- **Names**: ABC can create the same school and lead source names as Endurance.
- **Beneath the API**: a raw insert referencing another workspace's row fails the composite
  key; a raw insert carrying another workspace's ID fails RLS; a session with no workspace
  sees zero rows and can't insert.
- **Catalog**: every table has `workspace_id` with the right default, RLS, the policy, and the
  grants. `workspaces` is read-only to the API, and `alembic_version` is invisible to it.
- **Startup**: the restricted login passes the startup check; the schema owner is refused.

To show these tests catch real leaks: turning off RLS on `people` alone makes six of them fail.

## Onboarding a new customer (phase 2)

1. A platform admin creates the workspace (name, slug) and invites its first owner by email.
2. Creating a workspace also creates its home-firm investor organization and a default
   industry list.
3. The owner accepts the invitation through the auth provider and lands in an empty CRM.
4. The owner invites teammates and optionally imports existing contacts from CSV.

Removing a member ends their membership and revokes their sessions; their `team_members` row
stays, so history still shows who did what. Offboarding is a full export of the workspace's
rows and, on request, deletion of every row with its `workspace_id`.

Phase 2 adds the tables this needs, all outside RLS because sign-in must read them before a
workspace is chosen:

```text
users                    one per human: auth_subject (the auth provider's ID), email, name
workspace_memberships    (workspace, user, role: owner / admin / member, status)
audit_events             append-only: who did what, in which workspace, when
team_members.user_id     links a teammate who can sign in to their roster entry
```

At that point `current_workspace_id()` returns the signed-in user's membership, and
`acting_team_member` (`backend/app/api/routes/interactions.py`) returns the team member linked
to the signed-in user. The `X-Acting-Team-Member` header goes away.

## Background jobs and AI

Every job payload will carry `workspace_id`. The worker opens its session with
`open_workspace_session()`, on the same restricted login, before touching data. A job without a
workspace sees nothing and can write nothing. Connected mailboxes and their OAuth tokens belong
to a membership, and tokens are encrypted at rest with a key from the secret manager.

## Decisions

1. **One shared database with RLS**, not a database per customer. *Confirmed 2026-10-12.*
2. **Nothing is shared between workspaces**, including lists. *Confirmed 2026-10-12.*
3. **The workspace's own firm is a flag** on its investor organizations, and several are allowed.
4. **No `FORCE ROW LEVEL SECURITY`**; a startup check refuses unconfined logins instead.
5. **A user may belong to more than one workspace** in the phase 2 data model, for example an
   advisor to two firms. *To confirm.*
6. **Platform staff can't see customer data by default.** Support access uses the owner login,
   is logged, and should eventually require the customer's approval. *To confirm.*
7. **`gap_search_fund` stays a column** and becomes a per-workspace custom field when a second
   customer needs a different classification. *To confirm.*

## Build order

1. ~~Design reviewed; RLS chosen.~~
2. ~~Workspaces, `workspace_id` everywhere, composite keys, RLS, restricted login, startup
   check, home-firm flag, isolation tests.~~ Migration `3b24070173dd`.
3. Sign-in through an auth provider: `users`, memberships, invitations, audit events.
   `current_workspace_id` and `acting_team_member` switch to the signed-in user.
4. Frontend: sign-in, the workspace's name in place of "Endurance", API field renames
   (`endurance_backed` → `backed_by_home_firm`, `endurance_leads` → `leads`), "acting as" prompt
   removed, a way to mark the home firm.
5. Worker scoping, ahead of the email and LinkedIn agents.
