from fastapi import APIRouter, Depends
from psycopg import Connection

from app.common import as_json
from app.db import fetch_all, fetch_one, get_conn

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
        """SELECT COALESCE(SUM(quantidade_fisica) FILTER (WHERE local = 'congelado'), 0)::bigint AS congelados,
                  COALESCE(SUM(quantidade_fisica) FILTER (WHERE local = 'frangueira'), 0)::bigint AS frangueira,
                  COALESCE(SUM(reservados) FILTER (WHERE local = 'frangueira'), 0)::bigint AS reservados,
                  COALESCE(SUM(sem_reserva) FILTER (WHERE local = 'frangueira'), 0)::bigint AS sem_reserva
        FROM public.disponibilidade_estoque WHERE tipo_estoque = 'frango'""",
    )
    return as_json({"pedidos_abertos": statuses, "frangos": chicken})
