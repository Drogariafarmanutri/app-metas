-- Ciclo do pedido do WhatsApp: gravado no Automatiza -> aviso de separação + fila SEPARAÇÃO -> cupom finalizado -> aviso de saída + conversa encerrada.

-- Novo setor de atendimento: separação.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'wa_conversas'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%setor%'
  loop execute format('alter table wa_conversas drop constraint %I', c); end loop;
end $$;
alter table wa_conversas add constraint wa_conversas_setor_check check (setor in ('televendas','iqnus','separacao'));

-- Acompanhamento do pedido depois de gravado no Automatiza.
alter table wa_pedidos
  add column if not exists fase text check (fase in ('faturado','entregue','cancelado')),   -- o que o robô viu no Automatiza
  add column if not exists avisou_separacao_em timestamptz,                                  -- aviso "enviado para separação" (só uma vez)
  add column if not exists avisou_saida_em timestamptz,                                      -- aviso "saindo para entrega" (só uma vez)
  add column if not exists aviso_erro text;                                                  -- por que um aviso não foi enviado (ex.: janela de 24 h)
