from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.router import api_router
from app.auth.principal import verify_sign_in_configured
from app.core.config import settings
from app.db.session import engine, verify_role_is_confined


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Schema is owned by Alembic: run `alembic upgrade head` before starting.
    # create_all() used to run here, but it only ever creates missing *tables*,
    # never missing columns, so model changes silently skipped existing databases.
    async with engine.connect() as connection:
        # Fail fast rather than serve requests on a login that sees every workspace.
        await verify_role_is_confined(connection)
    # ...or with no way to check who is signed in.
    verify_sign_in_configured()
    yield
    await engine.dispose()


app = FastAPI(title="ETA CRM API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(api_router)


@app.get("/health", tags=["system"])
async def health() -> dict[str, str]:
    async with engine.connect() as connection:
        await connection.execute(text("SELECT 1"))
    return {"status": "ok"}
