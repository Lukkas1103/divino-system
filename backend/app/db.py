from collections.abc import Iterator
from contextlib import asynccontextmanager, contextmanager
import ssl
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

from fastapi import HTTPException, Request

try:
    from pg8000 import dbapi
except ImportError:  # pragma: no cover
    dbapi = None

from app.config import get_settings
from app.errors import database_exception_to_http

Connection = Any


@asynccontextmanager
async def lifespan(app):
    settings = get_settings()
    if settings.database_url is None:
        app.state.db_pool = None
        yield
        return

    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool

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


def _connect_local(database_url: str):
    if dbapi is None:
        from psycopg import connect
        from psycopg.rows import dict_row

        return connect(database_url, row_factory=dict_row, connect_timeout=10)

    parsed = urlsplit(database_url)
    if parsed.scheme not in {"postgres", "postgresql"}:
        raise ValueError("DATABASE_URL deve usar postgres:// ou postgresql://")
    query = parse_qs(parsed.query)
    sslmode = query.get("sslmode", ["prefer"])[0].lower()
    ssl_context = False if sslmode == "disable" else ssl.create_default_context()
    return dbapi.connect(
        host=parsed.hostname,
        port=parsed.port or 5432,
        user=unquote(parsed.username or ""),
        password=unquote(parsed.password or ""),
        database=unquote(parsed.path.lstrip("/")),
        ssl_context=ssl_context,
        timeout=10,
    )


def _connect_worker(request: Request):
    try:
        hyperdrive = request.scope["env"].HYPERDRIVE
    except (KeyError, AttributeError, TypeError):
        raise HTTPException(
            status_code=503, detail="Conexão com banco não configurada"
        ) from None

    return dbapi.connect(
        host=hyperdrive.host,
        port=int(hyperdrive.port),
        user=hyperdrive.user,
        password=hyperdrive.password,
        database=hyperdrive.database,
        ssl_context=False,
        timeout=10,
    )


@contextmanager
def database_connection(request: Request) -> Iterator[Connection]:
    pool = getattr(request.app.state, "db_pool", None)
    if pool is not None:
        try:
            with pool.connection(timeout=10) as conn:
                yield conn
        except Exception as exc:
            translated = database_exception_to_http(exc)
            if translated is not None:
                raise translated from None
            raise
        return

    settings = get_settings()
    try:
        connection = (
            _connect_local(settings.database_url.get_secret_value())
            if settings.database_url is not None
            else _connect_worker(request)
        )
    except Exception as exc:
        translated = database_exception_to_http(exc)
        if translated is not None:
            raise translated from None
        if isinstance(exc, (ValueError, TypeError)):
            raise HTTPException(
                status_code=503, detail="Conexão com banco indisponível"
            ) from None
        raise

    try:
        yield connection
    except Exception as exc:
        try:
            connection.rollback()
        except Exception:
            pass
        translated = database_exception_to_http(exc)
        if translated is not None:
            raise translated from None
        raise
    else:
        try:
            connection.commit()
        except Exception as exc:
            translated = database_exception_to_http(exc)
            if translated is not None:
                raise translated from None
            raise
    finally:
        connection.close()


def get_conn(request: Request) -> Iterator[Connection]:
    with database_connection(request) as conn:
        yield conn


def row_to_dict(cursor, row) -> dict | None:
    if row is None:
        return None
    if isinstance(row, dict):
        return row
    columns = [column[0] for column in (cursor.description or ())]
    return dict(zip(columns, row))


def fetch_one(conn: Connection, query: str, params: tuple = ()) -> dict | None:
    cur = conn.cursor()
    try:
        cur.execute(query, params)
        return row_to_dict(cur, cur.fetchone())
    finally:
        cur.close()


def fetch_all(conn: Connection, query: str, params: tuple = ()) -> list[dict]:
    cur = conn.cursor()
    try:
        cur.execute(query, params)
        return [row_to_dict(cur, row) for row in cur.fetchall()]
    finally:
        cur.close()
