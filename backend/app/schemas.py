from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)


def no_float(value):
    if isinstance(value, (float, bool)):
        raise ValueError("Informe valores monetários como texto decimal, por exemplo '12.50'")
    return value


Money = Annotated[
    Decimal,
    BeforeValidator(no_float),
    Field(ge=0, max_digits=12, decimal_places=2),
]
PositiveMoney = Annotated[
    Decimal,
    BeforeValidator(no_float),
    Field(gt=0, max_digits=12, decimal_places=2),
]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
StockType = Literal["frango", "geral", "sem_controle"]
Place = Literal["congelado", "frangueira", "geral"]
OrderStatus = Literal[
    "rascunho",
    "confirmado",
    "em_preparacao",
    "pronto",
    "saiu_para_entrega",
    "concluido",
    "cancelado",
]


class InputModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LoginIn(InputModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1)


class RefreshIn(InputModel):
    refresh_token: str = Field(min_length=1)


class CustomerCreate(InputModel):
    nome: Name
    telefone: str | None = Field(default=None, max_length=40)


class CustomerPatch(InputModel):
    nome: Name | None = None
    telefone: str | None = Field(default=None, max_length=40)


class ProductCreate(InputModel):
    nome: Name
    descricao: str | None = None
    preco: Money
    tipo_estoque: StockType = "geral"
    ativo: bool = True


class ProductPatch(InputModel):
    nome: Name | None = None
    descricao: str | None = None
    preco: Money | None = None
    tipo_estoque: StockType | None = None
    ativo: bool | None = None


class MovementCreate(InputModel):
    produto_id: UUID
    origem: Place | None = None
    destino: Place | None = None
    quantidade: int = Field(gt=0)
    tipo: Literal["entrada", "saida", "transferencia", "ajuste"]
    motivo: str | None = None

    @model_validator(mode="after")
    def validate_route(self):
        pair = (self.origem, self.destino)
        if self.tipo == "entrada" and (self.origem is not None or self.destino is None):
            raise ValueError("Entrada exige destino e não aceita origem")
        if self.tipo == "saida" and (self.origem is None or self.destino is not None):
            raise ValueError("Saída exige origem e não aceita destino")
        if self.tipo == "transferencia" and pair != ("congelado", "frangueira"):
            raise ValueError("Transferência permitida somente de congelado para frangueira")
        if self.tipo == "ajuste" and ((self.origem is None) == (self.destino is None)):
            raise ValueError("Ajuste exige exatamente uma origem ou um destino")
        if self.tipo in ("ajuste", "saida") and not (self.motivo and self.motivo.strip()):
            raise ValueError("Informe o motivo da saída ou correção")
        return self


class StockZeroIn(InputModel):
    produto_id: UUID | None = None
    local: Place | None = None
    motivo: str | None = Field(default=None, max_length=300)


class ItemCreate(InputModel):
    produto_id: UUID
    quantidade: int = Field(gt=0)
    observacoes: str | None = None
    com_acompanhamentos: bool | None = None


class ItemPatch(InputModel):
    quantidade: int | None = Field(default=None, gt=0)
    observacoes: str | None = None
    com_acompanhamentos: bool | None = None


class InitialPaymentCreate(InputModel):
    forma: Literal["pix", "cartao", "dinheiro"]
    confirmado: bool = False


class OrderCreate(InputModel):
    cliente_id: UUID | None = None
    cliente_nome: Name | None = None
    cliente_telefone: str | None = Field(default=None, max_length=40)
    origem: Literal["presencial", "telefone", "whatsapp"] = "presencial"
    tipo_entrega: Literal["retirada", "delivery"] = "retirada"
    endereco_entrega: str | None = None
    horario_agendado: datetime | None = None
    taxa_entrega: Money = Decimal(0)
    observacoes: str | None = None
    itens: list[ItemCreate] | None = None
    confirmar: bool = False
    pagamento_inicial: InitialPaymentCreate | None = None

    @field_validator("horario_agendado")
    @classmethod
    def timezone_required(cls, value):
        if value is not None and (value.tzinfo is None or value.utcoffset() is None):
            raise ValueError("Informe fuso horário no agendamento")
        return value


class OrderPatch(InputModel):
    cliente_id: UUID | None = None
    cliente_nome: Name | None = None
    cliente_telefone: str | None = Field(default=None, max_length=40)
    origem: Literal["presencial", "telefone", "whatsapp"] | None = None
    tipo_entrega: Literal["retirada", "delivery"] | None = None
    endereco_entrega: str | None = None
    horario_agendado: datetime | None = None
    taxa_entrega: Money | None = None
    observacoes: str | None = None

    @field_validator("horario_agendado")
    @classmethod
    def timezone_required(cls, value):
        return OrderCreate.timezone_required(value)


class PaymentCreate(InputModel):
    forma: Literal["pix", "cartao", "dinheiro"]
    valor: PositiveMoney
    confirmado: bool = False


class PaymentPatch(InputModel):
    status: Literal["confirmado", "cancelado", "estornado"]
