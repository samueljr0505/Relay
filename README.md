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
npm run dev
```

Start local infrastructure from the repository root:

```bash
docker compose -f infrastructure/compose.yml --env-file .env up -d
```

The frontend will be available at `http://localhost:3000`. The planned backend URL is
`http://localhost:8000`; application code and routes will be added next.