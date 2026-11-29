import json
import logging

from app.config import get_settings
from app.main import app
from workers import asgi

logger = logging.getLogger("frangueira.worker")


async def safe_app(scope, receive, send):
    if scope["type"] != "http":
        await app(scope, receive, send)
        return

    response_started = False

    async def tracked_send(message):
        nonlocal response_started
        if message["type"] == "http.response.start":
            response_started = True
        await send(message)

    try:
        await app(scope, receive, tracked_send)
    except Exception:
        logger.exception("Unhandled exception in ASGI app")
        if response_started:
            raise
        origin = ""
        for key, value in scope.get("headers", ()):
            if key.lower() == b"origin":
                origin = value.decode("latin1")
                break
        headers = [
            (b"content-type", b"application/json"),
            (b"vary", b"Origin"),
        ]
        if origin and origin in get_settings().allowed_origins:
            headers.append((b"access-control-allow-origin", origin.encode("latin1")))
        body = json.dumps({"detail": "Erro interno no servidor"}).encode("utf-8")
        await send({"type": "http.response.start", "status": 500, "headers": headers})
        await send({"type": "http.response.body", "body": body})


Default = asgi.entrypoint(safe_app)
