from datetime import datetime
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from psycopg import sql

SAO_PAULO = ZoneInfo("America/Sao_Paulo")


def as_json(value):
    """Keep NUMERIC values exact in API responses."""
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, list):
        return [as_json(item) for item in value]
    if isinstance(value, dict):
        return {key: as_json(item) for key, item in value.items()}
    return value


def require_row(row: dict | None, name: str = "Registro") -> dict:
    if row is None:
        raise HTTPException(status_code=404, detail=f"{name} não encontrado")
    return row


def update_fields(conn, table: str, record_id: UUID, values: dict) -> dict:
    """Update only an explicit, validated set of columns."""
    if not values:
        raise HTTPException(status_code=422, detail="Nenhuma alteração informada")
    columns = [sql.SQL("{} = %s").format(sql.Identifier(key)) for key in values]
    statement = sql.SQL("UPDATE public.{} SET {} WHERE id = %s RETURNING *").format(
        sql.Identifier(table), sql.SQL(", ").join(columns)
    )
    with conn.cursor() as cur:
        cur.execute(statement, (*values.values(), record_id))
        return require_row(cur.fetchone())


def validate_schedule(value: datetime | None) -> None:
    if value is None:
        return
    now = datetime.now(SAO_PAULO)
    local = value.astimezone(SAO_PAULO)
    if local.date() != now.date():
        raise HTTPException(
            status_code=422,
            detail="Agendamento permitido somente para hoje em São Paulo",
        )
    if local <= now:
        raise HTTPException(status_code=422, detail="Horário agendado já passou")
