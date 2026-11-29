from fastapi import HTTPException

try:
    from pg8000 import dbapi
except ImportError:  # pragma: no cover
    dbapi = None


BUSINESS_ERRORS = {
    "Movimentação inválida": (422, "Movimentação inválida"),
    "Tipo ou motivo da movimentação inválido": (
        422,
        "Tipo ou motivo da movimentação inválido",
    ),
    "Produto sem controle de estoque": (422, "Produto sem controle de estoque"),
    "Local incompatível com o produto": (422, "Local incompatível com o produto"),
    "Estoque livre insuficiente": (409, "Estoque livre insuficiente"),
    "Produto sem estoque disponível": (409, "Produto sem estoque disponível"),
    "Divergência de estoque": (409, "Divergência de estoque"),
    "Pedido precisa estar em rascunho": (409, "Pedido precisa estar em rascunho"),
    "Pedido precisa estar confirmado": (409, "Pedido precisa estar confirmado"),
    "Agendamentos somente para o mesmo dia": (
        422,
        "Agendamento permitido somente para hoje",
    ),
    "Endereço obrigatório para entrega": (422, "Endereço obrigatório para entrega"),
    "Pedido sem itens": (422, "Pedido sem itens"),
    "Produto inativo": (422, "Produto inativo"),
    "Cancelamento após retirada requer tratamento manual": (
        409,
        "Cancelamento após retirada requer tratamento manual",
    ),
    "Itens de pedido confirmado não podem ser editados diretamente": (
        409,
        "Itens de pedido confirmado não podem ser editados",
    ),
}


def database_exception_to_http(exc: Exception) -> HTTPException | None:
    """Translate PostgreSQL errors from pg8000 and the local psycopg pool."""
    module = type(exc).__module__
    is_pg8000 = dbapi is not None and isinstance(exc, dbapi.Error)
    is_database_error = is_pg8000 or module.startswith("psycopg")
    is_pool_timeout = type(exc).__name__ == "PoolTimeout"
    if not is_database_error and not is_pool_timeout:
        return None

    fields = exc.args[0] if exc.args and isinstance(exc.args[0], dict) else {}
    message = fields.get("M")
    sqlstate = fields.get("C")

    diag = getattr(exc, "diag", None)
    message = message or getattr(diag, "message_primary", None)
    sqlstate = sqlstate or getattr(exc, "sqlstate", None)

    if message in BUSINESS_ERRORS:
        status, detail = BUSINESS_ERRORS[message]
    elif sqlstate == "P0002":
        status, detail = 404, "Registro não encontrado"
    elif sqlstate == "23503":
        status, detail = 422, "Referência inexistente"
    elif sqlstate == "23505":
        status, detail = 409, "Registro duplicado"
    elif sqlstate == "23514":
        status, detail = 422, "Dados incompatíveis com as regras do banco"
    elif (
        (dbapi is not None and isinstance(exc, (dbapi.InterfaceError, dbapi.OperationalError)))
        or type(exc).__name__ in {"InterfaceError", "OperationalError"}
        or is_pool_timeout
    ):
        status, detail = 503, "Banco de dados indisponível"
    else:
        status, detail = 500, "Falha interna no banco de dados"

    return HTTPException(status_code=status, detail=detail)
