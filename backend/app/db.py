from collections.abc import Iterator
from contextlib import asynccontextmanager

from fastapi import HTTPException, Request
from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import get_settings


@asynccontextmanager
async def lifespan(app):
    settings = get_settings()
    if settings.database_url is None:
        app.state.db_pool = None
        yield
        return
    pool = ConnectionPool(
        conninfo=settings.database_url.get_secret_value(),
        min_size=0,
        max_size=5,
        open=False,
        kwargs={"row_factory": dict_row},
    )
    pool.open()
    app.state.db_pool = pool
    try:
        yield
    finally:
        pool.close()


def get_conn(request: Request) -> Iterator[Connection]:
    # psycopg commits on normal exit and rolls back if an endpoint raises.
    if request.app.state.db_pool is None:
        raise HTTPException(status_code=503, detail="Conexão com banco não configurada")
    with request.app.state.db_pool.connection(timeout=10) as conn:
        yield conn


def fetch_one(conn: Connection, query: str, params: tuple = ()) -> dict | None:
    with conn.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchone()


def fetch_all(conn: Connection, query: str, params: tuple = ()) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchall()
