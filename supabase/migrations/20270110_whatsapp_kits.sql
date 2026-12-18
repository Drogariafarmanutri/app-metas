-- Kits prontos (#6): lista de produtos pré-montada que o cliente adiciona ao carrinho de uma vez só
-- (ex.: "Kit gripe"). O cliente digita "kits" a qualquer momento da consulta de preço/menu para ver a lista.
create table if not exists wa_kits (
  id serial primary key,
  nome text not null,
  itens jsonb not null default '[]'::jsonb,   -- [{product_id, qtd}]
  ativo boolean not null default true,
  ordem int not null default 0,
  criado_em timestamptz not null default now()
);
alter table wa_kits enable row level security;
drop policy if exists wa_kits_sel on wa_kits;
create policy wa_kits_sel on wa_kits for select to authenticated using (true);
drop policy if exists wa_kits_ins on wa_kits;
create policy wa_kits_ins on wa_kits for insert to authenticated with check (wa_eh_gerente());
drop policy if exists wa_kits_upd on wa_kits;
create policy wa_kits_upd on wa_kits for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());
drop policy if exists wa_kits_del on wa_kits;
create policy wa_kits_del on wa_kits for delete to authenticated using (wa_eh_gerente());
