-- Rastreio da entrega: o cliente vê no mapa onde está o entregador, entre "Saí para entrega" e a conclusão. Nasce DESLIGADO.
-- A posição vem do aplicativo Traccar Client no celular do entregador. Só a ÚLTIMA posição é guardada, e só durante a rota.
create table if not exists wa_rastreio_aparelhos (
  entregador uuid primary key,                 -- auth.users de quem entrega
  chave_hash text not null unique,             -- só o hash da chave que identifica o celular
  aceite_em timestamptz not null,              -- quando concordou, na própria tela, em usar a localização durante as entregas
  criado_em timestamptz not null default now(),
  visto_em timestamptz                         -- último sinal do aplicativo (sem guardar onde ele estava)
);
create table if not exists wa_rastreio_posicoes (
  entregador uuid primary key,
  lat double precision not null, lon double precision not null, precisao real,
  em timestamptz not null
);
create table if not exists wa_rastreio_saidas (
  id bigint generated always as identity primary key,
  entregador uuid not null,
  pedido_id bigint references wa_pedidos(id) on delete cascade,   -- pedido do BOTFARMANUTRI
  entrega_id bigint references wa_entregas(id) on delete cascade, -- ou tele-entrega do Automatiza (só conta na ordem; o cliente não é avisado)
  ordem int not null,
  token_hash text unique,                      -- hash do link que o cliente recebeu
  saiu_em timestamptz not null default now(),
  encerrada_em timestamptz,
  aviso text,                                  -- enviado | motivo de não ter ido
  check ((pedido_id is null) <> (entrega_id is null))
);
create unique index if not exists wa_rastreio_saidas_pedido_idx on wa_rastreio_saidas (pedido_id) where encerrada_em is null and pedido_id is not null;
create unique index if not exists wa_rastreio_saidas_entrega_idx on wa_rastreio_saidas (entrega_id) where encerrada_em is null and entrega_id is not null;
create index if not exists wa_rastreio_saidas_aberta_idx on wa_rastreio_saidas (entregador) where encerrada_em is null;

-- Só a função wa-rastreio lê e grava: nenhum acesso direto pelo navegador.
alter table wa_rastreio_aparelhos enable row level security;
alter table wa_rastreio_posicoes enable row level security;
alter table wa_rastreio_saidas enable row level security;
revoke all on wa_rastreio_aparelhos, wa_rastreio_posicoes, wa_rastreio_saidas from anon, authenticated;
grant all on wa_rastreio_aparelhos, wa_rastreio_posicoes, wa_rastreio_saidas to service_role;

-- Entregas desta rota ainda em aberto. Concluiu, cancelou ou passou de 6 horas: deixa de contar (e o link do cliente para).
create or replace function wa_rastreio_rota(p_entregador uuid) returns table (id bigint, pedido_id bigint, entrega_id bigint, ordem int, nome text, bairro text, saiu_em timestamptz, aviso text, avisado boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.pedido_id, s.entrega_id, s.ordem, coalesce(p.nome, e.nome), coalesce(p.bairro, e.bairro), s.saiu_em, s.aviso, s.token_hash is not null
  from wa_rastreio_saidas s left join wa_pedidos p on p.id = s.pedido_id left join wa_entregas e on e.id = s.entrega_id
  where s.entregador = p_entregador and s.encerrada_em is null and s.saiu_em > now() - interval '6 hours'
    and (s.pedido_id is null or (p.fase = 'faturado' and p.status = 'enviado')) and (s.entrega_id is null or e.fase is null)
  order by s.ordem
$$;
revoke all on function wa_rastreio_rota(uuid) from public, anon, authenticated;
grant execute on function wa_rastreio_rota(uuid) to service_role;

insert into wa_config (chave, valor) values ('rastreio_modo', 'desligado'), ('rastreio_testadores', '') on conflict (chave) do nothing;
