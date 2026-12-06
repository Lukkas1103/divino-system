from datetime import datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import httpx
import pytest
from app.auth import require_shop
from app.common import SAO_PAULO
from app.config import Settings, get_settings
from app.db import get_conn
from app.main import app
from app.routers import orders, payments, stock
from fastapi.testclient import TestClient


@pytest.fixture
def client():
    app.dependency_overrides[require_shop] = lambda: uuid4()
    app.dependency_overrides[get_conn] = lambda: object()
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_chicken_sides_price_is_calculated_on_server():
    product = {"preco": Decimal("44.90")}
    assert orders._item_price(product, orders.CHICKEN_PRODUCT_ID, None) == (
        Decimal("44.90"), True
    )
    assert orders._item_price(product, orders.CHICKEN_PRODUCT_ID, False) == (
        Decimal("38.00"), False
    )


def test_protected_route_requires_session():
    with TestClient(app) as client:
        assert client.get("/produtos").status_code == 401


def test_one_shop_user_is_enforced(monkeypatch):
    shop_id = uuid4()
    app.dependency_overrides[get_settings] = lambda: Settings(
        supabase_url="https://example.supabase.co",
        supabase_publishable_key="sb_publishable_example",
        shop_auth_user_id=shop_id,
    )
    monkeypatch.setattr(
        httpx,
        "get",
        lambda *args, **kwargs: httpx.Response(200, json={"id": str(uuid4())}),
    )
    try:
        with TestClient(app) as client:
            response = client.get("/auth/me", headers={"Authorization": "Bearer token"})
        assert response.status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_login_returns_only_shop_tokens(monkeypatch):
    shop_id = uuid4()
    app.dependency_overrides[get_settings] = lambda: Settings(
        supabase_url="https://example.supabase.co",
        supabase_publishable_key="sb_publishable_example",
        shop_auth_user_id=shop_id,
    )

    def token_response(*args, **kwargs):
        assert kwargs["params"] == {"grant_type": "password"}
        return httpx.Response(
            200,
            json={
                "user": {"id": str(shop_id), "email": "loja@example.com"},
                "access_token": "access",
                "refresh_token": "refresh",
                "expires_in": 3600,
                "token_type": "bearer",
            },
        )

    monkeypatch.setattr(httpx, "post", token_response)
    try:
        with TestClient(app) as client:
            response = client.post(
                "/auth/login", json={"email": "loja@example.com", "password": "secret"}
            )
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.json() == {
            "access_token": "access",
            "refresh_token": "refresh",
            "expires_in": 3600,
            "token_type": "bearer",
        }
    finally:
        app.dependency_overrides.clear()


def test_client_cannot_set_price_or_order_total(client):
    order_id = str(uuid4())
    product_id = str(uuid4())
    assert (
        client.post(
            f"/pedidos/{order_id}/itens",
            json={"produto_id": product_id, "quantidade": 1, "preco_unitario": "0.01"},
        ).status_code
        == 422
    )
    assert client.post("/pedidos", json={"valor_total": "0.01"}).status_code == 422
    assert (
        client.post(
            "/produtos",
            json={"nome": "Frango", "preco": 12.50, "tipo_estoque": "frango"},
        ).status_code
        == 422
    )


def test_item_uses_catalog_price_snapshot(client, monkeypatch):
    order_id, product_id = uuid4(), uuid4()
    inserted = []

    def fake_fetch_one(_conn, query, params=()):
        if "FROM public.pedidos" in query:
            return {"id": order_id, "status": "rascunho"}
        if "FROM public.produtos" in query:
            return {"id": product_id, "preco": Decimal("37.90"), "ativo": True}
        if "INSERT INTO public.itens_pedido" in query:
            inserted.append(params)
            return {"id": uuid4(), "pedido_id": order_id, "preco_unitario": params[3]}
        raise AssertionError(query)

    monkeypatch.setattr(orders, "fetch_one", fake_fetch_one)
    response = client.post(
        f"/pedidos/{order_id}/itens",
        json={"produto_id": str(product_id), "quantidade": 2},
    )
    assert response.status_code == 201
    assert inserted[0][3] == Decimal("37.90")
    assert response.json()["preco_unitario"] == "37.90"


def test_delivery_schedule_must_be_today_and_timezone_aware(client):
    future = datetime.now(SAO_PAULO) + timedelta(days=1)
    response = client.post(
        "/pedidos",
        json={"tipo_entrega": "delivery", "horario_agendado": future.isoformat()},
    )
    assert response.status_code == 422
    response = client.post("/pedidos", json={"horario_agendado": "2026-11-28T18:00:00"})
    assert response.status_code == 422


def test_repeated_preparation_cannot_debit_stock_twice(client, monkeypatch):
    calls = []

    def fake_fetch_one(_conn, query, params=()):
        calls.append(query)
        return {"id": params[0], "status": "em_preparacao", "tipo_entrega": "retirada"}

    monkeypatch.setattr(orders, "fetch_one", fake_fetch_one)
    response = client.post(f"/pedidos/{uuid4()}/preparar")
    assert response.status_code == 409
    assert len(calls) == 1


def test_prepare_order_marks_order_as_ready_immediately(client, monkeypatch):
    order_id = uuid4()
    queries = []

    def fake_fetch_one(_conn, query, params=()):
        queries.append(query)
        if "horario_liberado" in query:
            return {
                "id": order_id,
                "status": "confirmado",
                "tipo_entrega": "retirada",
                "horario_liberado": True,
            }
        if "SELECT public.iniciar_preparacao" in query:
            return {"iniciar_preparacao": None}
        if "UPDATE public.pedidos SET status = 'pronto'" in query:
            return {"id": order_id}
        if "LEFT JOIN public.clientes" in query:
            return {
                "id": order_id,
                "numero": 5,
                "status": "pronto",
                "tipo_entrega": "retirada",
                "origem": "presencial",
                "taxa_entrega": Decimal("0.00"),
                "valor_total": Decimal("44.90"),
            }
        raise AssertionError(query)

    monkeypatch.setattr(orders, "fetch_one", fake_fetch_one)
    monkeypatch.setattr(orders, "fetch_all", lambda _conn, _q, _p=(): [])
    response = client.post(f"/pedidos/{order_id}/preparar")
    assert response.status_code == 200
    assert response.json()["status"] == "pronto"
    assert any("iniciar_preparacao" in q for q in queries)
    assert any("SET status = 'pronto'" in q for q in queries)


def test_payment_cannot_exceed_order_total(client, monkeypatch):
    def fake_fetch_one(_conn, query, params=()):
        if "FROM public.pedidos" in query:
            return {
                "id": params[0],
                "status": "confirmado",
                "valor_total": Decimal("30.00"),
            }
        if "FROM public.pagamentos" in query:
            return {"valor": Decimal("25.00")}
        raise AssertionError(query)

    monkeypatch.setattr(payments, "fetch_one", fake_fetch_one)
    response = client.post(
        f"/pedidos/{uuid4()}/pagamentos", json={"forma": "pix", "valor": "10.00"}
    )
    assert response.status_code == 409


def test_stock_adjustment_requires_reason(client):
    response = client.post(
        "/estoque/movimentacoes",
        json={
            "produto_id": str(uuid4()),
            "destino": "frangueira",
            "quantidade": 2,
            "tipo": "ajuste",
        },
    )
    assert response.status_code == 422


def test_confirmed_order_can_add_item_and_reconfirm_reservations(client, monkeypatch):
    order_id, product_id = uuid4(), uuid4()
    queries = []

    def fake_fetch_one(_conn, query, params=()):
        queries.append(query)
        if "SELECT * FROM public.pedidos WHERE id = %s FOR UPDATE" in query:
            return {
                "id": order_id,
                "status": "confirmado",
                "confirmado_em": datetime.now(SAO_PAULO),
            }
        if "UPDATE public.pedidos SET status = 'rascunho'" in query:
            return {"id": order_id}
        if "FROM public.produtos" in query:
            return {"id": product_id, "preco": Decimal("44.90"), "ativo": True}
        if "INSERT INTO public.itens_pedido" in query:
            return {
                "id": uuid4(),
                "pedido_id": order_id,
                "produto_id": product_id,
                "quantidade": params[2],
                "preco_unitario": params[3],
                "observacoes": params[4],
            }
        if "SELECT count(*) AS total FROM public.itens_pedido" in query:
            return {"total": 2}
        if "SELECT public.confirmar_pedido" in query:
            return {"confirmar_pedido": None}
        if "UPDATE public.pedidos SET confirmado_em" in query:
            return {"id": order_id}
        raise AssertionError(query)

    monkeypatch.setattr(orders, "fetch_one", fake_fetch_one)
    monkeypatch.setattr(orders, "fetch_all", lambda _conn, _q, _p=(): [])
    response = client.post(
        f"/pedidos/{order_id}/itens",
        json={"produto_id": str(product_id), "quantidade": 1, "observacoes": "Cortado"},
    )
    assert response.status_code == 201
    assert response.json()["observacoes"] == "Cortado"
    assert any("confirmar_pedido" in q for q in queries)


def test_create_order_requires_customer_name_and_delivery_phone_and_address(client):
    assert client.post("/pedidos", json={"tipo_entrega": "retirada"}).status_code == 422
    assert (
        client.post(
            "/pedidos",
            json={
                "cliente_nome": "Lucas",
                "tipo_entrega": "delivery",
                "endereco_entrega": "Rua A, 10",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/pedidos",
            json={
                "cliente_nome": "Lucas",
                "cliente_telefone": "22999999999",
                "tipo_entrega": "delivery",
            },
        ).status_code
        == 422
    )


def test_depart_and_conclude_require_payment_except_delivery_card(client, monkeypatch):
    order_id = uuid4()
    updated_statuses = []

    def fake_fetch_one(_conn, query, params=()):
        if "SELECT id, status, tipo_entrega, valor_total FROM public.pedidos" in query:
            return {
                "id": order_id,
                "status": "pronto",
                "tipo_entrega": "delivery",
                "valor_total": Decimal("50.00"),
            }
        if "LEFT JOIN public.clientes" in query:
            return {
                "id": order_id,
                "numero": 9,
                "status": updated_statuses[-1] if updated_statuses else "pronto",
                "tipo_entrega": "delivery",
                "origem": "whatsapp",
                "taxa_entrega": Decimal("5.00"),
                "valor_total": Decimal("50.00"),
            }
        raise AssertionError(query)

    monkeypatch.setattr(orders, "fetch_one", fake_fetch_one)
    monkeypatch.setattr(
        orders,
        "update_fields",
        lambda _conn, _table, _id, values: updated_statuses.append(values["status"]) or {},
    )

    # Sem pagamento registrado -> bloqueado (409)
    monkeypatch.setattr(orders, "fetch_all", lambda _conn, _q, _p=(): [])
    assert client.post(f"/pedidos/{order_id}/sair").status_code == 409

    # Com cartão pendente (maquininha na entrega) -> permitido e já marca como concluido!
    def fake_fetch_all_with_card(_conn, query, _p=()):
        if "FROM public.pagamentos" in query:
            return [{"forma": "cartao", "valor": Decimal("50.00"), "status": "pendente"}]
        return []

    monkeypatch.setattr(orders, "fetch_all", fake_fetch_all_with_card)
    res = client.post(f"/pedidos/{order_id}/sair")
    assert res.status_code == 200
    assert res.json()["status"] == "concluido"
    assert updated_statuses == ["concluido"]


def test_zero_stock_clears_available_units_and_preserves_reserved(client, monkeypatch):
    prod_a, prod_b = uuid4(), uuid4()
    moved = []

    monkeypatch.setattr(
        stock,
        "fetch_all",
        lambda _conn, _q, _p=(): [
            {
                "estoque_id": uuid4(),
                "produto_id": prod_a,
                "nome": "Frango Assado",
                "local": "frangueira",
                "quantidade_fisica": 10,
                "reservados": 2,
                "sem_reserva": 8,
            },
            {
                "estoque_id": uuid4(),
                "produto_id": prod_b,
                "nome": "Feijão Tropeiro",
                "local": "geral",
                "quantidade_fisica": 5,
                "reservados": 0,
                "sem_reserva": 5,
            },
        ],
    )

    def fake_fetch_one(_conn, query, params=()):
        assert "movimentar_estoque" in query
        moved.append(params)
        return {"id": uuid4()}

    monkeypatch.setattr(stock, "fetch_one", fake_fetch_one)
    res = client.post("/estoque/zerar", json={"motivo": "Fechamento do dia"})
    assert res.status_code == 200
    assert res.json() == {
        "itens_zerados": 2,
        "unidades_removidas": 13,
        "unidades_mantidas_por_reserva": 2,
    }
    assert moved == [
        (prod_a, "frangueira", 8, "Fechamento do dia"),
        (prod_b, "geral", 5, "Fechamento do dia"),
    ]


def test_stock_movements_defaults_to_today_and_limits_to_14_days(client, monkeypatch):
    today = datetime.now(SAO_PAULO).date()
    captured = []

    def fake_fetch_all(_conn, _query, params=()):
        captured.append(params)
        return []

    monkeypatch.setattr(stock, "fetch_all", fake_fetch_all)

    # Padrão: dia atual
    res_today = client.get("/estoque/movimentacoes")
    assert res_today.status_code == 200
    assert captured[-1][2].date() == today
    assert captured[-1][3].date() == today + timedelta(days=1)

    # 14 dias atrás: permitido
    day_14 = today - timedelta(days=14)
    res_14 = client.get(f"/estoque/movimentacoes?data={day_14.isoformat()}")
    assert res_14.status_code == 200
    assert captured[-1][2].date() == day_14

    # 15 dias atrás: rejeitado (422)
    day_15 = today - timedelta(days=15)
    assert client.get(f"/estoque/movimentacoes?data={day_15.isoformat()}").status_code == 422

    # Data futura: rejeitado (422)
    tomorrow = today + timedelta(days=1)
    assert client.get(f"/estoque/movimentacoes?data={tomorrow.isoformat()}").status_code == 422




