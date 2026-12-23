-- Cópia dos bairros cadastrados no Automatiza (Montes Claros), só leitura pelo bot: usada pro formulário de
-- pedido sugerir o bairro certinho (mesma grafia do Automatiza) e, junto com o ViaCEP, o CEP automaticamente.
-- Mantida pelo robô robos/produtos/sincronizar_bairros.py via supabase/functions/wa-sync-produtos.
create table if not exists wa_bairros (
  codigo int primary key,            -- bairro.Codigo no Automatiza
  nome text not null,
  taxa_entrega numeric(10,2) not null default 0,
  atualizado_em timestamptz not null default now()
);
create index if not exists wa_bairros_nome_idx on wa_bairros using gin (nome gin_trgm_ops);

alter table wa_bairros enable row level security;
drop policy if exists wa_bairros_select on wa_bairros;
create policy wa_bairros_select on wa_bairros for select to authenticated, anon using (true);
-- sem política de escrita: só a Edge Function (service role) grava.
