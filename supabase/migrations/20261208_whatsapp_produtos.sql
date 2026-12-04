-- Catálogo de produtos/preços/estoque do Automatiza, copiado para cá pelo robô (robos/produtos) para o
-- vendedor consultar na tela do atendente. Uma linha por produto e por loja (shop_id = código da filial).
create extension if not exists pg_trgm with schema extensions;

create table if not exists wa_produtos (
  product_id bigint not null,
  shop_id int not null,
  ean text,
  titulo text not null,
  laboratorio text,
  preco numeric(12,2),
  preco_promo numeric(12,2),           -- null quando não há promoção
  estoque numeric(12,2),
  tarja text,
  receita boolean not null default false,
  busca text not null,                 -- título + laboratório + EAN, minúsculo e sem acento (para pesquisar)
  atualizado_em timestamptz not null default now(),
  primary key (product_id, shop_id)
);
create index if not exists wa_produtos_busca_idx on wa_produtos using gin (busca extensions.gin_trgm_ops);
create index if not exists wa_produtos_ean_idx on wa_produtos (ean);

alter table wa_produtos enable row level security;
drop policy if exists wa_produtos_leitura on wa_produtos;
create policy wa_produtos_leitura on wa_produtos for select to authenticated using (true);
