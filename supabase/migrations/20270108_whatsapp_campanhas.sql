-- Campanha de oferta com aprovação do gerente (#1). O gerente monta a campanha (produtos + segmento de clientes);
-- fica "aguardando_aprovacao" até um gerente aprovar ou recusar na própria tela (não precisa ser quem criou —
-- avisamos todos pelo recado interno, já usado hoje). Só depois de aprovada a rotina (wa-rotinas) manda aos
-- clientes, aos poucos, só para quem está na janela de 24h OU se houver um template de marketing aprovado pela
-- Meta configurado (campanha_template_nome em wa_config) — sem isso, quem está fora da janela conta como
-- "fora_da_janela" e não recebe nada (evita gerar custo/risco de banimento sem o gerente saber).
create table if not exists wa_campanhas (
  id bigserial primary key,
  nome text not null,
  produtos jsonb not null default '[]'::jsonb,         -- [{product_id, titulo}] só para mostrar na aprovação/relatório
  segmento_id int references wa_segmentos(id) on delete set null,
  mensagem text not null,
  imagem_url text,
  status text not null default 'aguardando_aprovacao' check (status in ('aguardando_aprovacao','aprovada','recusada','enviando','concluida')),
  total int not null default 0,
  enviados int not null default 0,
  falhas int not null default 0,
  fora_da_janela int not null default 0,
  criado_por uuid,
  decidida_por uuid,
  decidida_em timestamptz,
  motivo_recusa text,
  criado_em timestamptz not null default now()
);
alter table wa_campanhas enable row level security;
drop policy if exists wa_campanhas_sel on wa_campanhas;
create policy wa_campanhas_sel on wa_campanhas for select to authenticated using (true);
drop policy if exists wa_campanhas_ins on wa_campanhas;
create policy wa_campanhas_ins on wa_campanhas for insert to authenticated with check (wa_eh_gerente());
-- Só pode mudar o status enquanto ainda está aguardando aprovação (aprovar/recusar); o resto (enviando, contadores) é só a rotina (service role, não passa por RLS).
drop policy if exists wa_campanhas_upd on wa_campanhas;
create policy wa_campanhas_upd on wa_campanhas for update to authenticated
  using (wa_eh_gerente() and status = 'aguardando_aprovacao')
  with check (wa_eh_gerente() and status in ('aprovada','recusada'));
drop policy if exists wa_campanhas_del on wa_campanhas;
create policy wa_campanhas_del on wa_campanhas for delete to authenticated using (wa_eh_gerente() and status = 'aguardando_aprovacao');

-- Fila de envio por cliente (controla o que já foi tentado, para a rotina mandar aos poucos sem duplicar).
create table if not exists wa_campanha_envios (
  campanha_id bigint not null references wa_campanhas(id) on delete cascade,
  telefone text not null,
  status text not null default 'pendente' check (status in ('pendente','enviado','falha','fora_da_janela')),
  erro text,
  enviado_em timestamptz,
  primary key (campanha_id, telefone)
);
alter table wa_campanha_envios enable row level security;
drop policy if exists wa_campanha_envios_sel on wa_campanha_envios;
create policy wa_campanha_envios_sel on wa_campanha_envios for select to authenticated using (true);
-- sem policy de insert/update/delete: só a rotina (service role) grava.

insert into wa_config (chave, valor) values ('campanha_template_nome', '') on conflict (chave) do nothing;
