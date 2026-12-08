-- Área do gerente: só quem tem vendedores.gestor = true pode alterar as configurações do BOTFARMANUTRI
-- (mensagens do robô, horário, respostas rápidas, opções de frete). Os demais continuam só lendo.
-- A regra vale no banco (RLS), não só na tela: mesmo chamando a API direto, quem não é gerente não grava.

create or replace function wa_eh_gerente() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from vendedores v where v.user_id = auth.uid() and v.gestor is true and coalesce(v.ativo, true) and not coalesce(v.bloqueado, false));
end $$;
revoke all on function wa_eh_gerente() from public, anon;
grant execute on function wa_eh_gerente() to authenticated;

-- Configurações simples (chave/valor) do bot que não são texto de mensagem.
create table if not exists wa_config (
  chave text primary key,
  valor text not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
alter table wa_config enable row level security;
drop policy if exists wa_config_select on wa_config;
create policy wa_config_select on wa_config for select to authenticated using (true);
insert into wa_config (chave, valor) values ('fretes', '3,5,7,10,12,15') on conflict (chave) do nothing;

-- Escrita só para o gerente (leitura continua liberada para os atendentes e para o robô).
do $$
declare t text;
begin
  foreach t in array array['wa_textos','wa_respostas_rapidas','wa_config'] loop
    execute format('drop policy if exists %I on %I', t || '_gerente_ins', t);
    execute format('drop policy if exists %I on %I', t || '_gerente_upd', t);
    execute format('drop policy if exists %I on %I', t || '_gerente_del', t);
    execute format('create policy %I on %I for insert to authenticated with check (wa_eh_gerente())', t || '_gerente_ins', t);
    execute format('create policy %I on %I for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente())', t || '_gerente_upd', t);
    execute format('create policy %I on %I for delete to authenticated using (wa_eh_gerente())', t || '_gerente_del', t);
  end loop;
end $$;
