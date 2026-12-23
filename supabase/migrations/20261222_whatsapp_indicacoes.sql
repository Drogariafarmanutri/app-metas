-- Cópia da lista de "produtos alternativos" cadastrada no Automatiza (Cadastro de Produtos > Produtos
-- alternativos): pra cada produto, outro(s) produto(s) que a farmácia indica oferecer junto (ex.: quem leva
-- Sildenafila, oferecer Supravit; quem leva xarope, oferecer vitamina C). Usada na tela de atendimento pra
-- sugerir ao atendente o que indicar com base no que já está na cesta do cliente.
-- Mantida pelo robô robos/produtos/sincronizar_indicacoes.py via supabase/functions/wa-sync-produtos (ação
-- "indicacoes", mesmo padrão de wa_bairros: upsert + apaga o que saiu do Automatiza, por rodada).
create table if not exists wa_indicacoes (
  product_id int not null,           -- mercadoria.Codigo no Automatiza (quem está na cesta)
  indicado_id int not null,          -- mercadoria.Codigo do produto a oferecer
  indicado_nome text not null,       -- nome do produto indicado (snapshot; evita precisar buscar de novo)
  atualizado_em timestamptz not null default now(),
  primary key (product_id, indicado_id)
);
create index if not exists wa_indicacoes_product_idx on wa_indicacoes (product_id);

alter table wa_indicacoes enable row level security;
drop policy if exists wa_indicacoes_select on wa_indicacoes;
create policy wa_indicacoes_select on wa_indicacoes for select to authenticated, anon using (true);
-- sem política de escrita: só a Edge Function (service role) grava.
