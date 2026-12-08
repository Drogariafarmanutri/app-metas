-- Atalhos de encarte: a resposta rápida pode levar imagens (as páginas do encarte do Farmanutri TV).
-- Quem cria é o gerente, pelo painel do Farmanutri TV (ação atalho_* da função wa-send). O atendente chama o atalho na conversa.
alter table wa_respostas_rapidas add column if not exists imagens text[] not null default '{}';  -- caminhos no bucket wa-atalhos
alter table wa_respostas_rapidas add column if not exists valida_ate date;                        -- o atalho pode ser apagado depois desta data

-- Bucket público: encarte é propaganda (e a Meta busca a imagem pelo link).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wa-atalhos', 'wa-atalhos', true, 2000000, array['image/jpeg','image/png'])
on conflict (id) do update set public = true, file_size_limit = 2000000, allowed_mime_types = array['image/jpeg','image/png'];
