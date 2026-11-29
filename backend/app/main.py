from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from psycopg import Error
from psycopg_pool import PoolTimeout

from app.auth import login, refresh, require_shop
from app.config import get_settings
from app.db import lifespan
from app.errors import pool_error_handler, postgres_error_handler
from app.routers import customers, dashboard, orders, payments, products, stock

app = FastAPI(title="Frangueira API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
app.add_exception_handler(Error, postgres_error_handler)
app.add_exception_handler(PoolTimeout, pool_error_handler)


@app.get("/health", tags=["sistema"])
def health(request: Request):
    pool = getattr(request.app.state, "db_pool", None)
    if pool is None:
        raise HTTPException(status_code=503, detail="Conexão com banco não configurada")
    try:
        with pool.connection(timeout=5) as conn, conn.cursor() as cur:
            cur.execute("SELECT 1")
    except (Error, PoolTimeout):
        raise HTTPException(status_code=503, detail="Banco de dados indisponível") from None
    return {"api": "ok", "database": "ok"}


app.post("/auth/login", tags=["autenticacao"])(login)
app.post("/auth/refresh", tags=["autenticacao"])(refresh)


@app.get("/auth/me", tags=["autenticacao"])
def auth_me(user_id=Depends(require_shop)):
    return {"id": user_id}


for router in (
    customers.router,
    products.router,
    stock.router,
    orders.router,
    orders.queue_router,
    payments.router,
    dashboard.router,
):
    app.include_router(router, dependencies=[Depends(require_shop)])
