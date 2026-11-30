from collections.abc import Callable
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.common import as_json, require_row, update_fields, validate_schedule
from app.db import Connection, fetch_all, fetch_one, get_conn
from app.schemas import ItemCreate, ItemPatch, OrderCreate, OrderPatch, OrderStatus

router = APIRouter(prefix="/pedidos", tags=["pedidos"])
queue_router = APIRouter(prefix="/preparacao", tags=["preparacao"])

EDITABLE_STATUSES = (
    "rascunho",
    "confirmado",
    "em_preparacao",
    "pronto",
    "saiu_para_entrega",
)
PREPARED_STATUSES = ("em_preparacao", "pronto", "saiu_para_entrega")
CHICKEN_PRODUCT_ID = UUID("1a45100d-f496-48a7-b2b5-3fd138ab6924")
ACCOMPANIMENTS_DISCOUNT = Decimal("6.90")


def _item_price(product: dict, product_id: UUID, with_sides: bool | None) -> tuple[Decimal, bool | None]:
    if product_id != CHICKEN_PRODUCT_ID:
        if with_sides is not None:
            raise HTTPException(status_code=422, detail="Acompanhamentos disponíveis apenas para Frango Assado")
        return product["preco"], None
    selected = True if with_sides is None else with_sides
    price = product["preco"] if selected else product["preco"] - ACCOMPANIMENTS_DISCOUNT
    if price < 0:
        raise HTTPException(status_code=422, detail="Preço do frango inválido")
    return price, selected


def _attach_orders_items(conn: Connection, orders: list[dict]) -> list[dict]:
    if not orders:
        return orders
    order_ids = tuple(order["id"] for order in orders)
    placeholders = ", ".join(["%s"] * len(order_ids))
    all_items = fetch_all(
        conn,
        f"""SELECT i.*, p.nome AS produto_nome, r.status AS reserva_status,
                   r.quantidade AS quantidade_reservada
        FROM public.itens_pedido i
        JOIN public.produtos p ON p.id = i.produto_id
        LEFT JOIN public.reservas r ON r.item_pedido_id = i.id
        WHERE i.pedido_id IN ({placeholders})
        ORDER BY i.id""",
        order_ids,
    )
    by_order: dict[object, list[dict]] = {order["id"]: [] for order in orders}
    for item in all_items:
        bucket = by_order.get(item["pedido_id"])
        if bucket is not None:
            bucket.append(item)
    for order in orders:
        order["itens"] = by_order.get(order["id"], [])
    return orders


def order_detail(conn: Connection, order_id: UUID) -> dict:
    order = require_row(
        fetch_one(
            conn,
            """SELECT p.*, c.nome AS cliente_nome, c.telefone AS cliente_telefone
            FROM public.pedidos p
            LEFT JOIN public.clientes c ON c.id = p.cliente_id
            WHERE p.id = %s""",
            (order_id,),
        ),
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


def _insert_order_item(conn: Connection, order_id: UUID, payload: ItemCreate) -> dict:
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
    price, with_sides = _item_price(product, payload.produto_id, payload.com_acompanhamentos)
    return fetch_one(
        conn,
        """INSERT INTO public.itens_pedido
          (pedido_id, produto_id, quantidade, preco_unitario, observacoes, com_acompanhamentos)
        VALUES (%s, %s, %s, %s, %s, %s) RETURNING *""",
        (
            order_id,
            payload.produto_id,
            payload.quantidade,
            price,
            payload.observacoes,
            with_sides,
        ),
    )


def _recalculate_order_total(conn: Connection, order_id: UUID) -> None:
    fetch_one(
        conn,
        """UPDATE public.pedidos
        SET valor_total = COALESCE(
            (SELECT SUM(quantidade * preco_unitario) FROM public.itens_pedido WHERE pedido_id = %s),
            0
        ) + taxa_entrega
        WHERE id = %s RETURNING id""",
        (order_id, order_id),
    )


def _product_quantities(conn: Connection, order_id: UUID) -> dict[UUID, int]:
    rows = fetch_all(
        conn,
        """SELECT produto_id, COALESCE(SUM(quantidade), 0)::integer AS quantidade
        FROM public.itens_pedido
        WHERE pedido_id = %s
        GROUP BY produto_id""",
        (order_id,),
    )
    return {row["produto_id"]: int(row["quantidade"]) for row in rows}


def _mutate_order_items(
    conn: Connection,
    order: dict,
    mutate_fn: Callable[[], dict | None],
) -> dict | None:
    order_id = order["id"]
    original_status = order["status"]

    if original_status not in EDITABLE_STATUSES:
        raise HTTPException(
            status_code=409,
            detail="Itens de pedidos concluídos ou cancelados não podem ser alterados",
        )

    if original_status == "rascunho":
        return mutate_fn()

    if original_status == "confirmado":
        original_confirmado_em = order.get("confirmado_em")
        fetch_all(
            conn,
            """DELETE FROM public.reservas
            WHERE item_pedido_id IN (SELECT id FROM public.itens_pedido WHERE pedido_id = %s)
            RETURNING id""",
            (order_id,),
        )
        fetch_one(
            conn,
            "UPDATE public.pedidos SET status = 'rascunho' WHERE id = %s RETURNING id",
            (order_id,),
        )
        result = mutate_fn()
        remaining = fetch_one(
            conn,
            "SELECT count(*) AS total FROM public.itens_pedido WHERE pedido_id = %s",
            (order_id,),
        )
        if not remaining or int(remaining["total"]) == 0:
            raise HTTPException(
                status_code=422,
                detail="Pedido confirmado precisa ter pelo menos um item",
            )
        fetch_one(conn, "SELECT public.confirmar_pedido(%s)", (order_id,))
        if original_confirmado_em is not None:
            fetch_one(
                conn,
                "UPDATE public.pedidos SET confirmado_em = %s WHERE id = %s RETURNING id",
                (original_confirmado_em, order_id),
            )
        return result

    # original_status in PREPARED_STATUSES ('em_preparacao', 'pronto', 'saiu_para_entrega')
    before_qty = _product_quantities(conn, order_id)
    fetch_all(
        conn,
        """DELETE FROM public.reservas
        WHERE item_pedido_id IN (SELECT id FROM public.itens_pedido WHERE pedido_id = %s)
        RETURNING id""",
        (order_id,),
    )
    fetch_one(
        conn,
        "UPDATE public.pedidos SET status = 'rascunho' WHERE id = %s RETURNING id",
        (order_id,),
    )
    result = mutate_fn()
    after_qty = _product_quantities(conn, order_id)
    if not after_qty:
        raise HTTPException(
            status_code=422,
            detail="Pedido em andamento precisa ter pelo menos um item",
        )

    all_product_ids = set(before_qty) | set(after_qty)
    for prod_id in all_product_ids:
        delta = after_qty.get(prod_id, 0) - before_qty.get(prod_id, 0)
        if delta == 0:
            continue
        prod = require_row(
            fetch_one(
                conn,
                "SELECT id, tipo_estoque, ativo FROM public.produtos WHERE id = %s",
                (prod_id,),
            ),
            "Produto",
        )
        if prod["tipo_estoque"] == "sem_controle":
            continue
        target_local = "frangueira" if prod["tipo_estoque"] == "frango" else "geral"
        stock_row = fetch_one(
            conn,
            "SELECT * FROM public.estoque WHERE produto_id = %s AND local = %s FOR UPDATE",
            (prod_id, target_local),
        )
        if stock_row is None:
            raise HTTPException(status_code=409, detail="Produto sem estoque disponível")

        if delta > 0:
            avail = fetch_one(
                conn,
                """SELECT sem_reserva FROM public.disponibilidade_estoque
                WHERE produto_id = %s AND local = %s""",
                (prod_id, target_local),
            )
            if avail is None or int(avail["sem_reserva"]) < delta:
                raise HTTPException(status_code=409, detail="Estoque livre insuficiente")
            fetch_one(
                conn,
                """UPDATE public.estoque
                SET quantidade = quantidade - %s, atualizado_em = now()
                WHERE id = %s RETURNING id""",
                (delta, stock_row["id"]),
            )
            fetch_one(
                conn,
                """INSERT INTO public.movimentacoes_estoque
                  (produto_id, origem, destino, quantidade, tipo, pedido_id, motivo)
                VALUES (%s, %s, NULL, %s, 'preparacao', %s, 'Adição de item em pedido em andamento')
                RETURNING id""",
                (prod_id, target_local, delta, order_id),
            )
        else:
            returned = abs(delta)
            fetch_one(
                conn,
                """UPDATE public.estoque
                SET quantidade = quantidade + %s, atualizado_em = now()
                WHERE id = %s RETURNING id""",
                (returned, stock_row["id"]),
            )
            fetch_one(
                conn,
                """INSERT INTO public.movimentacoes_estoque
                  (produto_id, origem, destino, quantidade, tipo, pedido_id, motivo)
                VALUES (%s, NULL, %s, %s, 'ajuste', %s, 'Redução de item em pedido em andamento')
                RETURNING id""",
                (prod_id, target_local, returned, order_id),
            )

    current_items = fetch_all(
        conn,
        """SELECT i.id, i.produto_id, i.quantidade, p.tipo_estoque
        FROM public.itens_pedido i
        JOIN public.produtos p ON p.id = i.produto_id
        WHERE i.pedido_id = %s""",
        (order_id,),
    )
    for item in current_items:
        if item["tipo_estoque"] == "sem_controle":
            continue
        target_local = "frangueira" if item["tipo_estoque"] == "frango" else "geral"
        stock_row = require_row(
            fetch_one(
                conn,
                "SELECT id FROM public.estoque WHERE produto_id = %s AND local = %s",
                (item["produto_id"], target_local),
            ),
            "Estoque",
        )
        fetch_one(
            conn,
            """INSERT INTO public.reservas
              (item_pedido_id, estoque_id, quantidade, status, encerrado_em)
            VALUES (%s, %s, %s, 'consumida', now()) RETURNING id""",
            (item["id"], stock_row["id"], item["quantidade"]),
        )

    fetch_one(
        conn,
        """UPDATE public.pedidos
        SET status = %s,
            valor_total = COALESCE(
                (SELECT SUM(quantidade * preco_unitario) FROM public.itens_pedido WHERE pedido_id = %s),
                0
            ) + taxa_entrega
        WHERE id = %s RETURNING id""",
        (original_status, order_id, order_id),
    )
    return result


@router.get("")
def list_orders(
    status: OrderStatus | None = None,
    limit: int = Query(100, ge=1, le=200),
    conn: Connection = Depends(get_conn),
):
    rows = fetch_all(
        conn,
        """SELECT p.*, c.nome AS cliente_nome, c.telefone AS cliente_telefone,
                  COALESCE((SELECT SUM(pg.valor) FROM public.pagamentos pg
                   WHERE pg.pedido_id = p.id AND pg.status = 'confirmado'), 0) AS valor_pago
        FROM public.pedidos p
        LEFT JOIN public.clientes c ON c.id = p.cliente_id
        WHERE (%s::text IS NULL OR p.status = %s)
        ORDER BY p.criado_em DESC, p.numero DESC LIMIT %s""",
        (status, status, limit),
    )
    _attach_orders_items(conn, rows)
    return as_json(rows)


@router.post("", status_code=201)
def create_order(payload: OrderCreate, conn: Connection = Depends(get_conn)):
    validate_schedule(payload.horario_agendado)
    check_delivery_fee(payload.tipo_entrega, payload.taxa_entrega)
    if payload.confirmar:
        if not payload.itens:
            raise HTTPException(status_code=422, detail="Adicione ao menos um item ao pedido")
        if payload.tipo_entrega == "delivery" and not (payload.endereco_entrega or "").strip():
            raise HTTPException(status_code=422, detail="Endereço obrigatório para entrega")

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
    if payload.itens:
        for item in payload.itens:
            _insert_order_item(conn, row["id"], item)
    if payload.confirmar:
        fetch_one(conn, "SELECT public.confirmar_pedido(%s)", (row["id"],))
        return order_detail(conn, row["id"])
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
    if current["status"] not in EDITABLE_STATUSES:
        raise HTTPException(
            status_code=409,
            detail="Pedidos concluídos ou cancelados não podem ser editados",
        )
    values = payload.model_dump(exclude_unset=True)
    for required in ("origem", "tipo_entrega", "taxa_entrega"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} não pode ser nulo")
    if "horario_agendado" in values:
        validate_schedule(values["horario_agendado"])

    next_entrega = values.get("tipo_entrega", current["tipo_entrega"])
    next_taxa = values.get("taxa_entrega", current["taxa_entrega"])
    next_endereco = values.get("endereco_entrega", current["endereco_entrega"])
    check_delivery_fee(next_entrega, next_taxa)
    if current["status"] != "rascunho" and next_entrega == "delivery" and not (next_endereco or "").strip():
        raise HTTPException(status_code=422, detail="Endereço obrigatório para entrega")

    update_fields(conn, "pedidos", order_id, values)
    if current["status"] != "rascunho":
        _recalculate_order_total(conn, order_id)
    return order_detail(conn, order_id)


@router.post("/{order_id}/itens", status_code=201)
def add_item(order_id: UUID, payload: ItemCreate, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    row = _mutate_order_items(
        conn,
        order,
        lambda: _insert_order_item(conn, order_id, payload),
    )
    return as_json(row)


@router.patch("/{order_id}/itens/{item_id}")
def patch_item(
    order_id: UUID,
    item_id: UUID,
    payload: ItemPatch,
    conn: Connection = Depends(get_conn),
):
    order = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    item = require_row(
        fetch_one(
            conn,
            "SELECT id, produto_id FROM public.itens_pedido WHERE id = %s AND pedido_id = %s",
            (item_id, order_id),
        ),
        "Item",
    )
    values = payload.model_dump(exclude_unset=True)
    if "quantidade" in values and values["quantidade"] is None:
        raise HTTPException(status_code=422, detail="Quantidade não pode ser nula")
    if "com_acompanhamentos" in values:
        if values["com_acompanhamentos"] is None or item["produto_id"] != CHICKEN_PRODUCT_ID:
            raise HTTPException(status_code=422, detail="Acompanhamentos inválidos para este item")
        product = require_row(
            fetch_one(conn, "SELECT preco FROM public.produtos WHERE id = %s FOR SHARE", (CHICKEN_PRODUCT_ID,)),
            "Produto",
        )
        values["preco_unitario"], _ = _item_price(
            product, CHICKEN_PRODUCT_ID, values["com_acompanhamentos"]
        )

    row = _mutate_order_items(
        conn,
        order,
        lambda: update_fields(conn, "itens_pedido", item_id, values),
    )
    return as_json(row)


@router.delete("/{order_id}/itens/{item_id}", status_code=204)
def delete_item(order_id: UUID, item_id: UUID, conn: Connection = Depends(get_conn)):
    order = require_row(
        fetch_one(
            conn,
            "SELECT * FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    require_row(
        fetch_one(
            conn,
            "SELECT id FROM public.itens_pedido WHERE id = %s AND pedido_id = %s",
            (item_id, order_id),
        ),
        "Item",
    )

    def _delete() -> None:
        fetch_one(conn, "DELETE FROM public.itens_pedido WHERE id = %s RETURNING id", (item_id,))

    _mutate_order_items(conn, order, _delete)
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
    fetch_one(
        conn,
        "UPDATE public.pedidos SET status = 'pronto' WHERE id = %s RETURNING id",
        (order_id,),
    )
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
        """SELECT f.*, p.origem, p.cliente_id, c.nome AS cliente_nome, c.telefone AS cliente_telefone,
                  p.taxa_entrega, p.valor_total,
                  COALESCE((SELECT SUM(pg.valor) FROM public.pagamentos pg
                            WHERE pg.pedido_id = p.id AND pg.status = 'confirmado'), 0) AS valor_pago
        FROM public.fila_preparacao f
        JOIN public.pedidos p ON p.id = f.id
        LEFT JOIN public.clientes c ON c.id = p.cliente_id
        ORDER BY f.horario_previsto_preparacao NULLS FIRST, f.numero""",
    )
    _attach_orders_items(conn, rows)
    return as_json(rows)
