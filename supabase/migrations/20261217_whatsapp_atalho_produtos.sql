-- Atalho de encarte com lista de produtos: o cliente toca no produto e ele entra no pedido do atendente.
alter table wa_respostas_rapidas add column if not exists produtos integer[] not null default '{}';  -- códigos (product_id) dos produtos do encarte
