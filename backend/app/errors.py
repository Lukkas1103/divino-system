from fastapi import HTTPException
from pg8000 import dbapi


BUSINESS_ERRORS = {
    "Movimenta��o inv�lida": (422, "Movimenta��o inv�lida"),
    "Tipo ou motivo da movimenta��o inv�lido": (
        422,
        "Tipo ou motivo da movimenta��o inv�lido",
    ),
    "Produto sem controle de estoque": (422, "Produto sem controle de estoque"),
    "Local incompat�vel com o produto": (422, "Local incompat�vel com o produto"),
    "Estoque livre insuficiente": (409, "Estoque livre insuficiente"),
    "Produto sem estoque dispon�vel": (409, "Produto sem estoque dispon�vel"),
    "Diverg�ncia de estoque": (409, "Diverg�ncia de estoque"),
    "Pedido precisa estar em rascunho": (409, "Pedido precisa estar em rascunho"),
    "Pedido precisa estar confirmado": (409, "Pedido precisa estar confirmado"),
    "Agendamentos somente para o mesmo dia": (
        422,
        "Agendamento permitido somente para hoje",
    ),
    "Endere�o obrigat�rio para entrega": (422, "Endere�o obrigat�rio para entrega"),
    "Pedido sem itens": (422, "Pedido sem itens"),
    "Produto inativo": (422, "Produto inativo"),
    "Cancelamento ap�s retirada requer tratamento manual": (
        409,
        "Cancelamento ap�s retirada requer tratamento manual",
    ),
    "Itens de pedido confirmado n�o podem ser editados diretamente": (
        409,
        "Itens de pedido confirmado n�o podem ser editados",
    ),
}


def database_exception_to_http(exc: Exception) -> HTTPException | None:
    """Translate PostgreSQL errors from pg8000 and the local psycopg pool."""
    module = type(exc).__module__
    is_database_error = isinstance(exc, dbapi.Error) or module.startswith("psycopg")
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
        status, detail = 404, "Registro n�o encontrado"
    elif sqlstate == "23503":
        status, detail = 422, "Refer�ncia inexistente"
    elif sqlstate == "23505":
        status, detail = 409, "Registro duplicado"
    elif sqlstate == "23514":
        status, detail = 422, "Dados incompat�veis com as regras do banco"
    elif (
        isinstance(exc, (dbapi.InterfaceError, dbapi.OperationalError))
        or type(exc).__name__ in {"InterfaceError", "OperationalError"}
        or is_pool_timeout
    ):
        status, detail = 503, "Banco de dados indispon�vel"
    else:
        status, detail = 500, "Falha interna no banco de dados"

    return HTTPException(status_code=status, detail=detail)
