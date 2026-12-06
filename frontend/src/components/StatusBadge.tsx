import type {
  DeliveryType,
  MovementType,
  OrderOrigin,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Place,
  ReservaStatus,
  StockType,
} from "../types/api";

const ORDER_STATUS_META: Record<OrderStatus, { label: string; classes: string }> = {
  rascunho: { label: "Rascunho", classes: "bg-stone-200 text-stone-800 border-stone-300" },
  confirmado: { label: "Confirmado", classes: "bg-sky-100 text-sky-900 border-sky-200" },
  em_preparacao: { label: "Em preparação", classes: "bg-amber-100 text-amber-950 border-amber-300" },
  pronto: { label: "Pronto", classes: "bg-emerald-100 text-emerald-900 border-emerald-200" },
  saiu_para_entrega: {
    label: "Saiu p/ entrega",
    classes: "bg-indigo-100 text-indigo-900 border-indigo-200",
  },
  concluido: { label: "Concluído", classes: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  cancelado: { label: "Cancelado", classes: "bg-rose-100 text-rose-900 border-rose-200" },
};

const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; classes: string }> = {
  pendente: { label: "Pendente", classes: "bg-amber-100 text-amber-950 border-amber-300" },
  confirmado: { label: "Pago", classes: "bg-emerald-100 text-emerald-900 border-emerald-200" },
  cancelado: { label: "Cancelado", classes: "bg-stone-200 text-stone-700 border-stone-300" },
  estornado: { label: "Estornado", classes: "bg-rose-100 text-rose-900 border-rose-200" },
};

const DELIVERY_META: Record<DeliveryType, { label: string; classes: string }> = {
  retirada: { label: "Retirada", classes: "bg-emerald-100 text-emerald-950 border-emerald-300" },
  delivery: { label: "Delivery", classes: "bg-[#FEF3C7] text-[#92400E] border-[#F5B82E]" },
};

const ORIGIN_LABEL: Record<OrderOrigin, string> = {
  presencial: "Balcão",
  telefone: "Telefone",
  whatsapp: "WhatsApp",
};

const STOCK_TYPE_LABEL: Record<StockType, string> = {
  frango: "Frango",
  geral: "Geral",
  sem_controle: "Sem controle",
};

const PLACE_LABEL: Record<Place, string> = {
  congelado: "Congelado",
  frangueira: "Frangueira",
  geral: "Geral",
};

const MOVEMENT_META: Record<MovementType, { label: string; classes: string }> = {
  entrada: { label: "Entrada", classes: "bg-emerald-100 text-emerald-900 border-emerald-200" },
  saida: { label: "Saída", classes: "bg-rose-100 text-rose-900 border-rose-200" },
  transferencia: {
    label: "Abastecimento",
    classes: "bg-amber-100 text-amber-950 border-amber-300",
  },
  ajuste: { label: "Ajuste", classes: "bg-sky-100 text-sky-900 border-sky-200" },
  preparacao: { label: "Preparação", classes: "bg-orange-100 text-orange-950 border-orange-200" },
};

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  pix: "Pix",
  cartao: "Cartão",
  dinheiro: "Dinheiro",
};

const RESERVA_LABEL: Record<ReservaStatus, { label: string; classes: string }> = {
  ativa: { label: "Reservado", classes: "bg-sky-100 text-sky-900 border-sky-200" },
  consumida: { label: "Baixado", classes: "bg-emerald-100 text-emerald-900 border-emerald-200" },
  cancelada: { label: "Liberado", classes: "bg-stone-200 text-stone-700 border-stone-300" },
};

function Badge({ label, classes }: { label: string; classes: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-tight ${classes}`}
    >
      {label}
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const meta = ORDER_STATUS_META[status];
  return <Badge label={meta.label} classes={meta.classes} />;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const meta = PAYMENT_STATUS_META[status];
  return <Badge label={meta.label} classes={meta.classes} />;
}

export function DeliveryBadge({ type }: { type: DeliveryType }) {
  const meta = DELIVERY_META[type];
  return <Badge label={meta.label} classes={meta.classes} />;
}

export function MovementBadge({ type }: { type: MovementType }) {
  const meta = MOVEMENT_META[type];
  return <Badge label={meta.label} classes={meta.classes} />;
}

export function ReservaBadge({ status }: { status: ReservaStatus | null }) {
  if (!status) {
    return null;
  }
  const meta = RESERVA_LABEL[status];
  return <Badge label={meta.label} classes={meta.classes} />;
}

export function getOriginLabel(origin: OrderOrigin): string {
  return ORIGIN_LABEL[origin];
}

export function getStockTypeLabel(stockType: StockType): string {
  return STOCK_TYPE_LABEL[stockType];
}

export function getPlaceLabel(place: Place | null): string {
  return place ? PLACE_LABEL[place] : "—";
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  return PAYMENT_METHOD_LABEL[method];
}

export function getOrderStatusLabel(status: OrderStatus): string {
  return ORDER_STATUS_META[status].label;
}
