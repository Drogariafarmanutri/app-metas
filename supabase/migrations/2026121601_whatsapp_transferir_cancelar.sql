-- Transferir conversa para outro atendente, cancelar conversa com motivo e supervisão do gerente.
-- Rodar no SQL Editor do Supabase (uma vez) e republicar a função wa-send.

-- 1) Motivos de cancelamento (o gerente edita em /atendimento/config/, aba "Cancelamento")
create table if not exists wa_motivos_cancelamento (
  id bigint generated always as identity primary key,
  nome text not null unique,
  requer_obs boolean not null default false,   -- obriga o atendente a escrever uma observação (ex.: "Outro")
  ativo boolean not null default true,
  ordem int not null default 0
);
alter table wa_motivos_cancelamento enable row level security;
drop policy if exists wa_motivos_cancelamento_select on wa_motivos_cancelamento;
create policy wa_motivos_cancelamento_select on wa_motivos_cancelamento for select to authenticated using (true);
drop policy if exists wa_motivos_cancelamento_gerente_ins on wa_motivos_cancelamento;
drop policy if exists wa_motivos_cancelamento_gerente_upd on wa_motivos_cancelamento;
drop policy if exists wa_motivos_cancelamento_gerente_del on wa_motivos_cancelamento;
create policy wa_motivos_cancelamento_gerente_ins on wa_motivos_cancelamento for insert to authenticated with check (wa_eh_gerente());
create policy wa_motivos_cancelamento_gerente_upd on wa_motivos_cancelamento for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());
create policy wa_motivos_cancelamento_gerente_del on wa_motivos_cancelamento for delete to authenticated using (wa_eh_gerente());
insert into wa_motivos_cancelamento (nome, requer_obs, ordem) values
  ('Cliente parou de responder', false, 1),
  ('Sem interesse / só pesquisando', false, 2),
  ('Preço acima do esperado', false, 3),
  ('Produto indisponível', false, 4),
  ('Fora da área de entrega', false, 5),
  ('Contato errado, engano ou spam', false, 6),
  ('Outro (escreva o motivo)', true, 9)
on conflict (nome) do nothing;

-- 2) Cancelamento: a conversa fica "fechada" e guarda quem cancelou, quando e por quê
alter table wa_conversas
  add column if not exists cancelada_motivo text,
  add column if not exists cancelada_obs text,
  add column if not exists cancelada_por uuid,
  add column if not exists cancelada_em timestamptz;
create index if not exists wa_conversas_cancelada_idx on wa_conversas(cancelada_em desc) where cancelada_em is not null;

-- 3) Histórico de transferências (quem passou a conversa para quem)
create table if not exists wa_transferencias (
  id bigint generated always as identity primary key,
  conversa_id uuid not null references wa_conversas(id) on delete cascade,
  de_vendedor uuid,            -- auth.users de quem atendia (nulo = fila ou robô)
  para_vendedor uuid not null,
  por uuid not null,           -- quem fez a transferência (o próprio atendente ou o gerente)
  obs text,
  criado_em timestamptz not null default now()
);
create index if not exists wa_transferencias_conversa_idx on wa_transferencias(conversa_id, criado_em desc);
alter table wa_transferencias enable row level security;
drop policy if exists wa_transferencias_select on wa_transferencias;
create policy wa_transferencias_select on wa_transferencias for select to authenticated
  using (wa_eh_gerente() or auth.uid() in (de_vendedor, para_vendedor, por));

-- 4) Conteúdo das conversas: o atendente vê as do robô, da fila e as que são dele; só o gerente vê as dos outros
--    (em atendimento ou já encerradas). Vale no banco, não só na tela.
create or replace function wa_pode_ver_conversa(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select wa_eh_gerente() or exists (
    select 1 from wa_conversas c where c.id = cid and (c.status in ('bot','fila') or c.vendedor_id = auth.uid())
  )
$$;
revoke all on function wa_pode_ver_conversa(uuid) from public, anon;
grant execute on function wa_pode_ver_conversa(uuid) to authenticated;

drop policy if exists wa_mensagens_leitura on wa_mensagens;
create policy wa_mensagens_leitura on wa_mensagens for select to authenticated using (wa_pode_ver_conversa(conversa_id));
drop policy if exists wa_pedidos_leitura on wa_pedidos;
create policy wa_pedidos_leitura on wa_pedidos for select to authenticated using (wa_pode_ver_conversa(conversa_id));
