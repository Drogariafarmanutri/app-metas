-- Produtos que o cliente costuma comprar (lidos do Automatiza pelo robô robos/produtos/sincronizar_habituais.py).
-- Só existe linha para telefones que já conversaram com o bot. Quando a conversa vai para um vendedor, o cliente recebe uma lista para repor o que costuma levar.
create table if not exists wa_habituais (
  telefone text primary key,
  itens jsonb not null default '[]'::jsonb,   -- [{product_id, nome, compras, ultima}]
  atualizado_em timestamptz not null default now()
);
alter table wa_habituais enable row level security; -- sem política: só as Edge Functions (service role) leem e gravam
alter table wa_conversas add column if not exists enviou_habituais_em timestamptz;
insert into wa_config (chave, valor) values ('habituais_ativo', 'sim') on conflict (chave) do nothing;
