# ETA CRM API

This document describes the prototype API and the local development workflow.

## Architecture

```text
Postman or frontend
        |
        | HTTP
        v
FastAPI application (Uvicorn, port 8000)
        |
        | SQLAlchemy async engine
        v
PostgreSQL in Docker (port 5432)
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
DATABASE_URL=postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm \
../.venv/bin/uvicorn app.main:app --reload --port 8000
```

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

## Account scope

The prototype is a single-customer CRM. Endurance uses the product as one CRM
account, so there is no workspace endpoint and users do not send an account ID.
The database will gain authentication and account boundaries later if the
product expands to multiple customers.

## Resource routes

The application API uses resource-oriented paths under `/api`; it does not
expose a placeholder version segment. OpenAPI is available at
`http://localhost:8000/docs`.

Current resources:

```text
/api/organizations
/api/people
```

## Database migrations

The schema is owned by Alembic. Bring a database up to date before starting the API,
from `backend/`:

```bash
PYTHONPATH=. ../.venv/bin/alembic upgrade head
```

The `.sql` files in `backend/migrations/` are superseded history; do not run them.

## Tests

Backend tests run against a real, throwaway Postgres database. They migrate it to head
and truncate every table after each test, so never point them at data you want to keep:

```bash
cd backend
docker exec infrastructure-postgres-1 createdb -U crm crm_test   # once
TEST_DATABASE_URL=postgresql+asyncpg://crm:crm-local-password@localhost:5432/crm_test \
  PYTHONPATH=. ../.venv/bin/pytest
```

Without `TEST_DATABASE_URL` the tests are skipped.

## Organizations

An organization represents an investor, search fund, operating company, holding
company, advisor, lender, or broker. Operators and searchers will be represented
as people with roles in a later API slice.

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

The parent organization must exist in the CRM database.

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
  "country": "United States",
  "lifecycle": {"stage": "searcher", "organization_id": "SEARCH_FUND_ID"}
}
```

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

`roles` is for affiliations outside the lifecycle (investor, advisor, broker,
lender). `searcher` and `operator` are rejected there with `422`; use `lifecycle`.

```json
"roles": [{"organization_id": "ORGANIZATION_ID", "role_type": "advisor", "title": "Board advisor"}]
```

Every person in a response carries `lifecycle_stage` and `prospect_score` from their
current stage, and `lifecycle`, their full history oldest first:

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
`q` searches name, email, MBA school, and country. Results are ordered by last
name and then first name.
The `sort` parameter accepts `newest` or `oldest` and orders by creation time.

### Read, update, and delete a person

```http
GET /api/people/{person_id}
PATCH /api/people/{person_id}
DELETE /api/people/{person_id}
```

Deleting an individual person also removes their organization roles and lifecycle
history.

### Delete multiple people

```http
DELETE /api/people/bulk
Content-Type: application/json
```

```json
{"person_ids": ["PERSON_ID_1", "PERSON_ID_2"]}
```

The operation deletes the selected people and their organization roles in one
database transaction and returns the number deleted:

```json
{"deleted_count": 2}
```

The request accepts between 1 and 100 IDs. Unknown IDs are ignored; the
response reports only records that existed and were deleted.

PATCH is partial. For example:

```json
{
  "linkedin_url": "https://www.linkedin.com/in/sarah-chen-updated",
  "prospect_score": 4
}
```

`prospect_score` updates the current prospect stage; sending a non-null score for
someone who is not a prospect returns `409`. PATCH cannot change the stage. Use a
transition.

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

Errors: `409` for a move not in the table or to the current stage; `422` for a
missing or wrong-type organization, a `prospect_score` on a non-prospect, or an
`effective_on` earlier than the current stage's start.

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

## ETA example workflow

Create these records in order:

```text
1. Create Endurance as an investor organization
2. Create ABC Search Fund as a search_fund organization
3. Create Apple as an operating_company organization
4. Later: create an investment linking Endurance to ABC Search Fund
5. Later: create an opportunity linking ABC Search Fund to Apple
6. Create a person with `lifecycle: {"stage": "searcher", "organization_id": <ABC Search Fund>}`,
   then transition them to `operator` at Apple
```

The current API implements organization and people CRUD. Investments,
opportunities, and dedicated role mutation routes remain the next API slice.

## Postman

Use the Postman Desktop Agent, not Cloud Agent, because Cloud Agent cannot reach
`localhost`.

Create a Postman environment:

```text
base_url = http://localhost:8000
```

Requests can then use:

```text
{{base_url}}/health
{{base_url}}/api/organizations
```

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

## Current database behavior

For this prototype, the FastAPI startup lifecycle runs SQLAlchemy
`Base.metadata.create_all`. This creates missing tables automatically. It is
convenient for local development, but it is not a replacement for Alembic
migrations in production. The next backend infrastructure step is to add an
Alembic migration workflow.

### Reset after removing workspaces

The earlier prototype created workspace columns and tables. Because this is
still disposable local data, reset the Docker database once after switching to
the single-account model:

```bash
docker compose -f infrastructure/compose.yml down -v
docker compose -f infrastructure/compose.yml up -d postgres
```

Then restart FastAPI. This deletes only the local Docker database volume and
allows the current models to create the clean seven-table schema.
