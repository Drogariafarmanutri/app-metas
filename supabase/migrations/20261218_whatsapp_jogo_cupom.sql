-- Jogo das caixas + cupom de desconto do BOTFARMANUTRI.
-- O cliente escolhe uma de 3 caixas; se ganhar, recebe um cupom de X% para a próxima compra no bot.
-- O desconto é aplicado no pedido (preço líquido menor que o de tabela) quando o atendente salva/libera o pedido.
-- Campanha criada DESATIVADA: só o gerente liga (veja a autorização legal de promoção por sorteio antes).

create table if not exists wa_jogos (
  id serial primary key,
  nome text not null default 'Caixa surpresa',
  ativo boolean not null default false,
  inicio date not null default current_date,
  fim date not null default (current_date + 30),
  premios int not null default 10 check (premios >= 0),           -- quantos cupons existem no período
  premios_dados int not null default 0,
  chance_pct numeric(5,2) not null default 10 check (chance_pct between 0 and 100),  -- chance de cada jogada ganhar (limitada pela cota do dia)
  pct numeric(5,2) not null default 5 check (pct > 0 and pct <= 50),                  -- % de desconto do cupom
  venda_minima numeric(10,2) not null default 50 check (venda_minima >= 0),           -- mínimo em itens elegíveis
  validade_dias int not null default 15 check (validade_dias between 1 and 365),
  palavras_excluidas text[] not null default array['fralda','fraldas','leite','formula','lacteo','aptamil','nan','ninho','nestogeno','enfamil','similac','milnutri','pregomin','neocate','alfare'],
  criado_em timestamptz not null default now()
);
-- Só pode existir uma campanha ativa por vez.
create unique index if not exists wa_jogos_uma_ativa on wa_jogos ((true)) where ativo;

create table if not exists wa_cupons (
  id bigserial primary key,
  jogo_id int references wa_jogos(id) on delete set null,
  telefone text not null,
  pct numeric(5,2) not null,
  venda_minima numeric(10,2) not null,
  palavras text[] not null default '{}',     -- cópia das palavras excluídas na hora em que ganhou
  validade date not null,
  status text not null default 'disponivel' check (status in ('disponivel','reservado','usado','expirado')),
  pedido_id bigint,                            -- pedido em que o cupom está (reservado/usado)
  criado_em timestamptz not null default now(),
  usado_em timestamptz
);
create index if not exists wa_cupons_tel_idx on wa_cupons (telefone, status);
create index if not exists wa_cupons_pedido_idx on wa_cupons (pedido_id);

create table if not exists wa_jogadas (
  id bigserial primary key,
  jogo_id int not null references wa_jogos(id) on delete cascade,
  telefone text not null,
  conversa_id bigint,
  pedido_id bigint,                            -- pedido que originou o convite (um convite por pedido)
  status text not null default 'enviado' check (status in ('enviado','jogado')),
  caixa int,
  ganhou boolean,
  cupom_id bigint,
  criado_em timestamptz not null default now(),
  jogado_em timestamptz
);
create unique index if not exists wa_jogadas_pedido_uq on wa_jogadas (jogo_id, pedido_id) where pedido_id is not null;
create index if not exists wa_jogadas_tel_idx on wa_jogadas (telefone, status);

alter table wa_pedidos
  add column if not exists cupom_id bigint,
  add column if not exists cupom_desconto numeric(12,2);

-- Leitura para a equipe; escrita da campanha só pelo gerente. Cupons e jogadas só o servidor grava.
alter table wa_jogos enable row level security;
alter table wa_cupons enable row level security;
alter table wa_jogadas enable row level security;
drop policy if exists wa_jogos_sel on wa_jogos; create policy wa_jogos_sel on wa_jogos for select to authenticated using (true);
drop policy if exists wa_jogos_ins on wa_jogos; create policy wa_jogos_ins on wa_jogos for insert to authenticated with check (wa_eh_gerente());
drop policy if exists wa_jogos_upd on wa_jogos; create policy wa_jogos_upd on wa_jogos for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());
drop policy if exists wa_cupons_sel on wa_cupons; create policy wa_cupons_sel on wa_cupons for select to authenticated using (true);
drop policy if exists wa_jogadas_sel on wa_jogadas; create policy wa_jogadas_sel on wa_jogadas for select to authenticated using (true);

-- Joga a caixa: tudo numa transação, travando a campanha para dois cliques nunca darem o mesmo prêmio.
-- Sorteio por datas: a cota do dia = prêmios que faltam / dias que faltam (arredondado para cima); dentro da cota, cada jogada ganha com chance_pct.
create or replace function wa_jogo_jogar(p_jogada bigint, p_caixa int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  j wa_jogadas; g wa_jogos; dias int; cota int; dados_hoje int; v_ganhou boolean := false; cid bigint; val date;
begin
  select * into j from wa_jogadas where id = p_jogada for update;
  if not found then return jsonb_build_object('erro', 'jogada_nao_encontrada'); end if;
  if j.status = 'jogado' then return jsonb_build_object('erro', 'ja_jogou', 'ganhou', j.ganhou); end if;
  select * into g from wa_jogos where id = j.jogo_id for update;
  if not found or not g.ativo or current_date < g.inicio or current_date > g.fim then
    update wa_jogadas set status = 'jogado', caixa = p_caixa, ganhou = false, jogado_em = now() where id = j.id;
    return jsonb_build_object('ganhou', false, 'encerrado', true);
  end if;
  dias := greatest(1, g.fim - current_date + 1);
  cota := ceil((g.premios - g.premios_dados)::numeric / dias);
  select count(*) into dados_hoje from wa_cupons where jogo_id = g.id and criado_em >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  if g.premios_dados < g.premios and dados_hoje < cota and random() * 100 < g.chance_pct then v_ganhou := true; end if;
  if v_ganhou then
    val := current_date + g.validade_dias;
    insert into wa_cupons (jogo_id, telefone, pct, venda_minima, palavras, validade) values (g.id, j.telefone, g.pct, g.venda_minima, g.palavras_excluidas, val) returning id into cid;
    update wa_jogos set premios_dados = premios_dados + 1 where id = g.id;
  end if;
  update wa_jogadas set status = 'jogado', caixa = p_caixa, ganhou = v_ganhou, cupom_id = cid, jogado_em = now() where id = j.id;
  return jsonb_build_object('ganhou', v_ganhou, 'pct', g.pct, 'validade', val, 'venda_minima', g.venda_minima);
end $$;
revoke all on function wa_jogo_jogar(bigint, int) from public, anon, authenticated;
