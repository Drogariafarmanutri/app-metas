-- Segmentação de clientes (#2): grupos por filtro (dias sem comprar, ticket, palavra no pedido), com prioridade.
-- Só gera relatório/lista para o gerente e para a campanha de oferta (#1) escolher o público — não dispara nada sozinho.
create table if not exists wa_segmentos (
  id serial primary key,
  nome text not null,
  prioridade int not null default 5 check (prioridade between 1 and 10),  -- 1 = mais prioritário
  dias_sem_comprar_min int,                 -- ex.: 30 = só quem não compra há pelo menos 30 dias
  dias_sem_comprar_max int,                 -- ex.: 90 = só até 90 dias (acima disso considera "perdido", outro segmento)
  ticket_min numeric(10,2),                 -- ticket médio mínimo (histórico de pedidos enviados)
  ticket_max numeric(10,2),
  produto_palavra text,                     -- só clientes que já compraram algo cujo nome contém esta palavra (ex.: "losartana")
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table wa_segmentos enable row level security;
drop policy if exists wa_segmentos_sel on wa_segmentos;
create policy wa_segmentos_sel on wa_segmentos for select to authenticated using (true);
drop policy if exists wa_segmentos_ins on wa_segmentos;
create policy wa_segmentos_ins on wa_segmentos for insert to authenticated with check (wa_eh_gerente());
drop policy if exists wa_segmentos_upd on wa_segmentos;
create policy wa_segmentos_upd on wa_segmentos for update to authenticated using (wa_eh_gerente()) with check (wa_eh_gerente());
drop policy if exists wa_segmentos_del on wa_segmentos;
create policy wa_segmentos_del on wa_segmentos for delete to authenticated using (wa_eh_gerente());

-- Membros do segmento: um cliente por telefone, com a última compra e o ticket médio (só pedidos enviados/faturados).
-- Só gerente consulta (dados de todos os clientes); security definer para poder juntar wa_pedidos sem depender de RLS de leitura ampla.
create or replace function wa_segmento_membros(p_segmento_id int)
returns table (telefone text, nome text, ultima_compra date, dias_sem_comprar int, ticket_medio numeric, qtd_pedidos int, total_gasto numeric)
language plpgsql stable security definer set search_path = public as $$
declare s wa_segmentos;
begin
  if not wa_eh_gerente() then raise exception 'sem permissão'; end if;
  select * into s from wa_segmentos where id = p_segmento_id;
  if not found then return; end if;
  return query
  with base as (
    select p.telefone, max(p.criado_em)::date ultima, count(*) qtd, sum(p.total) soma, avg(p.total) media
    from wa_pedidos p
    where p.status = 'enviado' and p.telefone is not null
      and (s.produto_palavra is null or s.produto_palavra = '' or exists (
        select 1 from jsonb_array_elements(p.itens) i where i->>'t' ilike '%' || s.produto_palavra || '%'))
    group by p.telefone
  )
  select b.telefone, c.nome, b.ultima, (current_date - b.ultima)::int,
         round(b.media, 2), b.qtd::int, round(b.soma, 2)
  from base b
  left join wa_contatos c on c.telefone = b.telefone
  where (s.dias_sem_comprar_min is null or (current_date - b.ultima) >= s.dias_sem_comprar_min)
    and (s.dias_sem_comprar_max is null or (current_date - b.ultima) <= s.dias_sem_comprar_max)
    and (s.ticket_min is null or b.media >= s.ticket_min)
    and (s.ticket_max is null or b.media <= s.ticket_max)
  order by b.ultima desc;
end $$;
revoke all on function wa_segmento_membros(int) from public, anon;
grant execute on function wa_segmento_membros(int) to authenticated;
