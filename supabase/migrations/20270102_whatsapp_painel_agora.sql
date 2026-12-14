-- Painel gerencial "ao vivo": funil do momento (com tempo da conversa mais antiga e valor dos pedidos em aberto), carga de cada atendente
-- e lista geral de conversas com filtros. Só o gerente (wa_eh_gerente) pode chamar.

create or replace function wa_painel_agora() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
  hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  mes timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
  if not wa_eh_gerente() then raise exception 'sem permissão'; end if;
  with abertas as (
    select c.id, c.status, c.setor, c.vendedor_id, c.ultima_msg_em, c.ultima_msg_cliente_em,
      case when c.status = 'bot' then 'robo'
           when c.status = 'fila' and c.setor = 'separacao' then 'separacao'
           when c.status = 'fila' then 'fila'
           when c.status = 'atendendo' then 'atendendo' end etapa,
      coalesce((select sum(p.total) from wa_pedidos p where p.conversa_id = c.id and p.status in ('aguardando','liberado','enviando')), 0) valor
    from wa_conversas c where c.status in ('fila','atendendo') or (c.status = 'bot' and c.ultima_msg_em >= now() - interval '2 hours') -- robô: só as ativas nas últimas 2 h
  ), etapas as (
    select etapa, count(*) n, coalesce(sum(valor), 0) valor,
           extract(epoch from now() - min(case when etapa = 'robo' then ultima_msg_em else coalesce(ultima_msg_cliente_em, ultima_msg_em) end))::int mais_antiga_seg
    from abertas group by etapa
  ), fechadas_hoje as (
    select c.id, (c.cancelada_motivo = 'Cliente parou de responder') abandonada,
      coalesce((select sum(p.total) from wa_pedidos p where p.conversa_id = c.id and p.status in ('cancelado','aguardando','liberado','erro')), 0) valor
    from wa_conversas c where c.cancelada_em >= hoje
  )
  select jsonb_build_object(
    'agora', now(),
    'etapas', jsonb_build_object(
      'robo', coalesce((select to_jsonb(e) - 'etapa' from etapas e where etapa = 'robo'), '{"n":0,"valor":0,"mais_antiga_seg":null}'::jsonb),
      'fila', coalesce((select to_jsonb(e) - 'etapa' from etapas e where etapa = 'fila'), '{"n":0,"valor":0,"mais_antiga_seg":null}'::jsonb),
      'atendendo', coalesce((select to_jsonb(e) - 'etapa' from etapas e where etapa = 'atendendo'), '{"n":0,"valor":0,"mais_antiga_seg":null}'::jsonb),
      'separacao', coalesce((select to_jsonb(e) - 'etapa' from etapas e where etapa = 'separacao'), '{"n":0,"valor":0,"mais_antiga_seg":null}'::jsonb),
      'enviados_hoje', (select jsonb_build_object('n', count(*), 'valor', coalesce(sum(total), 0)) from wa_pedidos where status = 'enviado' and criado_em >= hoje),
      'abandonados_hoje', (select jsonb_build_object('n', count(*), 'valor', coalesce(sum(valor), 0)) from fechadas_hoje where abandonada),
      'cancelados_hoje', (select jsonb_build_object('n', count(*), 'valor', coalesce(sum(valor), 0)) from fechadas_hoje where not abandonada)
    ),
    'atendentes', coalesce((select jsonb_agg(x order by (x->>'em_atendimento')::int desc, x->>'nome') from (
      select jsonb_build_object(
        'user_id', v.user_id, 'nome', v.nome, 'codigo', v.codigo,
        'em_atendimento', (select count(*) from wa_conversas c where c.status = 'atendendo' and c.vendedor_id = v.user_id),
        'esperando_seg', (select max(extract(epoch from now() - c.ultima_msg_cliente_em))::int from wa_conversas c
            where c.status = 'atendendo' and c.vendedor_id = v.user_id and c.ultima_msg_cliente_em is not null
              and c.ultima_msg_cliente_em > coalesce((select max(m.criado_em) from wa_mensagens m where m.conversa_id = c.id and m.direcao = 'saida'), '-infinity'::timestamptz)),
        'atend_hoje', (select count(distinct m.conversa_id) from wa_mensagens m where m.origem = 'vendedor' and m.vendedor_id = v.user_id and m.criado_em >= hoje),
        'pedidos_hoje', (select count(*) from wa_pedidos p where p.status = 'enviado' and p.liberado_por = v.user_id and p.criado_em >= hoje),
        'valor_hoje', (select coalesce(sum(p.total), 0) from wa_pedidos p where p.status = 'enviado' and p.liberado_por = v.user_id and p.criado_em >= hoje),
        'pedidos_mes', (select count(*) from wa_pedidos p where p.status = 'enviado' and p.liberado_por = v.user_id and p.criado_em >= mes),
        'valor_mes', (select coalesce(sum(p.total), 0) from wa_pedidos p where p.status = 'enviado' and p.liberado_por = v.user_id and p.criado_em >= mes)
      ) x
      from vendedores v where v.user_id is not null and coalesce(v.ativo, true) and not coalesce(v.bloqueado, false)) z), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function wa_painel_agora() from public, anon;
grant execute on function wa_painel_agora() to authenticated;

-- Lista geral de conversas (as que tiveram movimento no período), com status, atendente, valor e tempo.
create or replace function wa_painel_conversas(desde timestamptz, ate timestamptz, p_status text default null, p_vendedor uuid default null, p_busca text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not wa_eh_gerente() then raise exception 'sem permissão'; end if;
  if ate - desde > interval '400 days' then raise exception 'período grande demais'; end if;
  with base as (
    select c.id, c.criado_em, c.ultima_msg_em, ct.nome, ct.telefone,
      coalesce(c.vendedor_id, c.cancelada_por,
        (select m.vendedor_id from wa_mensagens m where m.conversa_id = c.id and m.origem = 'vendedor' and m.vendedor_id is not null order by m.criado_em desc limit 1)) uid,
      case when c.cancelada_em is not null then case when c.cancelada_motivo = 'Cliente parou de responder' then 'abandonado' else 'cancelado' end
           when c.status = 'bot' then 'robo'
           when c.status = 'fila' and c.setor = 'separacao' then 'separacao'
           when c.status = 'fila' then 'fila'
           when c.status = 'atendendo' then 'atendimento'
           when exists (select 1 from wa_pedidos p where p.conversa_id = c.id and p.status = 'enviado') then 'vendido'
           else 'finalizado' end st,
      coalesce((select sum(p.total) from wa_pedidos p where p.conversa_id = c.id and p.status in ('aguardando','liberado','enviando','enviado')), 0) valor,
      (select min(m.criado_em) from wa_mensagens m where m.conversa_id = c.id and m.origem = 'vendedor') inicio_atend
    from wa_conversas c join wa_contatos ct on ct.id = c.contato_id
    where c.ultima_msg_em >= desde and c.ultima_msg_em < ate
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'quando', b.ultima_msg_em, 'nome', b.nome, 'telefone', b.telefone, 'atendente', v.nome, 'status', b.st, 'valor', b.valor,
      'tempo_min', case when b.inicio_atend is null then null
                        else round(extract(epoch from (case when b.st in ('fila','separacao','atendimento','robo') then now() else b.ultima_msg_em end) - b.inicio_atend) / 60)::int end)
      order by b.ultima_msg_em desc), '[]'::jsonb) into r
  from (select * from base where (p_status is null or p_status = '' or st = p_status) and (p_vendedor is null or uid = p_vendedor)
          and (p_busca is null or p_busca = '' or nome ilike '%' || p_busca || '%' or (regexp_replace(p_busca, '\D', '', 'g') <> '' and telefone like '%' || regexp_replace(p_busca, '\D', '', 'g') || '%'))
        order by ultima_msg_em desc limit 300) b
  left join vendedores v on v.user_id = b.uid;
  return r;
end $$;
revoke all on function wa_painel_conversas(timestamptz, timestamptz, text, uuid, text) from public, anon;
grant execute on function wa_painel_conversas(timestamptz, timestamptz, text, uuid, text) to authenticated;
