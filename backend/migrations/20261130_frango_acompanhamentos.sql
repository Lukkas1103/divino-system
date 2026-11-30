-- Aplicada no Supabase em 30/11/2026. Preserva os pedidos antigos.
alter table public.itens_pedido
  add column if not exists com_acompanhamentos boolean;

-- Catálogo: Frango Assado (id 1a45100d-f496-48a7-b2b5-3fd138ab6924)
-- passou a R$ 44,90. A API desconta R$ 6,90 quando o conjunto
-- batata + farofa é desmarcado. O combo antigo foi desativado.
-- Nove unidades foram realocadas pelo RPC movimentar_estoque;
-- uma unidade ficou vinculada à reserva ativa do produto antigo.
