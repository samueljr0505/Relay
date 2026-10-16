# AI CRM

Initial monorepo scaffold for an AI-powered CRM.

## Structure

```text
frontend/          Next.js, React, TypeScript, Tailwind
backend/           FastAPI, SQLAlchemy, API routes, services, AI agents
worker/            Celery background workflows
infrastructure/    PostgreSQL, Redis, and S3-compatible local storage
.venv/             Local Python virtual environment (ignored by git)
```

## Prerequisites

- Node.js 22+
- npm 10+
- Python 3.13+
- Docker Desktop (for local PostgreSQL, Redis, and MinIO)

## Initial setup

The Python virtual environment is already created at `.venv/`.

```bash
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -e ./backend
pip install -e ./worker
cp .env.example .env
```

Install and run the frontend:

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Sign-in is through WorkOS, and both the API and the frontend need its keys before they start:
see [Setting up WorkOS](docs/multi-tenancy.md#setting-up-workos). The CRM is invite-only, so
invite yourself to a workspace with `python -m app.cli invite` (from `backend/`).

Start local infrastructure from the repository root:

```bash
docker compose -f infrastructure/compose.yml --env-file .env up -d
```

The frontend will be available at `http://localhost:3000`. The backend is
available at `http://localhost:8000` when started locally.

See [docs/api.md](docs/api.md) for the complete API workflow, endpoint examples,
Postman instructions, TablePlus database inspection, and troubleshooting.

## Run the prototype API

Start Docker Desktop first, then start PostgreSQL from the repository root:

```bash
docker compose -f infrastructure/compose.yml up -d postgres
```

Bring the database schema up to date (this runs as the schema owner, `crm`):

```bash
cd backend
PYTHONPATH=. ../.venv/bin/alembic upgrade head
```

Start the FastAPI application in a second terminal:

```bash
cd backend
PYTHONPATH=. ../.venv/bin/uvicorn app.main:app --reload --port 8000
```

The API connects as the restricted `crm_app_local` login, not as `crm`, so row-level
security keeps each customer's workspace separate (see
[docs/multi-tenancy.md](docs/multi-tenancy.md)). A new database volume creates that
login automatically; for an existing volume, create it once with the command in `infrastructure/postgres/init/10-app-login.sql`. The API refuses to start as
a superuser or table owner.

The API documentation is available at `http://localhost:8000/docs`.

Create an investor organization:

```bash
curl -X POST http://localhost:8000/api/v1/organizations \
	-H 'Content-Type: application/json' \
	-d '{"name":"Endurance","organization_type":"investor"}'
```

Create a search fund and target company:

```bash
curl -X POST http://localhost:8000/api/v1/organizations \
	-H 'Content-Type: application/json' \
	-d '{"name":"ABC Search Fund","organization_type":"search_fund"}'

curl -X POST http://localhost:8000/api/v1/organizations \
	-H 'Content-Type: application/json' \
	-d '{"name":"Apple","organization_type":"operating_company"}'
```

List organizations:

```bash
curl 'http://localhost:8000/api/v1/organizations'
```