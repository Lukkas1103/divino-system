from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg import Connection

from app.common import as_json, require_row, update_fields
from app.db import fetch_all, fetch_one, get_conn
from app.schemas import ProductCreate, ProductPatch

router = APIRouter(prefix="/produtos", tags=["produtos"])


@router.get("")
def list_products(
    ativo: bool | None = None,
    limit: int = Query(100, ge=1, le=200),
    conn: Connection = Depends(get_conn),
):
    rows = fetch_all(
        conn,
        "SELECT * FROM public.produtos WHERE (%s::boolean IS NULL OR ativo = %s) ORDER BY nome, id LIMIT %s",
        (ativo, ativo, limit),
    )
    return as_json(rows)


@router.post("", status_code=201)
def create_product(payload: ProductCreate, conn: Connection = Depends(get_conn)):
    row = fetch_one(
        conn,
        """INSERT INTO public.produtos (nome, descricao, preco, tipo_estoque, ativo)
        VALUES (%s, %s, %s, %s, %s) RETURNING *""",
        (
            payload.nome,
            payload.descricao,
            payload.preco,
            payload.tipo_estoque,
            payload.ativo,
        ),
    )
    return as_json(row)


@router.get("/{product_id}")
def get_product(product_id: UUID, conn: Connection = Depends(get_conn)):
    return as_json(
        require_row(
            fetch_one(conn, "SELECT * FROM public.produtos WHERE id = %s", (product_id,)),
            "Produto",
        )
    )


@router.patch("/{product_id}")
def patch_product(product_id: UUID, payload: ProductPatch, conn: Connection = Depends(get_conn)):
    current = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.produtos WHERE id = %s FOR UPDATE",
            (product_id,),
        ),
        "Produto",
    )
    values = payload.model_dump(exclude_unset=True)
    for required in ("nome", "preco", "tipo_estoque", "ativo"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} não pode ser nulo")
    if "tipo_estoque" in values and values["tipo_estoque"] != current["tipo_estoque"]:
        used = fetch_one(
            conn,
            """SELECT EXISTS(SELECT 1 FROM public.estoque WHERE produto_id = %s)
                OR EXISTS(SELECT 1 FROM public.itens_pedido WHERE produto_id = %s) AS usado""",
            (product_id, product_id),
        )["usado"]
        if used:
            raise HTTPException(
                status_code=409,
                detail="Tipo de estoque não pode mudar após uso do produto",
            )
    return as_json(update_fields(conn, "produtos", product_id, values))
