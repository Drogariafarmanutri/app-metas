-- Recado do gerente "preso" a uma conversa específica: além de "de"/"para"/"texto" (já existentes), guarda qual
-- atendimento deu origem ao recado, pra quem recebe (e quem mandou, ao olhar o histórico) saber do que se trata
-- sem precisar o gerente repetir o contexto na mensagem. Continua não sendo mensagem de WhatsApp com o cliente.
alter table wa_recados add column if not exists conversa_id uuid references wa_conversas(id) on delete set null;
