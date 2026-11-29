import asyncio

from app.main import app
from workers import asgi

_request_lock = asyncio.Lock()


async def serialized_app(scope, receive, send):
    if scope["type"] != "http":
        await app(scope, receive, send)
        return
    async with _request_lock:
        await app(scope, receive, send)


Default = asgi.entrypoint(serialized_app)
