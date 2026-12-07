-- Cliente reconhecido pelo telefone: só o necessário (sem CPF). Quem preenche é o robô de pedidos, ao gravar o pedido no Automatiza.
create table if not exists wa_clientes (
  telefone text primary key,
  automatiza_codigo integer not null,
  nome text,
  atualizado_em timestamptz not null default now()
);
alter table wa_clientes enable row level security;
drop policy if exists wa_clientes_select on wa_clientes;
create policy wa_clientes_select on wa_clientes for select to authenticated using (true);
