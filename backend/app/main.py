from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from app.auth import login, refresh, require_shop
from app.config import get_settings
from app.db import database_connection, lifespan
from app.routers import customers, dashboard, orders, payments, products, stock

app = FastAPI(title="Frangueira API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/health", tags=["sistema"])
def health(request: Request):
    try:
        with database_connection(request) as conn:
            cur = conn.cursor()
            try:
                cur.execute("SELECT 1")
            finally:
                cur.close()
    except Exception:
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
