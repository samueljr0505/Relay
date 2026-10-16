# Multi-Tenancy

Status: **phases 1 and 2 built**: workspaces, row-level security and isolation tests; then
sign-in through WorkOS, memberships, invitations and the onboarding CLI. Phase 2 is on branch
`workos-auth`. See [Build order](#build-order).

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

One row per customer: `id`, `name`, `slug` (unique, lowercase and hyphens), and
`workos_organization_id`, the WorkOS organization whose members sign in to it (see
[Sign-in](#sign-in)). Endurance is workspace `0cae89dd-0a95-480e-9888-bff6db27a171`, created by
migration `3b24070173dd` with every pre-existing record moved into it.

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
| Sign-in | `workspace_memberships` |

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

The API fields are workspace-neutral: `backed_by_home_firm` (was `endurance_backed`) and `leads`
(was `endurance_leads`). The UI reads the workspace from `GET /api/workspace` and labels the
backed fields "{name} Backed".

## Enforcement: how a request is isolated

```text
Request ──► FastAPI
             1. Sign-in decides the workspace: the WorkOS organization in the verified access
                token (see Sign-in). Nothing the client sends can choose it.
             2. The request's session is confined to it: the workspace goes in session.info
             3. Every transaction the session begins starts with
                set_config('app.workspace_id', <id>, true)   -- transaction-local
             4. Every query is filtered by RLS; every insert must match the workspace
```

Step 3 runs on every transaction, including the new one that begins after a route commits.
Because the setting is transaction-local, a pooled connection never carries one request's
workspace into the next. The code is in `backend/app/db/session.py` and
`backend/app/auth/principal.py`.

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
  refused. Naming an Endurance team member as the logger is ignored: ABC's activity is logged by
  ABC's own signed-in user.
- **Names**: ABC can create the same school and lead source names as Endurance.
- **Beneath the API**: a raw insert referencing another workspace's row fails the composite
  key; a raw insert carrying another workspace's ID fails RLS; a session with no workspace
  sees zero rows and can't insert.
- **Catalog**: every table has `workspace_id` with the right default, RLS, the policy, and the
  grants. `workspaces` is read-only to the API, and `alembic_version` is invisible to it.
- **Startup**: the restricted login passes the startup check; the schema owner is refused.

To show these tests catch real leaks: turning off RLS on `people` alone makes six of them fail.

Every test request is signed in. The test client sends a real RS256 access token, signed with a
test key that a test JWKS endpoint publishes, and the API verifies it exactly as it verifies
WorkOS's (`backend/tests/signing.py`). `acting_in(workspace)` signs in as an admin of that
workspace. `backend/tests/test_sign_in.py` covers the sign-in rules themselves.

## Sign-in

Sign-in is through [WorkOS](https://workos.com) (its AuthKit product). The CRM never stores a
password and never builds a login screen.

| WorkOS owns | The CRM owns |
| --- | --- |
| Accounts, passwords, Google and Microsoft sign-in, multi-factor login, sessions | Which workspace each WorkOS organization is (`workspaces.workos_organization_id`) |
| Organizations (one per customer) and who belongs to each, with a role | Each workspace's own record of who signs in to it (`workspace_memberships`) |
| Invitation emails and accepting them | All customer data, under RLS |
| Corporate SSO for customers that want it (a per-organization setting) | |

AuthKit is free up to 1M monthly active users. SSO is priced per customer connection, so it is
something to charge for when a customer asks for it.

### How a request is signed in

```text
Browser ──► Next.js (frontend/)
             src/proxy.ts            keeps the WorkOS session fresh (an encrypted, httpOnly cookie)
                                     and sends anyone signed out to the sign-in page
             src/app/api/[...path]   passes the request on with Authorization: Bearer <access token>
        ──► FastAPI (backend/)
             1. Verify the access token: RS256 signature against WorkOS's published keys (JWKS),
                issuer, expiry, and the client it was issued to (app/auth/tokens.py)
             2. Its org_id → the workspace, through crm_workspace_for_organization()
             3. Confine the request's session to that workspace
             4. Find the person's membership, or create it at their first sign-in
             5. The route runs on that same session; whatever it records is attributed to the
                membership's team member
```

The browser never holds the access token and never calls the API directly: it calls the Next.js
app on its own origin, which adds the token server-side. The API therefore doesn't need to be
reachable from the internet, and no longer needs CORS for the browser. It still verifies every
token itself, so a request that does reach it gets nothing without a valid WorkOS token. Every
`/api` route requires sign-in, including ones that read no customer data; `/health` doesn't.
Because the session cookie rides along on any request from the browser, the Next.js pass-through
refuses a change (anything but `GET`) that another site made (`Sec-Fetch-Site`, or `Origin` on
older browsers).

Tokens from a WorkOS **impersonation** session (an `act` claim) are refused rather than attributed
to the person impersonated: support access goes through the owner login (Decision 6).

**The token alone decides the workspace.** WorkOS signs the organization the session is signed in
to into the token's `org_id`. The API looks that up with `crm_workspace_for_organization()`, a
`SECURITY DEFINER` function that returns a workspace ID and nothing else: the one thing RLS lets
an unscoped session learn. No header, query string or body can move a request into another
workspace. A token with no organization, or one with no workspace, gets `403`.

Someone who belongs to several organizations (an advisor to two firms) picks one at sign-in, on
the WorkOS page. Switching later is a session refresh into another organization; there is no
switcher in the UI yet.

### `workspace_memberships`

One row per person who has signed in to a workspace: their WorkOS user ID, the email and name
WorkOS holds, when they last signed in, and the team member they act as. It is workspace-scoped
under RLS like every customer table. There is deliberately **no global `users` table**: a shared
table would let one customer's API session learn who uses another's. The same person in two
workspaces has two unrelated rows.

At someone's first sign-in to a workspace, the API asks WorkOS for their email and name, then
gives them a team member:

1. An unclaimed roster entry with their email (case-insensitive), or
2. a new entry under their name. If the name is taken by someone else, the new entry is
   "Name (email)".

**Never by name.** People type their own name when they create a WorkOS account, so matching on
it would let anyone invited inherit a teammate's leads and history, and record things as them. A
roster that existed before sign-in (Endurance's) is claimed by recording each person's email
first: `python -m app.cli set-team-member-email --slug endurance --name "Alex Vance" --email
alex@endurance.com`.

A browser's first page load sends several requests at once, so first sign-ins are serialized per
workspace with a transaction-level advisory lock. If WorkOS can't be reached, the request gets
`503` and nothing is recorded.

**Roles** come from the token's `role` claim, set in WorkOS. `admin` can invite people; everyone
else is a `member`. WorkOS creates only a `member` role by default: create `admin` in each
environment (see [Setting up WorkOS](#setting-up-workos)).

**Who did something** is always the signed-in person's team member (`acting_team_member` in
`backend/app/api/deps.py`). The `X-Acting-Team-Member` header and the `actor_id` and
`created_by_id` payload fields are gone; if a client still sends them, they're ignored.

**Removing someone** is done in WorkOS: removing or deactivating their organization membership
stops new tokens for that workspace. A token already issued stays valid until it expires (five
minutes by default). Their membership and team member rows stay, so history still shows who did
what.

### API

| Route | Who | What |
| --- | --- | --- |
| `GET /api/workspace` | Anyone signed in | The workspace's name and slug |
| `GET /api/me` | Anyone signed in | Their name, email, team member, and whether they're an admin |
| `GET /api/workspace/members` | Anyone signed in | Everyone who has signed in to this workspace |
| `POST /api/workspace/invitations` | Admins | Emails an invitation (`email`, `role`: `member` or `admin`) to join this workspace's organization |

## Onboarding a new customer

Run from `backend/`, as the people who operate the CRM. The CLI connects as the schema owner
(`MIGRATION_DATABASE_URL`), because the API's login can't create workspaces, and calls WorkOS with
`WORKOS_API_KEY`.

```bash
PYTHONPATH=. ../.venv/bin/python -m app.cli create-workspace \
    --name "ABC Capital" --slug abc-capital --owner-email owner@abccapital.com
```

This creates the WorkOS organization, the workspace linked to it, the workspace's own firm as a
home-firm investor, and emails the owner an admin invitation. The owner accepts, creates their
account on the WorkOS page, and lands in an empty CRM. They invite teammates from the API
(`POST /api/workspace/invitations`; no screen for it yet).

A workspace that predates sign-in (Endurance) is linked once, then people are invited to it. To
have someone take over their existing roster entry (and its history), record its email before
they first sign in:

```bash
PYTHONPATH=. ../.venv/bin/python -m app.cli link-workspace --slug endurance
PYTHONPATH=. ../.venv/bin/python -m app.cli set-team-member-email --slug endurance --name "Alex Vance" --email alex@endurance.com
PYTHONPATH=. ../.venv/bin/python -m app.cli invite --slug endurance --email alex@endurance.com --role admin
```

Each developer's local database is linked separately. The second developer links to the same
organization, so the same logins work for both: `link-workspace --slug endurance
--organization-id org_...`.

`link-workspace` creates a WorkOS organization, or takes an existing one with
`--organization-id org_...`.

Offboarding is a full export of the workspace's rows and, on request, deletion of every row with
its `workspace_id`, plus deleting the WorkOS organization.

## Setting up WorkOS

Once per WorkOS environment: **Staging** for local development, **Production** for customers.
Each has its own keys and settings.

1. **Authentication**: turn on the sign-in methods to offer (email and password or email code,
   Google, Microsoft) and multi-factor login. **Turn off sign-up**, so only invited people can
   create an account. Leave domain-based auto-join off unless a customer asks for it.
2. **Roles**: keep `member` as the default and add `admin` (slug `admin`).
3. **Redirects** (on the application): redirect URI `http://localhost:3000/callback`, initiate
   login URI `http://localhost:3000/sign-in`, sign-out redirect `http://localhost:3000/`. In
   production, the same paths on the app's domain.
4. **Keys**: put the client ID and API key in `backend/.env` (`WORKOS_CLIENT_ID`,
   `WORKOS_API_KEY`) and in `frontend/.env.local`, with `WORKOS_COOKIE_PASSWORD`
   (`openssl rand -base64 32`), `NEXT_PUBLIC_WORKOS_REDIRECT_URI` and `API_URL`. See
   `.env.example` and `frontend/.env.example`. The API refuses to start without its two.
5. **Issuer**: the API accepts tokens issued by `https://api.workos.com`, with or without a
   trailing slash or `/user_management/<client ID>`, the forms WorkOS documents. With a custom
   auth domain, set `WORKOS_ISSUER` to it.

In production, `API_URL` points at the API on the private network, and the API's port is not
exposed publicly.

### Not built yet

- Screens for inviting and listing members (the API exists), and for switching workspace.
- Removing a member from inside the CRM, and syncing WorkOS membership changes through its events
  API, so a removal also revokes their sessions at once.
- `audit_events`: an append-only record of who did what. Today attribution lives on the records
  themselves (logged by, created by).
- A person's first lifecycle period isn't attributed to whoever added them; that predates sign-in.
- A membership's name and email are copied from WorkOS at first sign-in and not refreshed after.
- The API's `/docs` and `/openapi.json` need no sign-in. They describe routes, never data, and the
  API isn't meant to be publicly reachable; disable them in production if it ever is.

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
5. **A user may belong to more than one workspace**, for example an advisor to two firms. Built
   that way: one WorkOS user, a separate membership in each workspace. *To confirm.*
6. **Platform staff can't see customer data by default.** Support access uses the owner login,
   is logged, and should eventually require the customer's approval. *To confirm.*
7. **`gap_search_fund` stays a column** and becomes a per-workspace custom field when a second
   customer needs a different classification. *To confirm.*
8. **WorkOS for sign-in**, not a self-built login or another provider: B2B organizations,
   invitations and per-customer SSO are built in, and it is free at this scale. *Chosen
   2026-10-15.*
9. **Invite-only.** No public sign-up; a platform admin creates each workspace and invites its
   owner. *Chosen 2026-10-15.*
10. **The browser never holds the access token.** Next.js keeps the session in an encrypted
    cookie and forwards API calls with the token, so the API can stay off the public internet.
11. **No global users table.** Memberships are per workspace, under RLS.

## Build order

1. ~~Design reviewed; RLS chosen.~~
2. ~~Workspaces, `workspace_id` everywhere, composite keys, RLS, restricted login, startup
   check, home-firm flag, isolation tests.~~ Migration `3b24070173dd`.
3. ~~Sign-in through WorkOS: token verification, memberships, invitations API, onboarding CLI.
   The workspace and the actor come from the signed-in user.~~ Migration `5f2a9c7d1e84`.
4. Frontend: ~~sign-in, "acting as" prompt removed~~; screens for members and invitations; a way to
   mark the home firm.
5. Audit events; WorkOS events sync for removals.
6. Worker scoping, ahead of the email and LinkedIn agents.
