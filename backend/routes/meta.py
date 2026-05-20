"""Health-check endpoint."""
from fastapi import APIRouter

router = APIRouter()


@router.get("/")
async def root():
    return {"status": "ok", "service": "gastos-api"}
