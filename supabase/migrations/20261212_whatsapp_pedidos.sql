-- Pedidos do BOTFARMANUTRI: o cliente fecha o carrinho no WhatsApp, o atendente revisa (frete, vendedor) e libera;
-- o robô do SV-MATRIZ grava o pedido no Automatiza (pedido_ecommerce + itens + pagamento).

-- Nova etapa da conversa: perguntas de entrega/retirada, endereço e pagamento.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'wa_conversas'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%etapa%'
  loop execute format('alter table wa_conversas drop constraint %I', c); end loop;
end $$;
alter table wa_conversas add constraint wa_conversas_etapa_check check (etapa in ('novo','menu','preco','pedido','encaminhada'));

-- Vendedores do Automatiza (o robô atualiza); o atendente escolhe o nome dele na revisão do pedido.
create table if not exists wa_vendedores (
  id int primary key,                 -- código do funcionário no Automatiza (Codigo_Vendedor)
  nome text not null,
  atividade text,
  filial int,
  atualizado_em timestamptz not null default now()
);

create table if not exists wa_pedidos (
  id bigint generated always as identity primary key,
  conversa_id uuid not null references wa_conversas(id) on delete cascade,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- aguardando: o atendente ainda vai revisar · liberado: pronto para o robô · enviando: o robô pegou
  -- enviado: gravado no Automatiza · erro: o robô não conseguiu (o atendente pode corrigir e liberar de novo) · cancelado
  status text not null default 'aguardando' check (status in ('aguardando','liberado','enviando','enviado','erro','cancelado')),
  entrega boolean not null default true,        -- false = retirada na loja
  nome text,
  telefone text,
  cpf text,
  endereco_texto text,                          -- como o cliente escreveu
  cep text, rua text, numero text, bairro text, cidade text not null default 'Montes Claros', uf text not null default 'MG',
  complemento text, referencia text,
  pagamento text check (pagamento in ('PIX','CARTAO','DINHEIRO')),
  troco_para numeric(10,2),                     -- valor da nota, quando paga em dinheiro
  frete numeric(10,2),
  vendedor_id int,
  itens jsonb not null default '[]'::jsonb,     -- [{id, t, p (preço cobrado), pt (preço de tabela), q, r (exige receita)}]
  total numeric(10,2),                          -- itens + frete
  cliente_codigo int,                           -- cliente do Automatiza encontrado pelo robô (1 = genérico)
  automatiza_codigo int,                        -- Codigo do pedido_ecommerce criado
  erro text,
  enviado_em timestamptz,
  liberado_por uuid
);
create index if not exists wa_pedidos_conversa_idx on wa_pedidos(conversa_id, criado_em desc);
create index if not exists wa_pedidos_status_idx on wa_pedidos(status) where status in ('liberado','enviando');

alter table wa_vendedores enable row level security;
alter table wa_pedidos enable row level security;
drop policy if exists wa_vendedores_leitura on wa_vendedores;
create policy wa_vendedores_leitura on wa_vendedores for select to authenticated using (true);
drop policy if exists wa_pedidos_leitura on wa_pedidos;
create policy wa_pedidos_leitura on wa_pedidos for select to authenticated using (true);

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wa_pedidos') then
    alter publication supabase_realtime add table wa_pedidos;
  end if;
end $$;
