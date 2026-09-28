from fastapi import HTTPException

from app.services.organizations import OrganizationRuleError


def organization_http_error(error: OrganizationRuleError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.message)
