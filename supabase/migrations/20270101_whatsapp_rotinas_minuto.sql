-- As rotinas do WhatsApp passam a rodar a cada minuto (a ajuda a quem parou 3 min no menu precisa dessa precisão; as demais já são idempotentes).
select cron.unschedule('wa-rotinas') where exists (select 1 from cron.job where jobname = 'wa-rotinas');
select cron.schedule('wa-rotinas', '* * * * *', $$
  select net.http_post(
    url := 'https://pfhkysaprroqgfbzrgsr.supabase.co/functions/v1/wa-rotinas',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBmaGt5c2FwcnJvcWdmYnpyZ3NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNTUyNDEsImV4cCI6MjEwODYzMTI0MX0.1qruKa3F6IFEoyjqwLn1UBMNRHOZFtIWxBLFIOIdHVA'),
    body := '{}'::jsonb
  );
$$);
