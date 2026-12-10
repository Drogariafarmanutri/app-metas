-- Conversa redirecionada: todos os atendentes veem as mensagens do dia (para o novo atendente não perguntar tudo de novo ao cliente).
-- As mensagens de dias anteriores e as conversas que não foram redirecionadas continuam restritas (dono e gerente).

-- A lista de transferências passa a ser legível por todos os atendentes (é só o registro de quem passou para quem).
drop policy if exists wa_transferencias_select on wa_transferencias;
create policy wa_transferencias_select on wa_transferencias for select to authenticated using (true);

create or replace function wa_msg_visivel(cid uuid, quando timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select wa_pode_ver_conversa(cid) or (
    (quando at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
    and exists (select 1 from wa_transferencias t where t.conversa_id = cid
                and (t.criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date)
  )
$$;
revoke all on function wa_msg_visivel(uuid, timestamptz) from public, anon;
grant execute on function wa_msg_visivel(uuid, timestamptz) to authenticated;

drop policy if exists wa_mensagens_leitura on wa_mensagens;
create policy wa_mensagens_leitura on wa_mensagens for select to authenticated using (wa_msg_visivel(conversa_id, criado_em));
