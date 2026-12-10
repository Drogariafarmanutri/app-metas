-- Campanha para cliente novo: ele lê o QR code da farmácia, manda a primeira mensagem e já recebe o jogo das caixas.
-- Agora há dois tipos de campanha (uma ativa de cada): 'pos_pedido' (convite depois do pedido) e 'novo_cliente' (primeira mensagem).

alter table wa_jogos add column if not exists tipo text not null default 'pos_pedido' check (tipo in ('pos_pedido','novo_cliente'));
alter table wa_jogos add column if not exists palavra_chave text;     -- só campanha de cliente novo: a mensagem do QR precisa conter esta palavra (vazio = qualquer 1ª mensagem)
drop index if exists wa_jogos_uma_ativa;
create unique index if not exists wa_jogos_uma_ativa_tipo on wa_jogos (tipo) where ativo;

alter table wa_jogadas add column if not exists origem text not null default 'pedido';   -- 'pedido' | 'manual' | 'novo_cliente'
create unique index if not exists wa_jogadas_novo_uq on wa_jogadas (jogo_id, telefone) where origem = 'novo_cliente';   -- uma jogada por telefone

-- Número do WhatsApp da farmácia (só dígitos, com 55) para montar o QR code.
insert into wa_config (chave, valor) values ('whatsapp_numero', '') on conflict (chave) do nothing;
