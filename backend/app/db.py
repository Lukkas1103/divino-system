from collections.abc import Iterator
from contextlib import asynccontextmanager, contextmanager

import psycopg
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


@contextmanager
def database_connection(request: Request) -> Iterator[Connection]:
    pool = getattr(request.app.state, "db_pool", None)
    if pool is not None:
        with pool.connection(timeout=10) as conn:
            yield conn
        return

    try:
        hyperdrive = request.scope["env"].HYPERDRIVE
        connection = psycopg.connect(
            host=hyperdrive.host,
            port=int(hyperdrive.port),
            user=hyperdrive.user,
            password=hyperdrive.password,
            dbname=hyperdrive.database,
            sslmode="disable",
            row_factory=dict_row,
        )
    except (KeyError, AttributeError, TypeError, ValueError):
        raise HTTPException(
            status_code=503, detail="Conexão com banco não configurada"
        ) from None

    with connection as conn:
        yield conn


def get_conn(request: Request) -> Iterator[Connection]:
    # psycopg commits on normal exit and rolls back if an endpoint raises.
    with database_connection(request) as conn:
        yield conn


def fetch_one(conn: Connection, query: str, params: tuple = ()) -> dict | None:
    with conn.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchone()


def fetch_all(conn: Connection, query: str, params: tuple = ()) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(query, params)
        return cur.fetchall()
