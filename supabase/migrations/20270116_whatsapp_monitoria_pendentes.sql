-- Menos logs: a monitoria por IA conferia conversa por conversa a cada minuto (sempre as 60 mais antigas,
-- e ficava presa nelas). Agora o banco devolve numa única chamada só o que falta avaliar, as mais recentes primeiro.
-- Ficam de fora o histórico importado do BotVendas (wa_id "bv:...") e atendimentos com mais de 7 dias.
create or replace function wa_monitoria_pendentes(p_parada timestamptz, p_desde timestamptz, p_limite int default 15)
returns table (id uuid, vendedor_id uuid)
language sql stable
set search_path = public
as $$
  select c.id, c.vendedor_id
  from wa_conversas c
  where c.status in ('fechada', 'fila', 'atendendo')
    and c.ultima_msg_em < p_parada
    and c.ultima_msg_em >= p_desde
    and not exists (select 1 from wa_avaliacoes_ia a where a.conversa_id = c.id)
    and exists (
      select 1 from wa_mensagens m
      where m.conversa_id = c.id and m.origem = 'vendedor' and m.criado_em >= p_desde
        and (m.wa_id is null or m.wa_id not like 'bv:%')
    )
  order by c.ultima_msg_em desc
  limit p_limite
$$;
revoke all on function wa_monitoria_pendentes(timestamptz, timestamptz, int) from public, anon, authenticated;
grant execute on function wa_monitoria_pendentes(timestamptz, timestamptz, int) to service_role;
