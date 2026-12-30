-- A migração de clientes do BotVendas (wa-sync-migracao-botvendas) cria uma conversa "fechada" por
-- contato migrado e, para cada contato do lote, faz:
--   select id from wa_conversas where contato_id = ? and numero_id = ? and status = 'fechada'
--   order by criado_em limit 1
-- Essa busca não tinha índice que a cobrisse (o índice único existente é para status <> 'fechada',
-- e o outro índice nem usa contato_id), então ela degradava progressivamente conforme a tabela
-- crescia durante a migração, até estourar o timeout do robô (enviar_lote_migracao.py) a partir de
-- alguns milhares de conversas fechadas acumuladas.
create index if not exists wa_conversas_fechada_idx
  on wa_conversas (contato_id, numero_id, criado_em)
  where status = 'fechada';
