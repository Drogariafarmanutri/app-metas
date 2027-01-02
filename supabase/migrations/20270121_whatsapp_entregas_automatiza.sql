-- Entregas das vendas feitas direto no Automatiza (e no BotVendas) na tela de logística.
-- O robô do SV-MATRIZ (robos/pedidos/entregas.py) lê a "tele-entrega" do Automatiza e manda para cá; os pedidos do
-- BOTFARMANUTRI continuam em wa_pedidos. Ninguém lê esta tabela direto: só pelas funções abaixo.
create table if not exists wa_entregas (
  id bigint generated always as identity primary key,
  filial int not null,                 -- loja que fez a venda (onde o entregador busca)
  codigo int not null,                 -- tele_entrega.Codigo no Automatiza (único por filial)
  venda_codigo int,
  plataforma text,                     -- Automatiza | BOTVENDAS
  nome text, telefone text,
  rua text, numero text, bairro text, cidade text, uf text, cep text, complemento text, referencia text,
  observacao text,
  valor numeric(12,2), troco numeric(12,2),
  entregador_codigo int, entregador text,
  lancado_em timestamptz not null,
  finalizado_em timestamptz,           -- baixa feita pelo caixa no Automatiza
  fase text check (fase in ('entregue','cancelado')),
  entregue_por uuid, entregue_em timestamptz,
  atualizado_em timestamptz not null default now(),
  unique (filial, codigo)
);
create index if not exists wa_entregas_pendentes_idx on wa_entregas (lancado_em) where fase is null;
alter table wa_entregas enable row level security;
revoke all on wa_entregas from anon, authenticated;
grant all on wa_entregas to service_role;

-- Recebe a lista do robô. "fora": cancelada no Automatiza ou passada para quem não é entregador da rede (RYD, 99...).
-- Nunca reabre o que já foi marcado como entregue.
create or replace function wa_entregas_sincronizar(p_itens jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int; m int;
begin
  insert into wa_entregas as w (filial, codigo, venda_codigo, plataforma, nome, telefone, rua, numero, bairro, cidade, uf, cep,
      complemento, referencia, observacao, valor, troco, entregador_codigo, entregador, lancado_em, finalizado_em)
    select i.filial, i.codigo, i.venda_codigo, left(i.plataforma,30), left(i.nome,100), left(i.telefone,20), left(i.rua,150), left(i.numero,20),
      left(i.bairro,80), left(i.cidade,80), left(i.uf,2), left(i.cep,9), left(i.complemento,120), left(i.referencia,200), left(i.observacao,300),
      i.valor, i.troco, i.entregador_codigo, left(i.entregador,60), i.lancado_em, i.finalizado_em
    from jsonb_to_recordset(p_itens) as i(filial int, codigo int, fora boolean, venda_codigo int, plataforma text, nome text, telefone text, rua text,
      numero text, bairro text, cidade text, uf text, cep text, complemento text, referencia text, observacao text, valor numeric, troco numeric,
      entregador_codigo int, entregador text, lancado_em timestamptz, finalizado_em timestamptz)
    where i.fora is not true and i.filial is not null and i.codigo is not null and i.lancado_em is not null
  on conflict (filial, codigo) do update set
    venda_codigo = excluded.venda_codigo, plataforma = excluded.plataforma, nome = excluded.nome, telefone = excluded.telefone, rua = excluded.rua,
    numero = excluded.numero, bairro = excluded.bairro, cidade = excluded.cidade, uf = excluded.uf, cep = excluded.cep, complemento = excluded.complemento,
    referencia = excluded.referencia, observacao = excluded.observacao, valor = excluded.valor, troco = excluded.troco,
    entregador_codigo = excluded.entregador_codigo, entregador = excluded.entregador, lancado_em = excluded.lancado_em, finalizado_em = excluded.finalizado_em,
    fase = case when w.fase = 'entregue' then 'entregue' end, atualizado_em = now();
  get diagnostics n = row_count;
  update wa_entregas w set fase = 'cancelado', atualizado_em = now()
    from jsonb_to_recordset(p_itens) as i(filial int, codigo int, fora boolean)
    where i.fora is true and w.filial = i.filial and w.codigo = i.codigo and w.fase is null;
  get diagnostics m = row_count;
  return n + m;
end $$;
revoke all on function wa_entregas_sincronizar(jsonb) from public, anon, authenticated;
grant execute on function wa_entregas_sincronizar(jsonb) to service_role;

-- O que falta entregar. A baixa do caixa costuma ser feita no fim do dia, por isso não tira a entrega da lista na hora:
-- ela só some no dia seguinte à baixa (para não acumular se o entregador esquecer de marcar).
create or replace function wa_entregas_pendentes() returns table (
  id bigint, filial int, venda_codigo int, plataforma text, nome text, telefone text, rua text, numero text, bairro text, cidade text, uf text, cep text,
  complemento text, referencia text, observacao text, valor numeric, troco numeric, entregador text, lancado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select w.id, w.filial, w.venda_codigo, w.plataforma, w.nome, w.telefone, w.rua, w.numero, w.bairro, w.cidade, w.uf, w.cep,
    w.complemento, w.referencia, w.observacao, w.valor, w.troco, w.entregador, w.lancado_em
  from wa_entregas w
  where (wa_eh_entregador() or wa_eh_gerente()) and w.fase is null and w.lancado_em > now() - interval '7 days'
    and (w.finalizado_em is null or w.finalizado_em >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')
  order by w.lancado_em
$$;
revoke all on function wa_entregas_pendentes() from public, anon;
grant execute on function wa_entregas_pendentes() to authenticated;

-- "Marcar entrega concluída": só entregador ou gerente. Fica só aqui; nada é gravado no Automatiza.
create or replace function wa_entrega_concluir(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare f text;
begin
  if not coalesce(wa_eh_entregador() or wa_eh_gerente(), false) then return 'sem_permissao'; end if;
  update wa_entregas set fase = 'entregue', entregue_por = auth.uid(), entregue_em = now(), atualizado_em = now() where id = p_id and fase is null;
  if found then return 'ok'; end if;
  select fase into f from wa_entregas where id = p_id;
  return case f when 'entregue' then 'ok' when 'cancelado' then 'cancelada' else 'nao_encontrada' end;
end $$;
revoke all on function wa_entrega_concluir(bigint) from public, anon;
grant execute on function wa_entrega_concluir(bigint) to authenticated;
