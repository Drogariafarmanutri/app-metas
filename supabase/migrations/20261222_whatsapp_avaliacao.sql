-- Avaliação do atendimento depois da entrega: o robô pergunta a nota (1 a 5) algum tempo depois do aviso de saída/retirada.
-- Nota baixa chama uma pessoa da equipe (conversa vai para a fila). A rotina roda a cada 5 min (função wa-rotinas).
alter table wa_pedidos add column if not exists pediu_avaliacao_em timestamptz;

create table if not exists wa_avaliacoes (
  id bigint generated always as identity primary key,
  pedido_id bigint not null unique references wa_pedidos(id) on delete cascade,
  conversa_id uuid,
  telefone text,
  nota int not null check (nota between 1 and 5),
  criado_em timestamptz not null default now(),
  tratada boolean not null default false,          -- o gerente/equipe já falou com o cliente
  tratada_por uuid,
  tratada_em timestamptz
);
alter table wa_avaliacoes enable row level security;
drop policy if exists wa_avaliacoes_select on wa_avaliacoes;
create policy wa_avaliacoes_select on wa_avaliacoes for select to authenticated using (true);
drop policy if exists wa_avaliacoes_gerente_upd on wa_avaliacoes;
create policy wa_avaliacoes_gerente_upd on wa_avaliacoes for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());

-- Começa desligado: o gerente liga em ⚙ Configurações → ⭐ Avaliações.
insert into wa_config (chave, valor) values
  ('avaliacao_ativa', 'nao'), ('avaliacao_atraso_entrega', '60'), ('avaliacao_atraso_retirada', '120'),
  ('avaliacao_alerta_ate', '3'), ('avaliacao_google', '')
on conflict (chave) do nothing;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('wa-rotinas') where exists (select 1 from cron.job where jobname = 'wa-rotinas');
select cron.schedule('wa-rotinas', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://pfhkysaprroqgfbzrgsr.supabase.co/functions/v1/wa-rotinas',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBmaGt5c2FwcnJvcWdmYnpyZ3NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNTUyNDEsImV4cCI6MjEwODYzMTI0MX0.1qruKa3F6IFEoyjqwLn1UBMNRHOZFtIWxBLFIOIdHVA'),
    body := '{}'::jsonb
  );
$$);
