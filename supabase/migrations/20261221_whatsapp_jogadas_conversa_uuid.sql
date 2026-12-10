-- wa_conversas.id é uuid; wa_jogadas.conversa_id foi criado como bigint e a gravação da jogada falhava.
-- (já aplicado no banco; a tabela estava vazia)
alter table wa_jogadas alter column conversa_id type uuid using null;
