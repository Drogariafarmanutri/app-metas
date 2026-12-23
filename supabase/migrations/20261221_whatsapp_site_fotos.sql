-- Envio das fotos dos produtos (bucket wa-produtos) para o site da Farmanutri (drogariafarmanutri-site),
-- substituindo a fonte de imagens que hoje vem do BotVendas. Ver supabase/functions/wa-site-fotos.

-- O que já foi mandado para o site (produto, hash enviado e quando), para a função só mandar o que mudou.
create table if not exists wa_site_fotos_enviado (
  product_id bigint primary key,
  hash text not null,
  enviado_em timestamptz not null default now()
);
alter table wa_site_fotos_enviado enable row level security;

-- Roda a cada 30 minutos (mesmo ritmo do job que hoje atualiza o site).
select cron.unschedule('wa-site-fotos') where exists (select 1 from cron.job where jobname = 'wa-site-fotos');
select cron.schedule('wa-site-fotos', '*/30 * * * *', $$
  select net.http_post(
    url := 'https://pfhkysaprroqgfbzrgsr.supabase.co/functions/v1/wa-site-fotos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBmaGt5c2FwcnJvcWdmYnpyZ3NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNTUyNDEsImV4cCI6MjEwODYzMTI0MX0.1qruKa3F6IFEoyjqwLn1UBMNRHOZFtIWxBLFIOIdHVA'),
    body := '{}'::jsonb
  );
$$);
