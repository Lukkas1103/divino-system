from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from app.common import as_json, require_row, update_fields
from app.db import Connection, fetch_one, get_conn
from app.schemas import PaymentCreate, PaymentPatch

router = APIRouter(tags=["pagamentos"])


@router.post("/pedidos/{order_id}/pagamentos", status_code=201)
def add_payment(order_id: UUID, payload: PaymentCreate, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(
            conn,
            "SELECT id, status, tipo_entrega, valor_total FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    if order["status"] in ("rascunho", "cancelado"):
        raise HTTPException(
            status_code=409,
            detail="Registre pagamento somente em pedidos confirmados e ativos",
        )
    if payload.forma == "dinheiro" and order["tipo_entrega"] != "retirada":
        raise HTTPException(
            status_code=422,
            detail="Pagamento em dinheiro disponível apenas para retirada na loja",
        )
    committed = fetch_one(
        conn,
        """SELECT COALESCE(SUM(valor), 0) AS valor
        FROM public.pagamentos WHERE pedido_id = %s AND status IN ('pendente', 'confirmado')""",
        (order_id,),
    )["valor"]
    if committed + payload.valor > order["valor_total"]:
        raise HTTPException(status_code=409, detail="Pagamentos ativos excedem o valor do pedido")
    row = fetch_one(
        conn,
        """INSERT INTO public.pagamentos (pedido_id, forma, valor, status, pago_em)
        VALUES (%s, %s, %s, %s, CASE WHEN %s THEN now() ELSE NULL END) RETURNING *""",
        (
            order_id,
            payload.forma,
            payload.valor,
            "confirmado" if payload.confirmado else "pendente",
            payload.confirmado,
        ),
    )
    return as_json(row)


@router.patch("/pagamentos/{payment_id}")
def patch_payment(payment_id: UUID, payload: PaymentPatch, conn: Connection = Depends(get_conn)):
    payment = require_row(
        fetch_one(conn, "SELECT pedido_id FROM public.pagamentos WHERE id = %s", (payment_id,)),
        "Pagamento",
    )
    fetch_one(
        conn,
        "SELECT id FROM public.pedidos WHERE id = %s FOR UPDATE",
        (payment["pedido_id"],),
    )
    current = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.pagamentos WHERE id = %s FOR UPDATE",
            (payment_id,),
        ),
        "Pagamento",
    )
    allowed = {
        ("pendente", "confirmado"),
        ("pendente", "cancelado"),
        ("confirmado", "estornado"),
    }
    if (current["status"], payload.status) not in allowed:
        raise HTTPException(status_code=409, detail="Transição de pagamento inválida")
    values = {"status": payload.status}
    if payload.status == "confirmado":
        values["pago_em"] = fetch_one(conn, "SELECT now() AS now")["now"]
    return as_json(update_fields(conn, "pagamentos", payment_id, values))
