from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from psycopg import Connection

from app.common import as_json, require_row, update_fields, validate_schedule
from app.db import fetch_all, fetch_one, get_conn
from app.schemas import ItemCreate, ItemPatch, OrderCreate, OrderPatch, OrderStatus

router = APIRouter(prefix="/pedidos", tags=["pedidos"])
queue_router = APIRouter(prefix="/preparacao", tags=["preparacao"])


def order_detail(conn: Connection, order_id: UUID) -> dict:
    order = require_row(
        fetch_one(conn, "SELECT * FROM public.pedidos WHERE id = %s", (order_id,)),
        "Pedido",
    )
    items = fetch_all(
        conn,
        """SELECT i.*, p.nome AS produto_nome, r.status AS reserva_status,
                  r.quantidade AS quantidade_reservada
        FROM public.itens_pedido i
        JOIN public.produtos p ON p.id = i.produto_id
        LEFT JOIN public.reservas r ON r.item_pedido_id = i.id
        WHERE i.pedido_id = %s ORDER BY i.id""",
        (order_id,),
    )
    payments = fetch_all(
        conn,
        "SELECT * FROM public.pagamentos WHERE pedido_id = %s ORDER BY criado_em, id",
        (order_id,),
    )
    order["itens"] = items
    order["pagamentos"] = payments
    order["valor_estimado"] = (
        sum(
            (item["quantidade"] * item["preco_unitario"] for item in items),
            Decimal(0),
        )
        + order["taxa_entrega"]
    )
    order["valor_pago"] = sum(
        (payment["valor"] for payment in payments if payment["status"] == "confirmado"),
        Decimal(0),
    )
    return as_json(order)


def check_delivery_fee(tipo_entrega: str, taxa_entrega: Decimal) -> None:
    if tipo_entrega == "retirada" and taxa_entrega != 0:
        raise HTTPException(status_code=422, detail="Retirada não pode ter taxa de entrega")


@router.get("")
def list_orders(
    status: OrderStatus | None = None,
    limit: int = Query(100, ge=1, le=200),
    conn: Connection = Depends(get_conn),
):
    rows = fetch_all(
        conn,
        """SELECT p.*, COALESCE((SELECT SUM(pg.valor) FROM public.pagamentos pg
                   WHERE pg.pedido_id = p.id AND pg.status = 'confirmado'), 0) AS valor_pago
        FROM public.pedidos p WHERE (%s::text IS NULL OR p.status = %s)
        ORDER BY p.criado_em DESC, p.numero DESC LIMIT %s""",
        (status, status, limit),
    )
    return as_json(rows)


@router.post("", status_code=201)
def create_order(payload: OrderCreate, conn: Connection = Depends(get_conn)):
    validate_schedule(payload.horario_agendado)
    check_delivery_fee(payload.tipo_entrega, payload.taxa_entrega)
    row = fetch_one(
        conn,
        """INSERT INTO public.pedidos
          (cliente_id, origem, tipo_entrega, endereco_entrega, horario_agendado, taxa_entrega, observacoes)
        VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING *""",
        (
            payload.cliente_id,
            payload.origem,
            payload.tipo_entrega,
            payload.endereco_entrega,
            payload.horario_agendado,
            payload.taxa_entrega,
            payload.observacoes,
        ),
    )
    return as_json(row)


@router.get("/{order_id}")
def get_order(order_id: UUID, conn: Connection = Depends(get_conn)):
    return order_detail(conn, order_id)


@router.patch("/{order_id}")
def patch_order(order_id: UUID, payload: OrderPatch, conn: Connection = Depends(get_conn)):
    current = require_row(
        fetch_one(conn, "SELECT * FROM public.pedidos WHERE id = %s FOR UPDATE", (order_id,)),
        "Pedido",
    )
    if current["status"] != "rascunho":
        raise HTTPException(status_code=409, detail="Somente rascunhos podem ser editados")
    values = payload.model_dump(exclude_unset=True)
    for required in ("origem", "tipo_entrega", "taxa_entrega"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} não pode ser nulo")
    if "horario_agendado" in values:
        validate_schedule(values["horario_agendado"])
    check_delivery_fee(
        values.get("tipo_entrega", current["tipo_entrega"]),
        values.get("taxa_entrega", current["taxa_entrega"]),
    )
    update_fields(conn, "pedidos", order_id, values)
    return order_detail(conn, order_id)


@router.post("/{order_id}/itens", status_code=201)
def add_item(order_id: UUID, payload: ItemCreate, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(
            conn,
            "SELECT id, status FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    if order["status"] != "rascunho":
        raise HTTPException(
            status_code=409, detail="Itens podem ser adicionados somente a rascunhos"
        )
    product = require_row(
        fetch_one(
            conn,
            "SELECT id, preco, ativo FROM public.produtos WHERE id = %s FOR SHARE",
            (payload.produto_id,),
        ),
        "Produto",
    )
    if not product["ativo"]:
        raise HTTPException(status_code=422, detail="Produto inativo")
    row = fetch_one(
        conn,
        """INSERT INTO public.itens_pedido
          (pedido_id, produto_id, quantidade, preco_unitario, observacoes)
        VALUES (%s, %s, %s, %s, %s) RETURNING *""",
        (
            order_id,
            payload.produto_id,
            payload.quantidade,
            product["preco"],
            payload.observacoes,
        ),
    )
    return as_json(row)


@router.patch("/{order_id}/itens/{item_id}")
def patch_item(
    order_id: UUID,
    item_id: UUID,
    payload: ItemPatch,
    conn: Connection = Depends(get_conn),
):
    row = require_row(
        fetch_one(
            conn,
            """SELECT i.id, p.status FROM public.itens_pedido i
            JOIN public.pedidos p ON p.id = i.pedido_id
            WHERE i.id = %s AND p.id = %s FOR UPDATE OF p""",
            (item_id, order_id),
        ),
        "Item",
    )
    if row["status"] != "rascunho":
        raise HTTPException(status_code=409, detail="Itens podem ser editados somente em rascunhos")
    values = payload.model_dump(exclude_unset=True)
    if "quantidade" in values and values["quantidade"] is None:
        raise HTTPException(status_code=422, detail="Quantidade não pode ser nula")
    return as_json(update_fields(conn, "itens_pedido", item_id, values))


@router.delete("/{order_id}/itens/{item_id}", status_code=204)
def delete_item(order_id: UUID, item_id: UUID, conn: Connection = Depends(get_conn)):
    row = require_row(
        fetch_one(
            conn,
            """SELECT i.id, p.status FROM public.itens_pedido i
            JOIN public.pedidos p ON p.id = i.pedido_id
            WHERE i.id = %s AND p.id = %s FOR UPDATE OF p""",
            (item_id, order_id),
        ),
        "Item",
    )
    if row["status"] != "rascunho":
        raise HTTPException(
            status_code=409, detail="Itens podem ser removidos somente de rascunhos"
        )
    fetch_one(conn, "DELETE FROM public.itens_pedido WHERE id = %s RETURNING id", (item_id,))
    return Response(status_code=204)


@router.post("/{order_id}/confirmar")
def confirm_order(order_id: UUID, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(conn, "SELECT * FROM public.pedidos WHERE id = %s FOR UPDATE", (order_id,)),
        "Pedido",
    )
    if order["status"] != "rascunho":
        raise HTTPException(status_code=409, detail="Pedido já saiu do rascunho")
    validate_schedule(order["horario_agendado"])
    if order["tipo_entrega"] == "delivery" and not (order["endereco_entrega"] or "").strip():
        raise HTTPException(status_code=422, detail="Endereço obrigatório para entrega")
    fetch_one(conn, "SELECT public.confirmar_pedido(%s)", (order_id,))
    return order_detail(conn, order_id)


@router.post("/{order_id}/preparar")
def prepare_order(order_id: UUID, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(
            conn,
            """SELECT *, (horario_agendado IS NULL OR horario_agendado <= now() + interval '30 minutes')
                   AS horario_liberado
            FROM public.pedidos WHERE id = %s FOR UPDATE""",
            (order_id,),
        ),
        "Pedido",
    )
    if order["status"] != "confirmado":
        raise HTTPException(
            status_code=409,
            detail="Somente pedidos confirmados podem entrar em preparação",
        )
    if order["tipo_entrega"] == "delivery" and not order["horario_liberado"]:
        raise HTTPException(
            status_code=409,
            detail="Preparação do delivery agendado começa 30 minutos antes",
        )
    fetch_one(conn, "SELECT public.iniciar_preparacao(%s)", (order_id,))
    return order_detail(conn, order_id)


@router.post("/{order_id}/cancelar")
def cancel_order(order_id: UUID, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(
            conn,
            "SELECT id, status FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    if order["status"] not in ("rascunho", "confirmado"):
        raise HTTPException(
            status_code=409,
            detail="Cancelamento após retirada requer tratamento manual",
        )
    fetch_one(conn, "SELECT public.cancelar_pedido(%s)", (order_id,))
    detail = order_detail(conn, order_id)
    if Decimal(detail["valor_pago"]) > 0:
        detail["aviso_pagamento"] = (
            "Pagamento confirmado exige tratamento manual; cancelamento não estorna"
        )
    return detail


def transition(conn: Connection, order_id: UUID, target: str) -> dict:
    order = require_row(
        fetch_one(
            conn,
            "SELECT id, status, tipo_entrega FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    allowed = {
        "pronto": order["status"] == "em_preparacao",
        "saiu_para_entrega": order["status"] == "pronto" and order["tipo_entrega"] == "delivery",
        "concluido": (order["status"] == "pronto" and order["tipo_entrega"] == "retirada")
        or (order["status"] == "saiu_para_entrega" and order["tipo_entrega"] == "delivery"),
    }
    if not allowed[target]:
        raise HTTPException(status_code=409, detail="Transição de status inválida")
    update_fields(conn, "pedidos", order_id, {"status": target})
    return order_detail(conn, order_id)


@router.post("/{order_id}/pronto")
def mark_ready(order_id: UUID, conn: Connection = Depends(get_conn)):
    return transition(conn, order_id, "pronto")


@router.post("/{order_id}/sair")
def mark_departed(order_id: UUID, conn: Connection = Depends(get_conn)):
    return transition(conn, order_id, "saiu_para_entrega")


@router.post("/{order_id}/concluir")
def conclude_order(order_id: UUID, conn: Connection = Depends(get_conn)):
    return transition(conn, order_id, "concluido")


@queue_router.get("/fila")
def preparation_queue(conn: Connection = Depends(get_conn)):
    rows = fetch_all(
        conn,
        """SELECT * FROM public.fila_preparacao
        ORDER BY horario_previsto_preparacao NULLS FIRST, numero""",
    )
    return as_json(rows)
