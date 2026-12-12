-- Bloqueio de números (concorrente que só faz orçamento, spam...). Só o gerente bloqueia/desbloqueia.
-- O número bloqueado é ignorado pelo robô: não responde, não cria conversa, não entra na fila.
-- A chave é DDD + 8 últimos dígitos, porque a Meta às vezes entrega o telefone sem o 9 (553888252724 = 5538988252724).
create or replace function wa_chave_bloqueio(tel text) returns text language sql immutable as $$
  select case when length(d) >= 10 then substr(d, 1, 2) || right(d, 8) end
  from (select case when regexp_replace(coalesce(tel, ''), '\D', '', 'g') ~ '^55\d{10,11}$' then substr(regexp_replace(tel, '\D', '', 'g'), 3)
                    else regexp_replace(coalesce(tel, ''), '\D', '', 'g') end d) x
$$;

create table if not exists wa_bloqueios (
  chave text primary key,
  telefone text not null,
  motivo text,
  bloqueado_por uuid,
  bloqueado_em timestamptz not null default now(),
  tentativas int not null default 0,
  ultima_tentativa timestamptz
);
alter table wa_bloqueios enable row level security;
drop policy if exists wa_bloqueios_gerente on wa_bloqueios;
create policy wa_bloqueios_gerente on wa_bloqueios for select to authenticated using (wa_eh_gerente());
-- escrita só pelas funções abaixo (gerente) e pelo webhook (service role)

create or replace function wa_bloquear_numero(p_telefone text, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text; fechadas int;
begin
  if not wa_eh_gerente() then raise exception 'sem permissão'; end if;
  k := wa_chave_bloqueio(p_telefone);
  if k is null then raise exception 'telefone_invalido'; end if;
  insert into wa_bloqueios (chave, telefone, motivo, bloqueado_por)
    values (k, regexp_replace(p_telefone, '\D', '', 'g'), nullif(left(trim(coalesce(p_motivo, '')), 200), ''), auth.uid())
  on conflict (chave) do update set motivo = excluded.motivo, bloqueado_por = excluded.bloqueado_por, bloqueado_em = now();
  -- encerra o que estiver aberto com esse número
  update wa_conversas c set status = 'fechada', vendedor_id = null
    where c.status <> 'fechada' and c.contato_id in (select id from wa_contatos where wa_chave_bloqueio(telefone) = k);
  get diagnostics fechadas = row_count;
  return jsonb_build_object('chave', k, 'conversas_encerradas', fechadas);
end $$;

create or replace function wa_desbloquear_numero(p_chave text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not wa_eh_gerente() then raise exception 'sem permissão'; end if;
  delete from wa_bloqueios where chave = p_chave;
end $$;

revoke all on function wa_bloquear_numero(text, text), wa_desbloquear_numero(text) from public, anon;
grant execute on function wa_bloquear_numero(text, text), wa_desbloquear_numero(text) to authenticated;
