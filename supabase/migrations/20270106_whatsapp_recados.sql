-- Recados internos do gerente para os vendedores (não é mensagem de WhatsApp com cliente: fica só dentro do
-- painel de atendimento). "para" null = recado pra equipe toda; com user_id = só pra aquele vendedor.
-- Leitura: cada vendedor marca individualmente quando vê (wa_recados_lidos), mesmo nos recados "pra todos",
-- pra o gerente poder ver quem já leu.
create table if not exists wa_recados (
  id bigint generated always as identity primary key,
  de uuid not null,            -- auth.users do gerente que mandou
  para uuid,                   -- auth.users do vendedor; null = pra todos
  texto text not null,
  criado_em timestamptz not null default now()
);
create index if not exists wa_recados_para_idx on wa_recados (para);

create table if not exists wa_recados_lidos (
  recado_id bigint not null references wa_recados(id) on delete cascade,
  vendedor_id uuid not null,
  lido_em timestamptz not null default now(),
  primary key (recado_id, vendedor_id)
);

alter table wa_recados enable row level security;
alter table wa_recados_lidos enable row level security;

drop policy if exists wa_recados_select on wa_recados;
create policy wa_recados_select on wa_recados for select to authenticated
  using (para = auth.uid() or para is null or wa_eh_gerente());

-- A gravação em si (quem pode mandar recado) é conferida no wa-send (checa gerente antes de inserir);
-- aqui só trava que ninguém grava se fingindo gerente sem ser.
drop policy if exists wa_recados_ins on wa_recados;
create policy wa_recados_ins on wa_recados for insert to authenticated
  with check (wa_eh_gerente() and de = auth.uid());

drop policy if exists wa_recados_del on wa_recados;
create policy wa_recados_del on wa_recados for delete to authenticated
  using (de = auth.uid());

drop policy if exists wa_recados_lidos_select on wa_recados_lidos;
create policy wa_recados_lidos_select on wa_recados_lidos for select to authenticated
  using (vendedor_id = auth.uid() or exists (select 1 from wa_recados r where r.id = recado_id and r.de = auth.uid()));

drop policy if exists wa_recados_lidos_ins on wa_recados_lidos;
create policy wa_recados_lidos_ins on wa_recados_lidos for insert to authenticated
  with check (vendedor_id = auth.uid());
