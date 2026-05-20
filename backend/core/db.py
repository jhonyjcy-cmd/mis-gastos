"""Singleton MongoDB client used everywhere in the backend.

Kept tiny on purpose — any route that needs DB access does:
    from core.db import db
and uses Motor's async API directly. No ORM, no extra layer.
"""
from motor.motor_asyncio import AsyncIOMotorClient

from core.config import DB_NAME, MONGO_URL

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]


def close_client() -> None:
    """Called from FastAPI's shutdown hook to release the Motor client
    cleanly on process exit."""
    client.close()
