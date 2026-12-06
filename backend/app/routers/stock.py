from datetime import date, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.common import SAO_PAULO, as_json, require_row
from app.db import Connection, fetch_all, fetch_one, get_conn
from app.schemas import MovementCreate, Place, StockZeroIn

router = APIRouter(prefix="/estoque", tags=["estoque"])
MAX_HISTORY_DAYS = 14


@router.get("")
def list_stock(
    produto_id: UUID | None = None,
    local: Place | None = None,
    conn: Connection = Depends(get_conn),
):
    rows = fetch_all(
        conn,
        """WITH em_loja AS (
            SELECT i.produto_id,
                   CASE WHEN pr.tipo_estoque = 'frango' THEN 'frangueira' ELSE 'geral' END AS local,
                   COALESCE(SUM(i.quantidade), 0)::integer AS qtd
            FROM public.itens_pedido i
            JOIN public.pedidos p ON p.id = i.pedido_id
            JOIN public.produtos pr ON pr.id = i.produto_id
            WHERE pr.tipo_estoque IN ('frango', 'geral')
              AND p.status IN ('em_preparacao', 'pronto')
            GROUP BY i.produto_id, pr.tipo_estoque
        )
        SELECT d.estoque_id,
               d.produto_id,
               d.nome,
               d.tipo_estoque,
               d.local,
               (d.quantidade_fisica + COALESCE(el.qtd, 0))::integer AS quantidade_fisica,
               (d.reservados + COALESCE(el.qtd, 0))::integer AS reservados,
               d.sem_reserva
        FROM public.disponibilidade_estoque d
        JOIN public.produtos produto ON produto.id = d.produto_id
        LEFT JOIN em_loja el ON el.produto_id = d.produto_id AND el.local = d.local
        WHERE produto.ativo
          AND (%s::uuid IS NULL OR d.produto_id = %s)
          AND (%s::text IS NULL OR d.local = %s)
        ORDER BY d.nome, d.local""",
        (produto_id, produto_id, local, local),
    )
    return as_json(rows)


@router.get("/movimentacoes")
def list_movements(
    produto_id: UUID | None = None,
    data: date | None = None,
    limit: int = Query(100, ge=1, le=200),
    conn: Connection = Depends(get_conn),
):
    today = datetime.now(SAO_PAULO).date()
    min_date = today - timedelta(days=MAX_HISTORY_DAYS)
    target_date = data or today
    if target_date > today or target_date < min_date:
        raise HTTPException(
            status_code=422,
            detail=f"Histórico disponível apenas para hoje e os {MAX_HISTORY_DAYS} dias anteriores",
        )
    start_dt = datetime(target_date.year, target_date.month, target_date.day, tzinfo=SAO_PAULO)
    end_dt = start_dt + timedelta(days=1)
    rows = fetch_all(
        conn,
        """SELECT * FROM public.movimentacoes_estoque
        WHERE (%s::uuid IS NULL OR produto_id = %s)
          AND criado_em >= %s
          AND criado_em < %s
        ORDER BY criado_em DESC, id DESC LIMIT %s""",
        (produto_id, produto_id, start_dt, end_dt, limit),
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


@router.post("/zerar")
def zero_stock(
    payload: StockZeroIn | None = None,
    conn: Connection = Depends(get_conn),
):
    req = payload or StockZeroIn()
    motivo = (req.motivo or "").strip() or "Zerar estoque"
    rows = fetch_all(
        conn,
        """SELECT d.estoque_id,
                  d.produto_id,
                  d.nome,
                  d.local,
                  d.quantidade_fisica,
                  d.reservados,
                  d.sem_reserva
        FROM public.disponibilidade_estoque d
        JOIN public.produtos produto ON produto.id = d.produto_id
        WHERE produto.ativo
          AND (%s::uuid IS NULL OR d.produto_id = %s)
          AND (%s::text IS NULL OR d.local = %s)
        ORDER BY d.nome, d.local""",
        (req.produto_id, req.produto_id, req.local, req.local),
    )

    zerados = 0
    unidades_removidas = 0
    mantidos_por_reserva = 0

    for row in rows:
        available = int(row["sem_reserva"])
        if available > 0:
            fetch_one(
                conn,
                """SELECT public.movimentar_estoque(%s, %s, NULL, %s, 'ajuste', %s) AS id""",
                (row["produto_id"], row["local"], available, motivo),
            )
            zerados += 1
            unidades_removidas += available
        if int(row["reservados"]) > 0:
            mantidos_por_reserva += int(row["reservados"])

    return as_json(
        {
            "itens_zerados": zerados,
            "unidades_removidas": unidades_removidas,
            "unidades_mantidas_por_reserva": mantidos_por_reserva,
        }
    )
