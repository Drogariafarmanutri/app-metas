-- Fotos dos produtos (vindas do Automatiza pelo robô robos/produtos/sincronizar_fotos.py).
-- Bucket público: foto de embalagem de produto não é dado sensível, e assim a Meta consegue buscar a imagem pelo link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wa-produtos', 'wa-produtos', true, 512000, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 512000, allowed_mime_types = array['image/jpeg'];

create table if not exists wa_produto_fotos (
  product_id bigint primary key,
  hash text not null,                      -- md5 da imagem original no Automatiza (para saber se mudou)
  atualizado_em timestamptz not null default now()
);
alter table wa_produto_fotos enable row level security;
drop policy if exists wa_produto_fotos_leitura on wa_produto_fotos;
create policy wa_produto_fotos_leitura on wa_produto_fotos for select to authenticated using (true);
