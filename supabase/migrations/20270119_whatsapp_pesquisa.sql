-- Pesquisa no atendimento: por nome, telefone ou texto das mensagens (sem diferenciar maiúsculas nem acentos).
-- Quem vê o quê: gerente acha tudo; o vendedor só acha texto de conversas que são dele, e por nome/telefone também as
-- que estão no robô ou na fila (que ele já vê na lista). Entregador e usuário bloqueado não acham nada.
create or replace function wa_sem_acento(t text) returns text
language sql immutable parallel safe as $$
  select translate(lower(t), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')
$$;
create or replace function wa_texto_busca(t text) returns tsvector
language sql immutable parallel safe as $$
  select to_tsvector('simple'::regconfig, translate(lower(left(t, 4000)), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'))
$$;

-- Índice das palavras (só mensagens do cliente e do atendente; as do robô são sempre iguais) e da data.
create index if not exists wa_mensagens_busca_idx on wa_mensagens using gin (wa_texto_busca(texto))
  where origem in ('cliente', 'vendedor') and tipo <> 'nota' and texto is not null;
create index if not exists wa_mensagens_criado_idx on wa_mensagens (criado_em desc);

-- p_conversa: se vier, procura só nas conversas daquele cliente.
create or replace function wa_pesquisar(p_termo text, p_conversa uuid default null)
returns table (tipo text, conversa_id uuid, mensagem_id uuid, quando timestamptz, trecho text, origem text,
               nome text, telefone text, status text, vendedor_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
  eu uuid := auth.uid();
  gerente boolean := wa_eh_gerente();
  palavras text[]; padroes text[]; digitos text; cliente uuid; consulta tsquery; achadas uuid[]; conversas uuid[]; n int;
begin
  if eu is null or wa_so_entregador()
     or not exists (select 1 from vendedores v where v.user_id = eu and coalesce(v.ativo, true) and not coalesce(v.bloqueado, false))
  then return; end if;

  select array_agg(w), array_agg('%' || w || '%') into palavras, padroes
    from (select w from regexp_split_to_table(wa_sem_acento(left(p_termo, 100)), '[^a-z0-9]+') w where w <> '' limit 8) x;
  if palavras is null or length(array_to_string(palavras, '')) < 3 then return; end if;
  consulta := to_tsquery('simple', array_to_string(palavras, ':* & ') || ':*');   -- começo de palavra: "fralda" acha "fraldas"
  -- só trata como telefone quando a pessoa digitou só números (com ou sem pontuação)
  digitos := case when p_termo ~ '^[\d\s()+.-]+$' then regexp_replace(p_termo, '\D', '', 'g') else '' end;

  if p_conversa is not null then
    select c.contato_id into cliente from wa_conversas c where c.id = p_conversa;
    if cliente is null then return; end if;
  else
    -- 1) por nome ou telefone: a conversa mais recente de cada cliente (aberta, se houver)
    return query
      select 'cliente'::text, x.id, null::uuid, x.ultima_msg_em, null::text, null::text, x.nome, x.telefone, x.status, x.vendedor_id
      from (
        select distinct on (k.id) c.id, c.ultima_msg_em, k.nome, k.telefone, c.status, c.vendedor_id
        from wa_contatos k join wa_conversas c on c.contato_id = k.id
        where (wa_sem_acento(coalesce(k.nome, '')) like all (padroes) or (length(digitos) >= 4 and k.telefone like '%' || digitos || '%'))
          and (gerente or c.vendedor_id = eu or c.status in ('bot', 'fila'))
        order by k.id, (c.status <> 'fechada') desc, c.ultima_msg_em desc nulls last
      ) x order by x.ultima_msg_em desc nulls last limit 15;
  end if;

  -- 2) pelo texto. O "+ interval '0'" impede o banco de varrer todas as mensagens por data quando há poucas a olhar.
  if cliente is not null or not gerente then
    select array_agg(c.id) into conversas from wa_conversas c
      where (cliente is null or c.contato_id = cliente) and (gerente or c.vendedor_id = eu);
    select array_agg(x.id) into achadas from (
      select m.id from wa_mensagens m where m.conversa_id = any (conversas)
        and m.origem in ('cliente', 'vendedor') and m.tipo <> 'nota' and m.texto is not null and wa_texto_busca(m.texto) @@ consulta
      order by m.criado_em + interval '0' desc limit 40) x;
  else
    select count(*) into n from (
      select 1 from wa_mensagens m
      where m.origem in ('cliente', 'vendedor') and m.tipo <> 'nota' and m.texto is not null and wa_texto_busca(m.texto) @@ consulta
      limit 3000) x;
    if n < 3000 then
      select array_agg(x.id) into achadas from (
        select m.id from wa_mensagens m
        where m.origem in ('cliente', 'vendedor') and m.tipo <> 'nota' and m.texto is not null and wa_texto_busca(m.texto) @@ consulta
        order by m.criado_em + interval '0' desc limit 40) x;
    else  -- palavra muito comum: as mais recentes aparecem logo
      select array_agg(x.id) into achadas from (
        select m.id from wa_mensagens m
        where m.origem in ('cliente', 'vendedor') and m.tipo <> 'nota' and m.texto is not null and wa_texto_busca(m.texto) @@ consulta
        order by m.criado_em desc limit 40) x;
    end if;
  end if;

  return query
    select 'mensagem'::text, m.conversa_id, m.id, m.criado_em,
           substr(m.texto, greatest(1, strpos(wa_sem_acento(m.texto), palavras[1]) - 50), 160),
           m.origem, k.nome, k.telefone, c.status, c.vendedor_id
    from wa_mensagens m join wa_conversas c on c.id = m.conversa_id join wa_contatos k on k.id = c.contato_id
    where m.id = any (achadas) order by m.criado_em desc;
end $$;
revoke all on function wa_pesquisar(text, uuid) from public, anon;
grant execute on function wa_pesquisar(text, uuid) to authenticated;
