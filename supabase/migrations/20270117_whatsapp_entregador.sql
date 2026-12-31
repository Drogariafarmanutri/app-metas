-- Cargo ENTREGADOR: só enxerga a tela /atendimento/logistica/ (nunca a tela de atendimento), e nela pode marcar
-- uma entrega como concluída. Guarda quem entregou e quando, pro painel e pro histórico.
alter table vendedores add column if not exists entregador boolean not null default false;

alter table wa_pedidos add column if not exists entregue_por uuid;   -- auth.users de quem marcou a entrega concluída
alter table wa_pedidos add column if not exists entregue_em timestamptz;

create or replace function wa_eh_entregador() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from vendedores v where v.user_id = auth.uid() and v.entregador is true and coalesce(v.ativo, true) and not coalesce(v.bloqueado, false));
end $$;
revoke all on function wa_eh_entregador() from public, anon;
grant execute on function wa_eh_entregador() to authenticated;

-- O entregador não atende conversas (não é "dono" delas), então wa_pode_ver_conversa não libera os pedidos pra ele.
-- Esta política dá acesso extra, só de leitura e só aos pedidos com entrega pendente — não aos dados da conversa
-- em si (wa_conversas/wa_mensagens continuam fechados pra ele, só o painel de logística usa isso).
drop policy if exists wa_pedidos_leitura on wa_pedidos;
create policy wa_pedidos_leitura on wa_pedidos for select to authenticated using (
  wa_pode_ver_conversa(conversa_id) or (wa_eh_entregador() and entrega = true and status = 'enviado')
);
