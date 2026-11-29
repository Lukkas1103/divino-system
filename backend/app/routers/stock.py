from uuid import UUID

from fastapi import APIRouter, Depends, Query
from psycopg import Connection

from app.common import as_json, require_row
from app.db import fetch_all, fetch_one, get_conn
from app.schemas import MovementCreate, Place

router = APIRouter(prefix="/estoque", tags=["estoque"])


@router.get("")
def list_stock(
    produto_id: UUID | None = None,
    local: Place | None = None,
    conn: Connection = Depends(get_conn),
):
    rows = fetch_all(
        conn,
        """SELECT * FROM public.disponibilidade_estoque
        WHERE (%s::uuid IS NULL OR produto_id = %s)
          AND (%s::text IS NULL OR local = %s)
        ORDER BY nome, local""",
        (produto_id, produto_id, local, local),
    )
    return as_json(rows)


@router.get("/movimentacoes")
def list_movements(
    produto_id: UUID | None = None,
    limit: int = Query(100, ge=1, le=200),
    conn: Connection = Depends(get_conn),
):
    rows = fetch_all(
        conn,
        """SELECT * FROM public.movimentacoes_estoque
        WHERE (%s::uuid IS NULL OR produto_id = %s)
        ORDER BY criado_em DESC, id DESC LIMIT %s""",
        (produto_id, produto_id, limit),
    )
    return as_json(rows)


@router.post("/movimentacoes", status_code=201)
def move_stock(payload: MovementCreate, conn: Connection = Depends(get_conn)):
    result = fetch_one(
        conn,
        """SELECT public.movimentar_estoque(%s, %s, %s, %s, %s, %s) AS id""",
        (
            payload.produto_id,
            payload.origem,
            payload.destino,
            payload.quantidade,
            payload.tipo,
            payload.motivo.strip() if payload.motivo else None,
        ),
    )
    row = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.movimentacoes_estoque WHERE id = %s",
            (result["id"],),
        ),
        "Movimentação",
    )
    return as_json(row)
