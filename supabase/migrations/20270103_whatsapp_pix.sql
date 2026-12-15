-- Pix (Sicoob): cobrança gerada pelo atendente depois de revisar o pedido. Fica no próprio pedido (uma cobrança aberta por vez).
-- pix_status: ativa (aguardando o cliente pagar) · paga · expirada · cancelada. Pago => o pedido é liberado sozinho ao Automatiza.
alter table wa_pedidos
  add column if not exists pix_txid text,
  add column if not exists pix_status text check (pix_status in ('ativa','paga','expirada','cancelada')),
  add column if not exists pix_valor numeric(10,2),
  add column if not exists pix_copia_cola text,
  add column if not exists pix_expira_em timestamptz,
  add column if not exists pix_pago_em timestamptz,
  add column if not exists pix_e2e text,
  add column if not exists pix_cobrado_por uuid,
  add column if not exists pix_erro text;
create unique index if not exists wa_pedidos_pix_txid_idx on wa_pedidos(pix_txid) where pix_txid is not null;
create index if not exists wa_pedidos_pix_ativa_idx on wa_pedidos(pix_expira_em) where pix_status = 'ativa';
