-- Aviso de 5 minutos antes do Pix vencer: marca quando o aviso foi enviado para nunca mandar duas vezes
-- (a rotina de cada minuto confere todas as cobranças abertas).
alter table wa_pedidos
  add column if not exists pix_aviso_expirando_em timestamptz;
