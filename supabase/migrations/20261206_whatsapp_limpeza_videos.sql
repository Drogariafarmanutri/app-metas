-- Mídia de clientes apagada do Storage: vídeos após 3 dias, fotos, áudios e documentos após 14 dias (função wa-limpeza, todo dia às 03:00 de Brasília).
-- A chave abaixo é a "anon public" (a mesma de config.js, pública por desenho); a função só apaga arquivos vencidos.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('wa-limpeza-videos') where exists (select 1 from cron.job where jobname = 'wa-limpeza-videos');
select cron.schedule('wa-limpeza-videos', '0 6 * * *', $$
  select net.http_post(
    url := 'https://pfhkysaprroqgfbzrgsr.supabase.co/functions/v1/wa-limpeza',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBmaGt5c2FwcnJvcWdmYnpyZ3NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNTUyNDEsImV4cCI6MjEwODYzMTI0MX0.1qruKa3F6IFEoyjqwLn1UBMNRHOZFtIWxBLFIOIdHVA'),
    body := '{}'::jsonb
  );
$$);
