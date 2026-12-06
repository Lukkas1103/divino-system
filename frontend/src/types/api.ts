export type StockType = "frango" | "geral" | "sem_controle";
export type Place = "congelado" | "frangueira" | "geral";
export type MovementType = "entrada" | "saida" | "transferencia" | "ajuste" | "preparacao";
export type OrderOrigin = "presencial" | "telefone" | "whatsapp";
export type DeliveryType = "retirada" | "delivery";
export type OrderStatus =
  | "rascunho"
  | "confirmado"
  | "em_preparacao"
  | "pronto"
  | "saiu_para_entrega"
  | "concluido"
  | "cancelado";
export type ReservaStatus = "ativa" | "consumida" | "cancelada";
export type PaymentMethod = "pix" | "cartao" | "dinheiro";
export type PaymentStatus = "pendente" | "confirmado" | "cancelado" | "estornado";

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

export interface AuthUser {
  id: string;
}

export interface HealthResponse {
  api: string;
  database: string;
}

export interface DashboardStatusCount {
  status: OrderStatus;
  quantidade: number;
}

export interface ChickenSummary {
  congelados: number;
  frangueira: number;
  reservados: number;
  sem_reserva: number;
}

export interface DashboardBadges {
  fila: number;
  pendencias_pagamento: number;
}

export interface DashboardResponse {
  pedidos_abertos: DashboardStatusCount[];
  frangos: ChickenSummary;
  badges?: DashboardBadges;
}

export interface Product {
  id: string;
  nome: string;
  descricao: string | null;
  preco: string;
  tipo_estoque: StockType;
  ativo: boolean;
  criado_em: string;
}

export interface ProductCreateInput {
  nome: string;
  descricao: string | null;
  preco: string;
  tipo_estoque: StockType;
  ativo: boolean;
}

export interface ProductPatchInput {
  nome?: string;
  descricao?: string | null;
  preco?: string;
  tipo_estoque?: StockType;
  ativo?: boolean;
}

export interface StockAvailability {
  estoque_id: string;
  produto_id: string;
  nome: string;
  tipo_estoque: StockType;
  local: Place;
  quantidade_fisica: number;
  reservados: number;
  sem_reserva: number;
}

export interface StockMovement {
  id: string;
  produto_id: string;
  origem: Place | null;
  destino: Place | null;
  quantidade: number;
  tipo: MovementType;
  pedido_id: string | null;
  motivo: string | null;
  criado_em: string;
}

export interface MovementCreateInput {
  produto_id: string;
  origem: Place | null;
  destino: Place | null;
  quantidade: number;
  tipo: "entrada" | "saida" | "transferencia" | "ajuste";
  motivo: string | null;
}

export interface StockZeroInput {
  produto_id?: string | null;
  local?: Place | null;
  motivo?: string | null;
}

export interface StockZeroResult {
  itens_zerados: number;
  unidades_removidas: number;
  unidades_mantidas_por_reserva: number;
}

export interface Customer {
  id: string;
  nome: string;
  telefone: string | null;
  criado_em: string;
  ultimo_endereco?: string | null;
}

export interface CustomerInput {
  nome: string;
  telefone: string | null;
}

export interface OrderItem {
  id: string;
  pedido_id: string;
  produto_id: string;
  produto_nome: string;
  quantidade: number;
  preco_unitario: string;
  com_acompanhamentos: boolean | null;
  observacoes: string | null;
  reserva_status: ReservaStatus | null;
  quantidade_reservada: number | null;
}

export interface OrderSummary {
  id: string;
  numero: number;
  cliente_id: string | null;
  cliente_nome?: string | null;
  cliente_telefone?: string | null;
  origem: OrderOrigin;
  tipo_entrega: DeliveryType;
  status: OrderStatus;
  endereco_entrega: string | null;
  horario_agendado: string | null;
  taxa_entrega: string;
  valor_total: string;
  valor_pago: string;
  valor_cartao_pendente?: string;
  cartao_pendente_id?: string | null;
  observacoes: string | null;
  criado_em: string;
  confirmado_em: string | null;
  inicio_preparacao_em: string | null;
  cancelado_em: string | null;
  itens?: OrderItem[];
}

export interface Payment {
  id: string;
  pedido_id: string;
  forma: PaymentMethod;
  valor: string;
  status: PaymentStatus;
  pago_em: string | null;
  criado_em: string;
}

export interface OrderDetail extends OrderSummary {
  itens: OrderItem[];
  pagamentos: Payment[];
  valor_estimado: string;
  aviso_pagamento?: string;
}

export interface ItemCreateInput {
  produto_id: string;
  quantidade: number;
  observacoes: string | null;
  com_acompanhamentos?: boolean | null;
}

export interface ItemPatchInput {
  quantidade?: number;
  observacoes?: string | null;
  com_acompanhamentos?: boolean;
}

export interface InitialPaymentInput {
  forma: PaymentMethod;
  confirmado: boolean;
}

export interface OrderCreateInput {
  cliente_id: string | null;
  cliente_nome?: string | null;
  cliente_telefone?: string | null;
  origem: OrderOrigin;
  tipo_entrega: DeliveryType;
  endereco_entrega: string | null;
  horario_agendado: string | null;
  taxa_entrega: string;
  observacoes: string | null;
  itens?: ItemCreateInput[];
  confirmar?: boolean;
  pagamento_inicial?: InitialPaymentInput | null;
}

export interface DailySummary {
  data: string;
  total_pedidos: number;
  total_vendido: string;
  total_pix_confirmado: string;
  total_cartao_confirmado: string;
  total_dinheiro_confirmado?: string;
  total_cartao_pendente: string;
  total_a_receber: string;
  frangos_vendidos: number;
}

export interface OrderPatchInput {
  cliente_id?: string | null;
  cliente_nome?: string | null;
  cliente_telefone?: string | null;
  origem?: OrderOrigin;
  tipo_entrega?: DeliveryType;
  endereco_entrega?: string | null;
  horario_agendado?: string | null;
  taxa_entrega?: string;
  observacoes?: string | null;
}

export interface PaymentCreateInput {
  forma: PaymentMethod;
  valor: string;
  confirmado: boolean;
}

export interface PaymentPatchInput {
  status: "confirmado" | "cancelado" | "estornado";
}

export interface QueueEntry {
  id: string;
  numero: number;
  origem?: OrderOrigin;
  cliente_id?: string | null;
  cliente_nome?: string | null;
  cliente_telefone?: string | null;
  tipo_entrega: DeliveryType;
  status: OrderStatus;
  horario_agendado: string | null;
  horario_previsto_preparacao: string | null;
  endereco_entrega: string | null;
  observacoes: string | null;
  taxa_entrega?: string;
  valor_total?: string;
  valor_pago?: string;
  valor_cartao_pendente?: string;
  itens?: OrderItem[];
}
