from fastapi import APIRouter

from app.api.routes.organizations import router as organizations_router


api_router = APIRouter(prefix="/api/v1")
api_router.include_router(organizations_router)

__all__ = ["api_router"]