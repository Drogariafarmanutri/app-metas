-- Pós-venda: quando o vendedor indica um produto pra resolver uma necessidade do cliente, entra nessa lista pra
-- ligar de novo em 3 dias (e, se ainda precisar, em mais 5) e ver se o produto resolveu. Pode vir do atendimento
-- (botão na conversa) ou ser cadastrado à mão pelo vendedor (venda feita no balcão, fora do bot).
create table if not exists wa_posvenda (
  id bigint generated always as identity primary key,
  conversa_id uuid references wa_conversas(id) on delete set null,  -- null = cadastro manual, sem conversa no bot
  telefone text not null,
  nome text,
  produto text not null,
  vendedor_id uuid not null,            -- quem indicou/vendeu (auth.uid() de vendedores)
  resumo_conversa text,                 -- preenchido ao criar (se veio de conversa) e editável pelo vendedor
  data_venda date not null default current_date,
  status text not null default 'aguardando_d3'
    check (status in ('aguardando_d3','aguardando_d5','concluido','sem_resposta','cancelado')),
  d3_data date not null,
  d3_lembrete_enviado boolean not null default false,
  d3_contato_em timestamptz,
  d3_resultado text check (d3_resultado in ('resolveu','ainda_precisa','nao_atendeu')),
  d5_data date,
  d5_lembrete_enviado boolean not null default false,
  d5_contato_em timestamptz,
  d5_resultado text check (d5_resultado in ('resolveu','ainda_precisa','nao_atendeu')),
  criado_em timestamptz not null default now()
);
create index if not exists wa_posvenda_vendedor_idx on wa_posvenda (vendedor_id);
create index if not exists wa_posvenda_lembretes_idx on wa_posvenda (status, d3_data, d5_data);

alter table wa_posvenda enable row level security;

-- Vendedor vê e edita só os seus; gerente vê e edita de todo mundo (lista geral ou filtrando por vendedor na tela).
drop policy if exists wa_posvenda_select on wa_posvenda;
create policy wa_posvenda_select on wa_posvenda for select to authenticated
  using (vendedor_id = auth.uid() or wa_eh_gerente());

drop policy if exists wa_posvenda_ins on wa_posvenda;
create policy wa_posvenda_ins on wa_posvenda for insert to authenticated
  with check (vendedor_id = auth.uid() or wa_eh_gerente());

drop policy if exists wa_posvenda_upd on wa_posvenda;
create policy wa_posvenda_upd on wa_posvenda for update to authenticated
  using (vendedor_id = auth.uid() or wa_eh_gerente());

drop policy if exists wa_posvenda_del on wa_posvenda;
create policy wa_posvenda_del on wa_posvenda for delete to authenticated
  using (vendedor_id = auth.uid() or wa_eh_gerente());
