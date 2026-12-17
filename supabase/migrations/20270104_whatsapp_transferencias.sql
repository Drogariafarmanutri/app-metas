-- Pedido do BOTFARMANUTRI com item de produto que só tem estoque numa filial que não seja a Matriz: como o
-- Automatiza cancela sozinho qualquer pré-venda remota manual ligada a pedido_ecommerce (confirmado em 17/12/2026),
-- o robô não tenta mais criar a pré-venda direto -- só registra que a loja de origem precisa confirmar a
-- solicitação de transferência pela tela do Automatiza (produto e quantidade já aparecem prontos ali, só falta
-- o clique de confirmar). O aviso aparece na tela do bot (atendimento) e na Farmanutri TV, sem WhatsApp.
-- Nome "_estoque" para não colidir com a tabela wa_transferencias já existente (transferência de conversas entre
-- atendentes, ver 2026121602_whatsapp_transferir_cancelar.sql).
create table if not exists wa_transferencias_estoque (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references wa_pedidos(id),
  filial_origem int not null,   -- loja que tem o estoque e precisa confirmar a transferência
  filial_destino int not null,  -- loja que vai vender (normalmente a Matriz)
  codigo_mercadoria int not null,
  descricao text not null,
  quantidade numeric not null,
  status text not null default 'pendente',  -- pendente -> confirmada
  criado_em timestamptz not null default now(),
  confirmado_em timestamptz,
  nota_numero text
);
create index if not exists wa_transferencias_estoque_status_idx on wa_transferencias_estoque (status);
create index if not exists wa_transferencias_estoque_pedido_idx on wa_transferencias_estoque (pedido_id);
