from fastapi import APIRouter, Depends

from app.common import as_json
from app.db import Connection, fetch_all, fetch_one, get_conn

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def operational_dashboard(conn: Connection = Depends(get_conn)):
    statuses = fetch_all(
        conn,
        """SELECT status, count(*) AS quantidade FROM public.pedidos
        WHERE status IN ('confirmado', 'em_preparacao', 'pronto', 'saiu_para_entrega')
        GROUP BY status ORDER BY status""",
    )
    chicken = fetch_one(
        conn,
        """WITH em_loja AS (
            SELECT COALESCE(SUM(i.quantidade), 0)::bigint AS qtd
            FROM public.itens_pedido i
            JOIN public.pedidos p ON p.id = i.pedido_id
            JOIN public.produtos pr ON pr.id = i.produto_id
            WHERE pr.tipo_estoque = 'frango'
              AND p.status IN ('em_preparacao', 'pronto')
        )
        SELECT COALESCE(SUM(d.quantidade_fisica) FILTER (WHERE d.local = 'congelado'), 0)::bigint AS congelados,
               (COALESCE(SUM(d.quantidade_fisica) FILTER (WHERE d.local = 'frangueira'), 0)::bigint + (SELECT qtd FROM em_loja)) AS frangueira,
               (COALESCE(SUM(d.reservados) FILTER (WHERE d.local = 'frangueira'), 0)::bigint + (SELECT qtd FROM em_loja)) AS reservados,
               COALESCE(SUM(d.sem_reserva) FILTER (WHERE d.local = 'frangueira'), 0)::bigint AS sem_reserva
        FROM public.disponibilidade_estoque d
        WHERE d.tipo_estoque = 'frango'""",
    )
    badges = fetch_one(
        conn,
        """SELECT
               (SELECT count(*)::bigint FROM public.fila_preparacao) AS fila,
               (SELECT count(*)::bigint
                FROM public.pedidos p
                WHERE p.status NOT IN ('rascunho', 'cancelado')
                  AND p.valor_total > COALESCE(
                      (SELECT SUM(pg.valor)
                       FROM public.pagamentos pg
                       WHERE pg.pedido_id = p.id AND pg.status = 'confirmado'),
                      0
                  )) AS pendencias_pagamento""",
    )
    return as_json({"pedidos_abertos": statuses, "frangos": chicken, "badges": badges})
