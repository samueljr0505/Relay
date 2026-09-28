from fastapi import APIRouter

from app.api.routes.lifecycle import router as lifecycle_router
from app.api.routes.organizations import router as organizations_router
from app.api.routes.people import router as people_router
from app.api.routes.search_funds import router as search_funds_router

api_router = APIRouter(prefix="/api")
api_router.include_router(organizations_router)
api_router.include_router(people_router)
api_router.include_router(lifecycle_router)
api_router.include_router(search_funds_router)

__all__ = ["api_router"]
