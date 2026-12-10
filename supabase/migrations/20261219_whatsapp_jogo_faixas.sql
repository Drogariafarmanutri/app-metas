-- Jogo das caixas: várias faixas de prêmio por campanha (ex.: 20 cupons de 5%, 5 de 10%, 1 de 20%).
-- wa_jogos.premios / pct / premios_dados continuam existindo e são mantidos pela tela do gerente e pela função (soma, maior %, total sorteado).

create table if not exists wa_jogo_premios (
  id serial primary key,
  jogo_id int not null references wa_jogos(id) on delete cascade,
  pct numeric(5,2) not null check (pct > 0 and pct <= 50),
  quantidade int not null check (quantidade >= 0),
  dados int not null default 0 check (dados >= 0)
);
create index if not exists wa_jogo_premios_jogo_idx on wa_jogo_premios (jogo_id);

-- A campanha que já existe vira a primeira faixa.
insert into wa_jogo_premios (jogo_id, pct, quantidade, dados)
select id, pct, greatest(premios, premios_dados), premios_dados from wa_jogos j
where not exists (select 1 from wa_jogo_premios p where p.jogo_id = j.id);

alter table wa_jogo_premios enable row level security;
drop policy if exists wa_jogo_premios_sel on wa_jogo_premios; create policy wa_jogo_premios_sel on wa_jogo_premios for select to authenticated using (true);
drop policy if exists wa_jogo_premios_ins on wa_jogo_premios; create policy wa_jogo_premios_ins on wa_jogo_premios for insert to authenticated with check (wa_eh_gerente());
drop policy if exists wa_jogo_premios_upd on wa_jogo_premios; create policy wa_jogo_premios_upd on wa_jogo_premios for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());
drop policy if exists wa_jogo_premios_del on wa_jogo_premios; create policy wa_jogo_premios_del on wa_jogo_premios for delete to authenticated using (wa_eh_gerente());

-- Sorteio: cota do dia sobre o total que falta; se ganhar, a faixa é escolhida na sorte, ponderada pelo que resta em cada uma.
create or replace function wa_jogo_jogar(p_jogada bigint, p_caixa int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  j wa_jogadas; g wa_jogos; dias int; cota int; dados_hoje int; restante int; v_ganhou boolean := false; cid bigint; val date;
  f wa_jogo_premios; escolhida wa_jogo_premios; sorte numeric; acc numeric := 0; v_pct numeric;
begin
  select * into j from wa_jogadas where id = p_jogada for update;
  if not found then return jsonb_build_object('erro', 'jogada_nao_encontrada'); end if;
  if j.status = 'jogado' then return jsonb_build_object('erro', 'ja_jogou', 'ganhou', j.ganhou); end if;
  select * into g from wa_jogos where id = j.jogo_id for update;
  if not found or not g.ativo or current_date < g.inicio or current_date > g.fim then
    update wa_jogadas set status = 'jogado', caixa = p_caixa, ganhou = false, jogado_em = now() where id = j.id;
    return jsonb_build_object('ganhou', false, 'encerrado', true);
  end if;
  select coalesce(sum(quantidade - dados), 0) into restante from wa_jogo_premios where jogo_id = g.id and quantidade > dados;
  dias := greatest(1, g.fim - current_date + 1);
  select count(*) into dados_hoje from wa_cupons where jogo_id = g.id and criado_em >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  cota := ceil((restante + dados_hoje)::numeric / dias);   -- cota do dia = o que havia no começo do dia ÷ dias que faltam
  if restante > 0 and dados_hoje < cota and random() * 100 < g.chance_pct then v_ganhou := true; end if;
  if v_ganhou then
    sorte := random() * restante;
    for f in select * from wa_jogo_premios where jogo_id = g.id and quantidade > dados order by id loop
      acc := acc + (f.quantidade - f.dados);
      if sorte < acc then escolhida := f; exit; end if;
      escolhida := f;
    end loop;
    v_pct := escolhida.pct;
    val := current_date + g.validade_dias;
    insert into wa_cupons (jogo_id, telefone, pct, venda_minima, palavras, validade) values (g.id, j.telefone, v_pct, g.venda_minima, g.palavras_excluidas, val) returning id into cid;
    update wa_jogo_premios set dados = dados + 1 where id = escolhida.id;
    update wa_jogos set premios_dados = premios_dados + 1 where id = g.id;
  end if;
  update wa_jogadas set status = 'jogado', caixa = p_caixa, ganhou = v_ganhou, cupom_id = cid, jogado_em = now() where id = j.id;
  return jsonb_build_object('ganhou', v_ganhou, 'pct', v_pct, 'validade', val, 'venda_minima', g.venda_minima);
end $$;
revoke all on function wa_jogo_jogar(bigint, int) from public, anon, authenticated;
