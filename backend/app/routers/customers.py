from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.common import as_json, require_row, update_fields
from app.db import Connection, fetch_all, fetch_one, get_conn
from app.schemas import CustomerCreate, CustomerPatch

router = APIRouter(prefix="/clientes", tags=["clientes"])


@router.get("")
def list_customers(limit: int = Query(100, ge=1, le=200), conn: Connection = Depends(get_conn)):
    rows = fetch_all(
        conn,
        """SELECT c.*,
                  (SELECT p.endereco_entrega
                   FROM public.pedidos p
                   WHERE p.cliente_id = c.id
                     AND p.endereco_entrega IS NOT NULL
                     AND btrim(p.endereco_entrega) <> ''
                   ORDER BY p.criado_em DESC
                   LIMIT 1) AS ultimo_endereco
        FROM public.clientes c
        ORDER BY c.criado_em DESC
        LIMIT %s""",
        (limit,),
    )
    return as_json(rows)


@router.post("", status_code=201)
def create_customer(payload: CustomerCreate, conn: Connection = Depends(get_conn)):
    row = fetch_one(
        conn,
        "INSERT INTO public.clientes (nome, telefone) VALUES (%s, %s) RETURNING *",
        (payload.nome, payload.telefone),
    )
    return as_json(row)


@router.get("/{customer_id}")
def get_customer(customer_id: UUID, conn: Connection = Depends(get_conn)):
    return as_json(
        require_row(
            fetch_one(conn, "SELECT * FROM public.clientes WHERE id = %s", (customer_id,)),
            "Cliente",
        )
    )


@router.patch("/{customer_id}")
def patch_customer(customer_id: UUID, payload: CustomerPatch, conn: Connection = Depends(get_conn)):
    row = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.clientes WHERE id = %s FOR UPDATE",
            (customer_id,),
        ),
        "Cliente",
    )
    values = payload.model_dump(exclude_unset=True)
    if "nome" in values and values["nome"] is None:
        raise HTTPException(status_code=422, detail="Nome não pode ser nulo")
    return as_json(update_fields(conn, "clientes", row["id"], values))
