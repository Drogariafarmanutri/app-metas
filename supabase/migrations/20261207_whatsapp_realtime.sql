-- Atualização instantânea da tela do atendente (Supabase Realtime).
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wa_mensagens') then
    alter publication supabase_realtime add table wa_mensagens;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wa_conversas') then
    alter publication supabase_realtime add table wa_conversas;
  end if;
end $$;
