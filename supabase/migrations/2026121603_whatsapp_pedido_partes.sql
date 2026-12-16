-- Carrinho único, venda repartida por loja: cada parte vira um pedido_ecommerce de uma filial no Automatiza.
alter table wa_pedidos add column if not exists automatiza_partes jsonb;   -- [{filial, codigo}] só quando há mais de uma parte
