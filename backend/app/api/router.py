from fastapi import APIRouter, Depends

from app.api.routes.education import router as education_router
from app.api.routes.employment import router as employment_router
from app.api.routes.interactions import router as interactions_router
from app.api.routes.investments import router as investments_router
from app.api.routes.lifecycle import router as lifecycle_router
from app.api.routes.organizations import router as organizations_router
from app.api.routes.operating_companies import router as operating_companies_router
from app.api.routes.opportunities import router as opportunities_router
from app.api.routes.ownership import router as ownership_router
from app.api.routes.people import router as people_router
from app.api.routes.search_funds import router as search_funds_router
from app.api.routes.team_members import router as team_members_router
from app.api.routes.workspace import router as workspace_router
from app.auth.principal import current_principal

# The CRM is private: every route requires sign-in, including ones that read no customer data.
# Routes that use the database get the same (per-request, cached) sign-in through get_db_session.
api_router = APIRouter(prefix="/api", dependencies=[Depends(current_principal)])
api_router.include_router(organizations_router)
api_router.include_router(people_router)
api_router.include_router(lifecycle_router)
api_router.include_router(search_funds_router)
api_router.include_router(team_members_router)
api_router.include_router(interactions_router)
api_router.include_router(employment_router)
api_router.include_router(education_router)
api_router.include_router(ownership_router)
api_router.include_router(investments_router)
api_router.include_router(opportunities_router)
api_router.include_router(operating_companies_router)
api_router.include_router(workspace_router)

__all__ = ["api_router"]
