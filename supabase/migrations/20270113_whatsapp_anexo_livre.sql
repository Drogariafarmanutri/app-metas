-- Foto avulsa que o atendente manda pro cliente (do celular/computador dele), fora do catálogo e fora do
-- encarte. Cada envio é uma imagem solta, sem curadoria do gerente (diferente do bucket wa-atalhos).
-- Bucket público: a Meta busca a imagem pelo link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wa-anexos', 'wa-anexos', true, 5000000, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5000000, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
