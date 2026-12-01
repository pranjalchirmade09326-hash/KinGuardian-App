"""API v1 router aggregation."""

from fastapi import APIRouter

from src.routes.ai import ai_router
from src.routes.alerts import alerts_router
from src.routes.auth import auth_router
from src.routes.care import care_router
from src.routes.contacts import contacts_router
from src.routes.documents import documents_router
from src.routes.fhir import fhir_router
from src.routes.iot import iot_router
from src.routes.users import users_router

api_v1_router = APIRouter(prefix="/api/v1")

api_v1_router.include_router(auth_router, prefix="/auth")
api_v1_router.include_router(users_router, prefix="/users")
api_v1_router.include_router(contacts_router, prefix="/contacts")
api_v1_router.include_router(alerts_router, prefix="/alerts")
api_v1_router.include_router(ai_router, prefix="/ai")
api_v1_router.include_router(fhir_router, prefix="/fhir")
api_v1_router.include_router(documents_router, prefix="/documents")
api_v1_router.include_router(iot_router, prefix="/iot")
api_v1_router.include_router(care_router)
