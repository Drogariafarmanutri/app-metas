-- Painel do gerente: faturamento por dia (no período escolhido) e carrinhos abandonados (itens na cesta que
-- nunca viraram pedido). O carrinho fica salvo em wa_conversas.contexto->carrinho; ao finalizar o pedido com
-- sucesso ele é esvaziado ([]), então um carrinho não-vazio numa conversa já parada é um carrinho abandonado.
create or replace function wa_painel(desde timestamptz, ate timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not wa_eh_gerente() then raise exception 'sem permissão'; end if;
  if ate - desde > interval '400 days' then raise exception 'período grande demais'; end if;
  with pares as (
    select distinct coalesce(m.vendedor_id, '00000000-0000-0000-0000-000000000000'::uuid) uid, m.conversa_id
      from wa_mensagens m where m.origem = 'vendedor' and m.criado_em >= desde and m.criado_em < ate
    union
    select c.cancelada_por, c.id from wa_conversas c where c.cancelada_por is not null and c.cancelada_em >= desde and c.cancelada_em < ate
    union
    select o.liberado_por, o.conversa_id from wa_pedidos o where o.status = 'enviado' and o.liberado_por is not null and o.conversa_id is not null and o.criado_em >= desde and o.criado_em < ate
  ), cls as (
    select p.uid, p.conversa_id,
      case
        when exists (select 1 from wa_pedidos o where o.conversa_id = p.conversa_id and o.status = 'enviado' and o.liberado_por = p.uid) then 'fin'
        when c.cancelada_motivo is not null and c.cancelada_por = p.uid then case when c.cancelada_motivo = 'Cliente parou de responder' then 'sem' else 'canc' end
        when c.cancelada_motivo is not null or exists (select 1 from wa_pedidos o where o.conversa_id = p.conversa_id and o.status = 'enviado') then 'outro'
        when c.status in ('bot', 'fila', 'atendendo') then 'and'
        when (select m.origem from wa_mensagens m where m.conversa_id = p.conversa_id order by m.criado_em desc limit 1) = 'vendedor' then 'sem'
        else 'outro' end cat,
      case when c.cancelada_motivo is not null and c.cancelada_por = p.uid and c.cancelada_motivo <> 'Cliente parou de responder'
        and not exists (select 1 from wa_pedidos o where o.conversa_id = p.conversa_id and o.status = 'enviado' and o.liberado_por = p.uid)
        then c.cancelada_motivo end motivo
    from pares p join wa_conversas c on c.id = p.conversa_id
  ), abandonados as (
    select c.id, coalesce(ct.nome, 'Sem nome') nome, ct.telefone, c.ultima_msg_em,
      (select coalesce(sum(((i->>'q')::numeric) * ((i->>'p')::numeric)), 0) from jsonb_array_elements(c.contexto->'carrinho') i) v
    from wa_conversas c left join wa_contatos ct on ct.id = c.contato_id
    where c.ultima_msg_em >= desde and c.ultima_msg_em < ate
      and jsonb_typeof(c.contexto->'carrinho') = 'array' and jsonb_array_length(c.contexto->'carrinho') > 0
  )
  select jsonb_build_object(
    'conversas', (select count(*) from wa_conversas where criado_em >= desde and criado_em < ate),
    'clientes_novos', (select count(*) from wa_contatos where criado_em >= desde and criado_em < ate),
    'encaminhadas', (select count(*) from wa_conversas where criado_em >= desde and criado_em < ate and etapa = 'encaminhada'),
    'atendidas_por_pessoa', (select count(distinct m.conversa_id) from wa_mensagens m join wa_conversas c on c.id = m.conversa_id
        where c.criado_em >= desde and c.criado_em < ate and m.origem = 'vendedor'),
    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', d, 'n', n) order by d) from (
        select (criado_em at time zone 'America/Sao_Paulo')::date d, count(*) n from wa_conversas where criado_em >= desde and criado_em < ate group by 1) x), '[]'::jsonb),
    'por_hora', coalesce((select jsonb_agg(jsonb_build_object('h', h, 'n', n) order by h) from (
        select extract(hour from criado_em at time zone 'America/Sao_Paulo')::int h, count(*) n from wa_mensagens
        where criado_em >= desde and criado_em < ate and direcao = 'entrada' group by 1) x), '[]'::jsonb),
    'msgs_recebidas', (select count(*) from wa_mensagens where criado_em >= desde and criado_em < ate and direcao = 'entrada'),
    'msgs_robo', (select count(*) from wa_mensagens where criado_em >= desde and criado_em < ate and origem = 'bot'),
    'msgs_vendedor', (select count(*) from wa_mensagens where criado_em >= desde and criado_em < ate and origem = 'vendedor'),
    'audios', (select count(*) from wa_mensagens where criado_em >= desde and criado_em < ate and direcao = 'entrada' and tipo = 'audio'),
    'audios_transcritos', (select count(*) from wa_mensagens where criado_em >= desde and criado_em < ate and direcao = 'entrada' and tipo = 'audio' and texto like '🎤%'),
    'resposta_mediana_min', (select round((percentile_cont(0.5) within group (order by seg) / 60)::numeric, 1) from (
        select extract(epoch from (min(m.criado_em) filter (where m.origem = 'vendedor') - min(m.criado_em) filter (where m.direcao = 'entrada'))) seg
        from wa_mensagens m join wa_conversas c on c.id = m.conversa_id where c.criado_em >= desde and c.criado_em < ate group by m.conversa_id) t
        where seg is not null and seg >= 0 and seg < 43200),
    'sem_resposta_pessoa', (select count(*) from wa_conversas c where c.criado_em >= desde and c.criado_em < ate and c.etapa = 'encaminhada'
        and not exists (select 1 from wa_mensagens m where m.conversa_id = c.id and m.origem = 'vendedor')),
    'pedidos', (select jsonb_build_object(
        'total', count(*), 'enviados', count(*) filter (where status = 'enviado'), 'cancelados', count(*) filter (where status = 'cancelado'),
        'com_erro', count(*) filter (where status = 'erro'), 'em_aberto', count(*) filter (where status in ('aguardando','liberado','enviando')),
        'entrega', count(*) filter (where status = 'enviado' and entrega), 'retirada', count(*) filter (where status = 'enviado' and not entrega),
        'valor', coalesce(sum(total) filter (where status = 'enviado'), 0),
        'pix', count(*) filter (where status = 'enviado' and pagamento = 'PIX'), 'cartao', count(*) filter (where status = 'enviado' and pagamento = 'CARTAO'),
        'dinheiro', count(*) filter (where status = 'enviado' and pagamento = 'DINHEIRO'))
        from wa_pedidos where criado_em >= desde and criado_em < ate),
    -- Faturamento por dia (pedidos enviados ao Automatiza), pro gráfico de "faturamento no mês".
    'faturamento_por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', d, 'valor', valor) order by d) from (
        select (criado_em at time zone 'America/Sao_Paulo')::date d, sum(total) valor from wa_pedidos
        where criado_em >= desde and criado_em < ate and status = 'enviado' group by 1) x), '[]'::jsonb),
    -- Carrinho abandonado: cesta com item(ns) que nunca virou pedido (contexto->carrinho só some quando finaliza).
    'carrinho_abandonado', (select jsonb_build_object(
        'quantidade', (select count(*) from abandonados), 'valor', coalesce((select sum(v) from abandonados), 0),
        'itens', coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'telefone', telefone, 'valor', v, 'desde', ultima_msg_em) order by v desc) from (
            select nome, telefone, v, ultima_msg_em from abandonados order by v desc limit 30) z), '[]'::jsonb))),
    'top_produtos', coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'qtd', qtd) order by qtd desc) from (
        select max(i->>'t') nome, sum((i->>'q')::numeric) qtd from wa_pedidos p, jsonb_array_elements(p.itens) i
        where p.criado_em >= desde and p.criado_em < ate and p.status = 'enviado' group by i->>'id' order by 2 desc limit 5) x), '[]'::jsonb),
    'avaliacoes', (select jsonb_build_object('n', count(*), 'media', round(avg(nota)::numeric, 2),
        'n5', count(*) filter (where nota = 5), 'n4', count(*) filter (where nota = 4), 'n3', count(*) filter (where nota = 3),
        'n2', count(*) filter (where nota = 2), 'n1', count(*) filter (where nota = 1)) from wa_avaliacoes where criado_em >= desde and criado_em < ate),
    'jogo', (select jsonb_build_object('convites', count(*), 'jogadas', count(*) filter (where status = 'jogado'), 'ganhou', count(*) filter (where ganhou is true))
        from wa_jogadas where criado_em >= desde and criado_em < ate),
    'ranking', coalesce((select jsonb_agg(x order by (x->>'conversas')::int desc, (x->>'msgs')::int desc) from (
        select jsonb_build_object('nome', coalesce(v.nome, 'Sem identificação'), 'conversas', coalesce(t.atend, 0), 'msgs', coalesce(a.msgs, 0),
               'resposta_min', a.resp, 'pedidos', coalesce(p.pedidos, 0), 'valor', coalesce(p.valor, 0),
               'finalizados', coalesce(t.fin, 0), 'cancelados', coalesce(t.canc, 0), 'sem_resposta', coalesce(t.sem, 0),
               'em_andamento', coalesce(t.andam, 0), 'outros', coalesce(t.outros, 0), 'motivos', coalesce(t.motivos, '{}'::jsonb)) x
        from (
          select uid, count(*) atend, count(*) filter (where cat = 'fin') fin, count(*) filter (where cat = 'canc') canc,
                 count(*) filter (where cat = 'sem') sem, count(*) filter (where cat = 'and') andam, count(*) filter (where cat = 'outro') outros,
                 (select jsonb_object_agg(mm.motivo, mm.n) from (select c2.motivo, count(*) n from cls c2 where c2.uid = cls.uid and c2.motivo is not null group by c2.motivo) mm) motivos
          from cls group by uid) t
        full join (
          select uid, sum(msgs) msgs,
                 round((percentile_cont(0.5) within group (order by seg) filter (where seg >= 0 and seg < 43200) / 60)::numeric, 1) resp
          from (
            select coalesce(m.vendedor_id, '00000000-0000-0000-0000-000000000000'::uuid) uid, m.conversa_id, count(*) msgs,
                   extract(epoch from (min(m.criado_em) - (select min(e.criado_em) from wa_mensagens e where e.conversa_id = m.conversa_id and e.direcao = 'entrada'))) seg
            from wa_mensagens m where m.origem = 'vendedor' and m.criado_em >= desde and m.criado_em < ate group by 1, m.conversa_id) q
          group by uid) a on a.uid = t.uid
        full join (select liberado_por uid, count(*) pedidos, sum(total) valor from wa_pedidos
                   where status = 'enviado' and liberado_por is not null and criado_em >= desde and criado_em < ate group by liberado_por) p on p.uid = coalesce(t.uid, a.uid)
        left join vendedores v on v.user_id = coalesce(t.uid, a.uid, p.uid)) z), '[]'::jsonb),
    'vip', (select jsonb_build_object('entraram', count(*) filter (where grupo_vip_entrou_em >= desde and grupo_vip_entrou_em < ate),
        'total_entraram', count(*) filter (where grupo_vip_entrou_em is not null)) from wa_contatos)
  ) into r;
  return r;
end $$;
revoke all on function wa_painel(timestamptz, timestamptz) from public, anon;
grant execute on function wa_painel(timestamptz, timestamptz) to authenticated;
