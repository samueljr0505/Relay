# ETA CRM API

This document describes the prototype API and the local development workflow.

## Architecture

```text
Browser
        |
        | HTTPS, WorkOS session cookie
        v
Next.js frontend (port 3000): /api/* is passed on with the signed-in user's access token
        |
        | HTTP, Authorization: Bearer <WorkOS access token>
        v
FastAPI application (Uvicorn, port 8000)
        |
        | SQLAlchemy async engine
        v
PostgreSQL in Docker (port 5432), row-level security per workspace
```

The API is the application boundary. Clients should use the API rather than
writing directly to PostgreSQL. TablePlus is for inspecting the database while
developing.

## Local startup

Use one terminal for PostgreSQL:

```bash
cd /{dir}/Project_AI_CRM
docker compose -f infrastructure/compose.yml up -d postgres
```

Use a second terminal for FastAPI:

```bash
cd /{dir}/Project_AI_CRM/backend
../.venv/bin/uvicorn app.main:app --reload --port 8000
```

The API connects as `crm_app_local`, a login that row-level security confines to one
workspace. It is not the schema owner `crm`: the API refuses to start as a superuser or
table owner, because those bypass row-level security. A new database volume creates
`crm_app_local` automatically. For a volume created earlier, run this once from the
repository root:

```bash
docker compose -f infrastructure/compose.yml exec -T postgres psql -U crm -d crm < infrastructure/postgres/init/10-app-login.sql
```

The API also needs `WORKOS_CLIENT_ID` and `WORKOS_API_KEY` in `backend/.env`, and refuses to start
without them. See [multi-tenancy.md, "Setting up WorkOS"](multi-tenancy.md#setting-up-workos).

`DATABASE_URL` overrides the API's connection and `MIGRATION_DATABASE_URL` overrides
Alembic's. Both default to the local Docker database. `CORS_ALLOWED_ORIGINS` is a
comma-separated list of the browser origins allowed to call the API directly (default: the local
dev frontend on `localhost`/`127.0.0.1` ports 3000 and 3001); `*` is rejected because the API
allows credentials. The frontend no longer calls the API from the browser, so a deployment can
leave it empty.

Keep this terminal running. Do not start a second Uvicorn process on port 8000.
The interactive API documentation is available at:

```text
http://localhost:8000/docs
```

## Health check

```http
GET /health
```

Example:

```bash
curl http://localhost:8000/health
```

Expected response:

```json
{"status":"ok"}
```

The health check executes `SELECT 1` against PostgreSQL, so a successful response
confirms that FastAPI and the database connection are working together.

## Sign-in and account scope

Every `/api` request needs `Authorization: Bearer <access token>`, a WorkOS access token for a
signed-in person. Without a valid one the API answers `401`. `/health` needs none.

The token decides everything about the request's identity: the workspace it acts in (the token's
WorkOS organization) and who did what (the person's team member). Clients never send a workspace
ID or an actor; fields like `actor_id`, `created_by_id` or `logged_by_id` in a body are ignored.

Every customer is a workspace, and every record belongs to exactly one. Row-level
security in Postgres hides other workspaces' records from the API, so a request can
neither read nor reference them. Another workspace's ID gets the same `404` as an ID
that doesn't exist. See [multi-tenancy.md](multi-tenancy.md).

## Resource routes

The application API uses resource-oriented paths under `/api`; it does not
expose a placeholder version segment. OpenAPI is available at
`http://localhost:8000/docs`.

Current resources:

```text
/api/organizations
/api/people                        (+ lifecycle, interactions, employment)
/api/search-funds
/api/team-members
/api/workspace
/api/interactions/{id}             (delete only)
/api/employment/{id}               (delete only)
```

### Bulk routes

Every `/bulk` route takes between 1 and 100 ids and runs in one transaction. Bulk **edits**
(exit, reactivate, sector, add leads, lead source) are all or nothing: one missing id (`404`), conflicting
record (`409`) or invalid value (`422`) rejects the whole request and changes nothing. Bulk
**deletes** are idempotent: ids that no longer exist are ignored and the response counts only
what was deleted, so retrying a delete after a partial refresh is safe. A delete that a rule
forbids (for example a company still referenced elsewhere) deletes nothing and answers `409`.

## Database migrations

The schema is owned by Alembic. Bring a database up to date before starting the API,
from `backend/`. Migrations run as the schema owner (`MIGRATION_DATABASE_URL`):

```bash
PYTHONPATH=. ../.venv/bin/alembic upgrade head
```

The `.sql` files in `backend/migrations/` are superseded history; do not run them.

## Tests

Backend tests run against a real, throwaway Postgres database. `TEST_DATABASE_URL` is
the schema owner: it migrates the database to head, creates the `crm_app_test` login, and
clears the data tables after each test (Endurance's seeded `team_members` roster is kept).
The API under test connects as `crm_app_test`, so every test runs under row-level
security. `tests/test_workspace_isolation.py` checks that workspaces can't see or touch
each other's data. Never point the tests at data you want to keep:

```bash
cd backend
docker exec infrastructure-postgres-1 createdb -U crm crm_test   # once
TEST_DATABASE_URL=postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm_test \
  PYTHONPATH=. ../.venv/bin/pytest
```

Without `TEST_DATABASE_URL` the tests are skipped.

## Organizations

An organization represents an investor, search fund, operating company, holding
company, advisor, lender, or broker. Searchers and operators are people, tracked through
their lifecycle history (see [data-model.md](data-model.md)).

Creating an organization with `organization_type: "search_fund"` also creates its
search-fund details row, so every search fund appears under `/api/search-funds`.
`industry` is a plain string in the API; it is stored once in a shared list, so "Healthcare"
and "healthcare" are the same industry.

Supported `organization_type` values:

```text
investor
search_fund
operating_company
holding_company
advisor
lender
brokerage
other
```

### Create an organization

```http
POST /api/organizations
Content-Type: application/json
```

```json
{
  "name": "Endurance",
  "organization_type": "investor",
  "industry": "Private equity"
}
```

Optional fields:

```json
{
  "parent_organization_id": "PARENT_ORGANIZATION_ID",
  "website": "https://example.com",
  "industry": "Technology",
  "headquarters": "New York, NY"
}
```

The parent organization must exist (`404` if not). A search fund is the parent of its
operating company, and the rules below apply on create and on update:

| Situation | Response |
| --- | --- |
| Parent already has a different operating company | `409` |
| Organization is its own parent, or the change would create a loop | `422` |

Successful response: `201 Created` with the created organization.

### List organizations

```http
GET /api/organizations
```

Optional filter:

```http
GET /api/organizations?organization_type=investor
```

Organizations are returned alphabetically by name.

### Read one organization

```http
GET /api/organizations/{organization_id}
```

### Update an organization

```http
PATCH /api/organizations/{organization_id}
Content-Type: application/json
```

Only supplied fields are changed:

```json
{
  "industry": "Business services",
  "status": "active"
}
```

### Delete an organization

```http
DELETE /api/organizations/{organization_id}
```

Successful response: `204 No Content`.

If people's stage history, affiliations, investments, ownership stakes or deals still point
at the organization, it is **not** deleted and the response is `409` with the reason. Its
children (for example a fund's operating company) are kept and unlinked. Search-fund
details go with the fund.

## People

People are first-class records. Organization affiliations remain normalized in
`organization_roles`, so one person can hold multiple roles across organizations.

### Create a person

```http
POST /api/people
Content-Type: application/json
```

```json
{
  "first_name": "Sarah",
  "last_name": "Chen",
  "email": "schen@example.com",
  "linkedin_url": "https://www.linkedin.com/in/sarah-chen",
  "mba_school": "Stanford GSB",
  "undergrad_school": "Princeton University",
  "graduation_year": 2020,
  "lead_source": "Referral",
  "leads": ["Alex Vance", "Claire Sterling"],
  "country": "United States",
  "lifecycle": {"stage": "searcher", "organization_id": "SEARCH_FUND_ID"}
}
```

These fields are flat in the API but stored in shared and child tables. Schools, lead
sources and industries match by name ignoring case and spaces. `leads` must be
people on the roster (`GET /api/team-members`); an unknown name returns `422` and nothing is
created. `graduation_year` is the MBA graduation year.

`lifecycle` says where the person enters the ETA lifecycle. It defaults to
`{"stage": "prospect"}`.

| `stage` | `organization_id` | Other fields |
| --- | --- | --- |
| `prospect` | must be omitted | `prospect_score` 0-5, optional |
| `searcher` | required, a `search_fund` | |
| `operator` | required, an `operating_company` | `search_fund_id`, optional: the search that acquired it |
| `exited_operator` | required, the `operating_company` they exited | `search_fund_id`, optional |

`started_on` (a date) is optional for every stage. A missing or wrong-type
organization returns `422`. See [data-model.md](data-model.md#the-people-domain) for
how this becomes history rows.

`roles` is for affiliations outside the lifecycle: `investor`, `advisor`, `board_member`,
`broker`, `lender`, `other`. `searcher` and `operator` are rejected there with `422`; use
`lifecycle`.

When an operator is created with a `search_fund_id`, their operating company is linked to
that fund automatically. If the company already belongs to another parent, or the fund
already has a different company, the request returns `409` and nothing is created.

```json
"roles": [{"organization_id": "ORGANIZATION_ID", "role_type": "advisor", "title": "Board advisor"}]
```

Every person in a response carries `lifecycle_stage` and `prospect_score` from their
current stage, `last_contact_at` (the latest interaction, or `null`), and `lifecycle`, their
full history oldest first:

```json
"lifecycle": [
  {"sequence": 1, "stage": "prospect", "organization_name": null, "prospect_score": 5,
   "started_on": null, "ended_on": "2024-01-15", "is_current": false, "note": null, ...},
  {"sequence": 2, "stage": "searcher", "organization_name": "Summit Search",
   "prospect_score": null, "started_on": "2024-01-15", "ended_on": null,
   "is_current": true, "note": null, ...}
]
```

### List people

```http
GET /api/people?page=1&page_size=25&q=sarah&lifecycle_stage=searcher&role_type=advisor&sort=newest
```

The response contains `items`, `total`, `lifecycle_counts`, `page`, `page_size`,
and `has_next`. `lifecycle_counts` contains counts for each lifecycle stage
matching the current search query, independent of the selected lifecycle filter,
so the People tabs can display comparable totals.
`q` searches name, email, MBA school, and country.
The `sort` parameter accepts `newest` (default), `oldest`, and `<column>_asc` /
`<column>_desc` for `name`, `email`, `country`, `prospect_score` and `lifecycle_stage`.

### Read, update, and delete a person

```http
GET /api/people/{person_id}
PATCH /api/people/{person_id}
DELETE /api/people/{person_id}
```

Deleting an individual person also removes their organization roles, lifecycle history,
education, leads, jobs and interactions. The shared lists (schools, lead sources) and the
team roster are not touched.

A person with no leads reports `"leads": null` (not `[]`), which the UI shows as "Not on file".

PATCH is partial. For example:

```json
{
  "linkedin_url": "https://www.linkedin.com/in/sarah-chen-updated",
  "prospect_score": 4
}
```

`mba_school` can also be updated (send `null` to clear it).

`prospect_score` updates the current prospect stage; sending a non-null score for
someone who is not a prospect returns `409`. PATCH cannot change the stage. Use a
transition.

### Delete multiple people

```http
DELETE /api/people/bulk
Content-Type: application/json
```

```json
{"person_ids": ["PERSON_ID_1", "PERSON_ID_2"]}
```

The operation deletes the selected people and everything attached to them in one
database transaction and returns the number deleted:

```json
{"deleted_count": 2}
```

The request accepts between 1 and 100 IDs. Unknown IDs are ignored; the
response reports only records that existed and were deleted.

### Add leads to multiple people

```http
PATCH /api/people/bulk
Content-Type: application/json
```

```json
{"person_ids": ["PERSON_ID_1", "PERSON_ID_2"], "add_leads": ["Alex Vance"]}
```

Adds the named team members as leads on every listed person and returns the number updated:

```json
{"updated_count": 2}
```

Leads a person already has are kept, and naming one again changes nothing, so this never removes
a lead. It is all or nothing: an ID that does not exist returns `404`, and a name that is not a
team member returns `422` naming it, in both cases without changing any person. The request
accepts between 1 and 100 IDs and at least one lead name.

### Set the lead source of multiple people

```http
PATCH /api/people/bulk/lead-source
Content-Type: application/json
```

```json
{"person_ids": ["PERSON_ID_1", "PERSON_ID_2"], "lead_source": "Partner Referral"}
```

Replaces the lead source of every listed person and returns `{"updated_count": 2}`. A blank or
`null` `lead_source` clears it. A lead source that does not exist yet is created. It is all or
nothing: an ID that does not exist returns `404` without changing any person. The request accepts
between 1 and 100 IDs.

## Lifecycle transitions

A stage change closes the person's current stage and opens the next one in a single
transaction, so history is never lost or out of sync.

### Change stage

```http
POST /api/people/{person_id}/lifecycle/transitions
Content-Type: application/json
```

```json
{
  "stage": "operator",
  "organization_id": "OPERATING_COMPANY_ID",
  "effective_on": "2026-03-01",
  "note": "Closed acquisition of ABC Fire"
}
```

`effective_on` is the real-world date (defaults to today, UTC; the UI sends the
user's local date). The previous stage gets it as `ended_on`, and the new stage as
`started_on`. Returns `201` with the updated person.

| Current stage | Allowed `stage` |
| --- | --- |
| prospect | searcher, operator |
| searcher | operator, prospect |
| operator | exited_operator |
| exited_operator | searcher, operator |

A searcher moving to operator also links the new operating company to the search fund of
their current searcher period. Undoing that move removes the link.

Errors: `409` for a move not in the table or to the current stage, or a company/fund link
that conflicts with an existing one; `422` for a missing or wrong-type organization, a
`prospect_score` on a non-prospect, or an `effective_on` earlier than the current stage's
start.

### Undo the last change

```http
POST /api/people/{person_id}/lifecycle/undo
```

Deletes the current stage and reopens the previous one. Use it to correct a mistake,
not to record events. Returns `409` if there is only one stage.

### Read history

```http
GET /api/people/{person_id}/lifecycle
```

Returns the periods, oldest first.

## Search funds

A search fund is one record in the API: creating one writes both its organization row and
its search-fund details. Every route is keyed by the fund's **organization id**.

```http
POST   /api/search-funds
GET    /api/search-funds?phase=&search_type=
GET    /api/search-funds/{organization_id}
PATCH  /api/search-funds/{organization_id}
DELETE /api/search-funds/{organization_id}
DELETE /api/search-funds/bulk
```

```json
{
  "name": "Summit Search Partners",
  "search_type": "traditional",
  "phase": "searching",
  "search_start_date": "2026-01-15",
  "gap_search_fund": false,
  "commitment_status": "qualified",
  "target_industries": ["Healthcare", "Business services"],
  "target_geographies": ["Texas", "Southeast"],
  "target_revenue_min": "1000000",
  "target_ebitda_max": "500000"
}
```

Only `name` is required. `search_type` is `traditional` or `self_funded` and may be left
unset. `commitment_status` is Endurance's own status toward the fund: `qualified`,
`accepted`, `committed`, `invested`, `passed` or `rejected`. `phase` defaults to
`pre_search`.

Each fund in a response also carries:

| Field | Meaning |
| --- | --- |
| `operating_company_id`, `operating_company_name` | the fund's one child company, or `null` |
| `searchers` | people who are, or ever were, searchers at the fund |
| `investors` | names of organizations with an investment in the fund (empty until investments are recorded) |
| `target_*` | what the fund is looking to buy |

### Attach or detach the operating company

Include `operating_company_id` in a `PATCH` to attach or replace the child, send `null` to
detach it, or omit the key to leave it alone:

```json
{"operating_company_id": "OPERATING_COMPANY_ID"}
```

The company must exist and be an `operating_company` (`422`), and it must not already belong
to another parent (`409`). The link is stored as the company's `parent_organization_id`.

Target lists are replaced as a whole when sent (`[]` or `null` clears them).

### Delete

`DELETE /api/search-funds/{id}` and `DELETE /api/search-funds/bulk` (body:
`{"organization_ids": [...]}`, 1 to 100) delete the fund. If people or other records still
point at a fund, nothing is deleted and the response is `409` naming the fund; a bulk delete
is all-or-nothing. A fund's operating company is kept and unlinked. Ids that are not search
funds are ignored.

## Operating companies

An operating company is an organization of type `operating_company`; every route below is keyed
by its **organization id**. Errors from the lifecycle rules carry a plain-language `detail` that
names the company. Bulk routes take `organization_ids` (1 to 100) and are **all or nothing**: if
any company is refused, the transaction is rolled back and nothing changes. When more than one
company is selected, the error names the one that stopped the batch. An unknown id is a `404`.

```http
GET    /api/operating-companies
GET    /api/operating-companies/sectors
POST   /api/operating-companies
PATCH  /api/operating-companies/{organization_id}/acquisition
DELETE /api/operating-companies/{organization_id}/acquisition
POST   /api/operating-companies/{organization_id}/exit
PATCH  /api/operating-companies/{organization_id}/exit
POST   /api/operating-companies/{organization_id}/reactivate
GET    /api/operating-companies/{organization_id}/operators
POST   /api/operating-companies/{organization_id}/operators
PATCH  /api/operating-companies/{organization_id}/operator-periods/{period_id}
GET    /api/operating-companies/{organization_id}/timeline
GET    /api/operating-companies/{organization_id}/opportunities
POST   /api/operating-companies/bulk-exit
POST   /api/operating-companies/bulk-reactivate
PATCH  /api/operating-companies/bulk
DELETE /api/operating-companies/bulk
```

### Exit and reactivate

A company's status is changed only through these events, never by editing it, so its history
and its operators and board seats stay consistent. (`PATCH /api/organizations/{id}` answers
`409` if it is asked to move an operating company to or from `exited`.)

`POST .../exit` marks the company exited:

```json
{"exited_on": "2026-03-01", "end_operators": true, "end_board_seats": true}
```

`exited_on` may be `null` when the date is not known (it can be filled in later with
`PATCH .../exit`). `end_operators` moves the current operators to Former Operator;
`end_board_seats` closes the open board seats and needs a date. A date in the future, before the
acquisition, or before a seat started is `422`; a company that has already exited is `409`.

`POST .../reactivate` puts an exited company back to Active and clears the exit date. The body
is optional:

```json
{"restore_roles": true}
```

With `restore_roles`, what the exit itself ended is reversed: operators who left with the company
go back to Operator (the exit is removed from their history with the usual correction record)
and board seats that ended on the exit date reopen. People who had already left on their own, or
have since moved on, are left as they are. Without it, ended roles keep their history. A company
that has not exited is `409`.

### Bulk routes

| Route | Body | Result |
| --- | --- | --- |
| `POST /bulk-exit` | the exit body above plus `organization_ids` | `{"updated_count": n}` |
| `POST /bulk-reactivate` | the reactivate body above plus `organization_ids` | `{"updated_count": n}` |
| `PATCH /bulk` | `{"organization_ids": [...], "sector": "Healthcare"}` (`null` clears it) | `{"updated_count": n}` |
| `DELETE /bulk` | `{"organization_ids": [...]}` | `{"deleted_count": n}` |

`bulk-exit` refuses the whole selection if any company has already exited or any date is
invalid; `bulk-reactivate` refuses it if any company has not exited. `PATCH /bulk` validates the
sector against `GET /operating-companies/sectors` (`422`). `DELETE /bulk` deletes nothing and
answers `409` if any company is still referenced by people, investments, roles or ownership; ids
that are not operating companies are ignored.

## Team members

```http
GET /api/team-members
```

The current workspace's roster (active members, alphabetical). It is the list of valid values for
`leads`. Everyone who signs in has an entry (see `GET /api/me`).

## Workspace

```http
GET /api/workspace
```

The workspace the request acts in: `{ "id", "name", "slug" }`. The frontend reads it once to put the
customer's name in the top bar and in labels such as "{name} Backed". Read-only; the workspace is
chosen by the sign-in, never by the client.

```http
GET  /api/me
GET  /api/workspace/members
POST /api/workspace/invitations
```

`/api/me` is the signed-in person: `{ "name", "email", "team_member_id", "team_member_name",
"is_admin" }`. `/api/workspace/members` lists everyone who has signed in to this workspace.
`POST /api/workspace/invitations` (admins only, otherwise `403`) emails an invitation to join
this workspace through WorkOS:

```json
{"email": "new.hire@example.com", "role": "member"}
```

`role` is `member` (the default) or `admin`. A malformed email is `422`; WorkOS being unreachable
is `502`.

## Interactions

Emails, calls, meetings and notes logged against a person.

```http
GET    /api/people/{person_id}/interactions
POST   /api/people/{person_id}/interactions
DELETE /api/interactions/{interaction_id}
```

```json
{
  "interaction_type": "meeting",
  "summary": "Coffee at the ETA conference",
  "occurred_at": "2026-03-05T18:30:00Z",
  "organization_ids": ["OPTIONAL_FUND_OR_COMPANY_ID"]
}
```

`interaction_type` is `email`, `call`, `meeting`, `note` or `other`. `occurred_at` defaults
to now. The list is newest first. It is logged by the signed-in person's team member. An unknown
organization returns `422`; an unknown person returns `404`.

A person's `last_contact_at` is the latest `occurred_at`, calculated each time and never
stored, so deleting an interaction moves it back.

## Employment history

Jobs a person held outside the ETA lifecycle.

```http
GET    /api/people/{person_id}/employment
POST   /api/people/{person_id}/employment
DELETE /api/employment/{employment_id}
```

```json
{"employer_name": "Bain & Company", "title": "Consultant", "starts_on": "2014-07-01", "ends_on": "2018-06-30"}
```

Give `employer_name`, an `organization_id`, or both (the organization's name is used if no
name is given). A job needs an employer, and `ends_on` cannot be before `starts_on`
(`422`). The list is newest first.

## ETA example workflow

Create these records in order:

```text
1. Create Endurance as an investor organization
2. Create ABC Search Fund with POST /api/search-funds
3. Create Apple as an operating_company organization
4. Create a person with `lifecycle: {"stage": "searcher", "organization_id": <ABC Search Fund>}`,
   then transition them to `operator` at Apple: Apple is linked under ABC Search Fund
5. Log their calls and meetings with POST /api/people/{id}/interactions
6. Later: investments and opportunities have tables but no API routes yet
```

## Postman

Use the Postman Desktop Agent, not Cloud Agent, because Cloud Agent cannot reach
`localhost`.

Every `/api` request needs a signed-in session. The simplest way is to go through the frontend,
which adds the access token: sign in at `http://localhost:3000`, then copy the `wos-session`
cookie into Postman's cookie jar for `localhost:3000` and create a Postman environment:

```text
base_url = http://localhost:3000
```

Requests can then use:

```text
{{base_url}}/api/organizations
```

The health check is on the API itself: `http://localhost:8000/health`.

For organization filtering, use the **Params** tab for `organization_type`:

| Key | Value |
| --- | --- |
| organization_type | `investor` |

For `POST` and `PATCH` requests, use **Body -> raw -> JSON**.

A successful `POST` returns `201 Created` and commits the row to PostgreSQL.

## TablePlus

Connect TablePlus to the Docker database with:

```text
Host:     127.0.0.1
Port:     5432
Database: crm
User:     crm
Password: crm-local-password
```

Run queries against the `public` schema:

```sql
SELECT *
FROM public.organizations
ORDER BY created_at DESC;
```

Refresh the table or rerun the query after sending a Postman request. To verify
TablePlus is connected to the same database as the API, run:

```sql
SELECT
  current_database(),
  current_user,
  inet_server_addr(),
  inet_server_port();
```

## Troubleshooting

### `Address already in use`

Another process is using port 8000. Check it:

```bash
lsof -nP -iTCP:8000 -sTCP:LISTEN
```

Stop the displayed process, or use another port:

```bash
../.venv/bin/uvicorn app.main:app --reload --port 8001
```

### `role "crm" does not exist`

The API is probably connecting to a different PostgreSQL server. The project
expects the Docker PostgreSQL server on port 5432. Check for a Homebrew server:

```bash
brew services list | grep -i postgres
```

If `postgresql@18` is running, stop it so Docker owns port 5432:

```bash
brew services stop postgresql@18
docker compose -f infrastructure/compose.yml up -d postgres
```

Verify the Docker role:

```bash
docker exec infrastructure-postgres-1 \
  psql -U crm -d crm -c '\conninfo'
```

### TablePlus shows no rows

Confirm that the POST returned `201 Created`, query the correct table, and refresh
TablePlus. You can compare directly with Docker:

```bash
docker exec infrastructure-postgres-1 \
  psql -U crm -d crm \
  -c 'SELECT * FROM public.organizations ORDER BY created_at DESC;'
```

## Database behavior

The schema is owned by Alembic. The API does **not** create tables on startup, so run
`alembic upgrade head` (see [Database migrations](#database-migrations)) before starting it,
and again after pulling changes that add migrations.

### Reset local data

The local database is disposable. To start from a clean schema:

```bash
docker compose -f infrastructure/compose.yml down -v
docker compose -f infrastructure/compose.yml up -d postgres
cd backend && PYTHONPATH=. ../.venv/bin/alembic upgrade head
```

This deletes only the local Docker database volume.
