-- Mídia recebida (foto de receita, áudio, documento): o webhook baixa da Meta e guarda aqui.
alter table wa_mensagens add column if not exists midia_path text;   -- caminho no bucket wa-midia
alter table wa_mensagens add column if not exists midia_mime text;
alter table wa_mensagens add column if not exists midia_nome text;

-- Bucket privado: só usuários logados leem (via link assinado); escrita só pelas Edge Functions.
insert into storage.buckets (id, name, public, file_size_limit)
values ('wa-midia', 'wa-midia', false, 20971520)
on conflict (id) do nothing;

drop policy if exists wa_midia_leitura on storage.objects;
create policy wa_midia_leitura on storage.objects for select to authenticated
  using (bucket_id = 'wa-midia');
