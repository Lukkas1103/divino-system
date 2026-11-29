import logging

from fastapi import Request
from fastapi.responses import JSONResponse
from psycopg import Error, OperationalError
from psycopg_pool import PoolTimeout

logger = logging.getLogger(__name__)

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


async def postgres_error_handler(_: Request, exc: Error):
    message = getattr(exc.diag, "message_primary", None)
    if message in BUSINESS_ERRORS:
        status, detail = BUSINESS_ERRORS[message]
    elif exc.sqlstate == "P0002":
        status, detail = 404, "Registro não encontrado"
    elif exc.sqlstate == "23503":
        status, detail = 422, "Referência inexistente"
    elif exc.sqlstate == "23505":
        status, detail = 409, "Registro duplicado"
    elif exc.sqlstate == "23514":
        status, detail = 422, "Dados incompatíveis com as regras do banco"
    elif isinstance(exc, OperationalError):
        status, detail = 503, "Banco de dados indisponível"
    else:
        logger.error(
            "Falha inesperada no PostgreSQL",
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        status, detail = 500, "Falha interna no banco de dados"
    return JSONResponse(status_code=status, content={"detail": detail})


async def pool_error_handler(_: Request, exc: PoolTimeout):
    logger.error("Pool de conexões indisponível: %s", type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": "Banco de dados indisponível"})
