from collections.abc import Callable
from datetime import date, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.common import SAO_PAULO, as_json, require_row, update_fields, validate_schedule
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


def _resolve_and_validate_customer(
    conn: Connection,
    *,
    cliente_id: UUID | None,
    cliente_nome: str | None,
    cliente_telefone: str | None,
    tipo_entrega: str,
) -> UUID:
    clean_name = (cliente_nome or "").strip()
    clean_phone = (cliente_telefone or "").strip() or None

    if cliente_id is not None:
        customer = require_row(
            fetch_one(
                conn,
                "SELECT id, nome, telefone FROM public.clientes WHERE id = %s FOR UPDATE",
                (cliente_id,),
            ),
            "Cliente",
        )
        updates: dict[str, object] = {}
        if clean_name and clean_name != customer["nome"]:
            updates["nome"] = clean_name
        if clean_phone and clean_phone != (customer.get("telefone") or "").strip():
            updates["telefone"] = clean_phone
        if updates:
            customer = update_fields(conn, "clientes", cliente_id, updates)
        effective_name = (customer.get("nome") or "").strip()
        effective_phone = (customer.get("telefone") or "").strip()
        if not effective_name:
            raise HTTPException(status_code=422, detail="Informe o nome do cliente para o pedido")
        if tipo_entrega == "delivery" and not effective_phone:
            raise HTTPException(
                status_code=422,
                detail="Telefone do cliente é obrigatório para pedidos delivery",
            )
        return customer["id"]

    if not clean_name:
        raise HTTPException(status_code=422, detail="Informe o nome do cliente para criar o pedido")
    if tipo_entrega == "delivery" and not clean_phone:
        raise HTTPException(
            status_code=422,
            detail="Telefone do cliente é obrigatório para pedidos delivery",
        )
    created = fetch_one(
        conn,
        "INSERT INTO public.clientes (nome, telefone) VALUES (%s, %s) RETURNING id, nome, telefone",
        (clean_name, clean_phone),
    )
    return created["id"]


def _ensure_payment_for_transition(conn: Connection, order: dict, target: str) -> None:
    if target not in ("saiu_para_entrega", "concluido"):
        return
    total = Decimal(str(order.get("valor_total") or 0))
    if total <= 0:
        return
    payments = fetch_all(
        conn,
        "SELECT forma, valor, status FROM public.pagamentos WHERE pedido_id = %s",
        (order["id"],),
    )
    confirmed_paid = sum(
        (Decimal(str(p["valor"])) for p in payments if p["status"] == "confirmado"),
        Decimal(0),
    )
    if confirmed_paid >= total:
        return

    if order["tipo_entrega"] == "delivery":
        active_with_pending_card = sum(
            (
                Decimal(str(p["valor"]))
                for p in payments
                if p["status"] == "confirmado"
                or (p["status"] == "pendente" and p["forma"] == "cartao")
            ),
            Decimal(0),
        )
        has_pending_card = any(
            p["status"] == "pendente" and p["forma"] == "cartao" for p in payments
        )
        if has_pending_card and active_with_pending_card >= total:
            return
        raise HTTPException(
            status_code=409,
            detail="Registre o pagamento antes de sair para entrega (para cartão na entrega, lance o pagamento como Cartão)",
        )

    raise HTTPException(
        status_code=409,
        detail="Registre e confirme o pagamento antes de entregar o pedido",
    )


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
    data: date | None = None,
    limit: int = Query(100, ge=1, le=200),
    conn: Connection = Depends(get_conn),
):
    start_dt: datetime | None = None
    end_dt: datetime | None = None
    if data is not None:
        start_dt = datetime(data.year, data.month, data.day, tzinfo=SAO_PAULO)
        end_dt = start_dt + timedelta(days=1)

    rows = fetch_all(
        conn,
        """SELECT p.*, c.nome AS cliente_nome, c.telefone AS cliente_telefone,
                  COALESCE((SELECT SUM(pg.valor) FROM public.pagamentos pg
                   WHERE pg.pedido_id = p.id AND pg.status = 'confirmado'), 0) AS valor_pago,
                  COALESCE((SELECT SUM(pg.valor) FROM public.pagamentos pg
                   WHERE pg.pedido_id = p.id AND pg.status = 'pendente' AND pg.forma = 'cartao'), 0) AS valor_cartao_pendente,
                  (SELECT pg.id FROM public.pagamentos pg
                   WHERE pg.pedido_id = p.id AND pg.status = 'pendente' AND pg.forma = 'cartao'
                   ORDER BY pg.criado_em ASC, pg.id ASC LIMIT 1) AS cartao_pendente_id
        FROM public.pedidos p
        LEFT JOIN public.clientes c ON c.id = p.cliente_id
        WHERE (%s::text IS NULL OR p.status = %s)
          AND (%s::timestamptz IS NULL OR (p.criado_em >= %s AND p.criado_em < %s))
        ORDER BY p.criado_em DESC, p.numero DESC LIMIT %s""",
        (status, status, start_dt, start_dt, end_dt, limit),
    )
    _attach_orders_items(conn, rows)
    return as_json(rows)


@router.get("/resumo-dia")
def daily_summary(
    data: date | None = None,
    conn: Connection = Depends(get_conn),
):
    target_date = data or datetime.now(SAO_PAULO).date()
    start_dt = datetime(target_date.year, target_date.month, target_date.day, tzinfo=SAO_PAULO)
    end_dt = start_dt + timedelta(days=1)

    summary = fetch_one(
        conn,
        """WITH pedidos_dia AS (
            SELECT id, valor_total
            FROM public.pedidos
            WHERE status NOT IN ('rascunho', 'cancelado')
              AND criado_em >= %s
              AND criado_em < %s
        ),
        pagamentos_dia AS (
            SELECT
                COALESCE(SUM(pg.valor) FILTER (WHERE pg.status = 'confirmado' AND pg.forma = 'pix'), 0) AS total_pix_confirmado,
                COALESCE(SUM(pg.valor) FILTER (WHERE pg.status = 'confirmado' AND pg.forma = 'cartao'), 0) AS total_cartao_confirmado,
                COALESCE(SUM(pg.valor) FILTER (WHERE pg.status = 'confirmado' AND pg.forma = 'dinheiro'), 0) AS total_dinheiro_confirmado,
                COALESCE(SUM(pg.valor) FILTER (WHERE pg.status = 'pendente' AND pg.forma = 'cartao'), 0) AS total_cartao_pendente
            FROM public.pagamentos pg
            JOIN pedidos_dia pd ON pd.id = pg.pedido_id
        ),
        frangos_dia AS (
            SELECT COALESCE(SUM(i.quantidade), 0)::bigint AS frangos_vendidos
            FROM public.itens_pedido i
            JOIN pedidos_dia pd ON pd.id = i.pedido_id
            JOIN public.produtos pr ON pr.id = i.produto_id
            WHERE pr.tipo_estoque = 'frango'
        )
        SELECT
            (SELECT count(*)::bigint FROM pedidos_dia) AS total_pedidos,
            COALESCE((SELECT SUM(valor_total) FROM pedidos_dia), 0) AS total_vendido,
            pg.total_pix_confirmado,
            pg.total_cartao_confirmado,
            pg.total_dinheiro_confirmado,
            pg.total_cartao_pendente,
            GREATEST(
                COALESCE((SELECT SUM(valor_total) FROM pedidos_dia), 0)
                - pg.total_pix_confirmado
                - pg.total_cartao_confirmado
                - pg.total_dinheiro_confirmado,
                0
            ) AS total_a_receber,
            fr.frangos_vendidos
        FROM pagamentos_dia pg
        CROSS JOIN frangos_dia fr""",
        (start_dt, end_dt),
    )
    return as_json({"data": target_date.isoformat(), **summary})


@router.post("", status_code=201)
def create_order(payload: OrderCreate, conn: Connection = Depends(get_conn)):
    validate_schedule(payload.horario_agendado)
    check_delivery_fee(payload.tipo_entrega, payload.taxa_entrega)
    if payload.tipo_entrega == "delivery" and not (payload.endereco_entrega or "").strip():
        raise HTTPException(status_code=422, detail="Endereço obrigatório para entrega")
    if payload.confirmar and not payload.itens:
        raise HTTPException(status_code=422, detail="Adicione ao menos um item ao pedido")
    if payload.pagamento_inicial is not None and not payload.confirmar:
        raise HTTPException(
            status_code=422,
            detail="Pagamento inicial só pode ser registrado ao confirmar o pedido",
        )
    if (
        payload.pagamento_inicial is not None
        and payload.pagamento_inicial.forma == "dinheiro"
        and payload.tipo_entrega != "retirada"
    ):
        raise HTTPException(
            status_code=422,
            detail="Pagamento em dinheiro disponível apenas para retirada na loja",
        )

    resolved_customer_id = _resolve_and_validate_customer(
        conn,
        cliente_id=payload.cliente_id,
        cliente_nome=payload.cliente_nome,
        cliente_telefone=payload.cliente_telefone,
        tipo_entrega=payload.tipo_entrega,
    )

    row = fetch_one(
        conn,
        """INSERT INTO public.pedidos
          (cliente_id, origem, tipo_entrega, endereco_entrega, horario_agendado, taxa_entrega, observacoes)
        VALUES (%s, %s, %s, %s, %s, %s, %s) RETURNING *""",
        (
            resolved_customer_id,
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
        if payload.pagamento_inicial is not None:
            confirmed_order = fetch_one(
                conn,
                "SELECT valor_total FROM public.pedidos WHERE id = %s",
                (row["id"],),
            )
            order_total = Decimal(str(confirmed_order["valor_total"] or 0))
            if order_total > 0:
                fetch_one(
                    conn,
                    """INSERT INTO public.pagamentos (pedido_id, forma, valor, status, pago_em)
                    VALUES (%s, %s, %s, %s, CASE WHEN %s THEN now() ELSE NULL END) RETURNING id""",
                    (
                        row["id"],
                        payload.pagamento_inicial.forma,
                        order_total,
                        "confirmado" if payload.pagamento_inicial.confirmado else "pendente",
                        payload.pagamento_inicial.confirmado,
                    ),
                )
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
    cliente_nome = values.pop("cliente_nome", None)
    cliente_telefone = values.pop("cliente_telefone", None)
    for required in ("origem", "tipo_entrega", "taxa_entrega"):
        if required in values and values[required] is None:
            raise HTTPException(status_code=422, detail=f"{required} não pode ser nulo")
    if "horario_agendado" in values:
        validate_schedule(values["horario_agendado"])

    next_entrega = values.get("tipo_entrega", current["tipo_entrega"])
    next_taxa = values.get("taxa_entrega", current["taxa_entrega"])
    next_endereco = values.get("endereco_entrega", current["endereco_entrega"])
    check_delivery_fee(next_entrega, next_taxa)
    if next_entrega == "delivery" and not (next_endereco or "").strip():
        raise HTTPException(status_code=422, detail="Endereço obrigatório para entrega")

    next_cliente_id = values.get("cliente_id", current.get("cliente_id"))
    if (
        "cliente_id" in values
        or cliente_nome is not None
        or cliente_telefone is not None
        or next_entrega == "delivery"
    ):
        values["cliente_id"] = _resolve_and_validate_customer(
            conn,
            cliente_id=next_cliente_id,
            cliente_nome=cliente_nome,
            cliente_telefone=cliente_telefone,
            tipo_entrega=next_entrega,
        )

    if values:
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
    if not order.get("cliente_id"):
        raise HTTPException(status_code=422, detail="Informe o cliente do pedido antes de confirmar")
    if order["tipo_entrega"] == "delivery":
        if not (order["endereco_entrega"] or "").strip():
            raise HTTPException(status_code=422, detail="Endereço obrigatório para entrega")
        cust = require_row(
            fetch_one(
                conn,
                "SELECT id, nome, telefone FROM public.clientes WHERE id = %s",
                (order["cliente_id"],),
            ),
            "Cliente",
        )
        if not (cust.get("telefone") or "").strip():
            raise HTTPException(
                status_code=422,
                detail="Telefone do cliente é obrigatório para pedidos delivery",
            )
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
            "SELECT id, status, tipo_entrega, valor_total FROM public.pedidos WHERE id = %s FOR UPDATE",
            (order_id,),
        ),
        "Pedido",
    )
    allowed = {
        "pronto": order["status"] == "em_preparacao",
        "saiu_para_entrega": order["status"] == "pronto" and order["tipo_entrega"] == "delivery",
        "concluido": order["status"] in ("pronto", "saiu_para_entrega"),
    }
    if not allowed[target]:
        raise HTTPException(status_code=409, detail="Transição de status inválida")
    _ensure_payment_for_transition(conn, order, target)
    final_status = "concluido" if target == "saiu_para_entrega" else target
    update_fields(conn, "pedidos", order_id, {"status": final_status})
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
                            WHERE pg.pedido_id = p.id AND pg.status = 'confirmado'), 0) AS valor_pago,
                  COALESCE((SELECT SUM(pg.valor) FROM public.pagamentos pg
                            WHERE pg.pedido_id = p.id AND pg.status = 'pendente' AND pg.forma = 'cartao'), 0) AS valor_cartao_pendente
        FROM public.fila_preparacao f
        JOIN public.pedidos p ON p.id = f.id
        LEFT JOIN public.clientes c ON c.id = p.cliente_id
        ORDER BY f.horario_previsto_preparacao NULLS FIRST, f.numero""",
    )
    _attach_orders_items(conn, rows)
    return as_json(rows)
