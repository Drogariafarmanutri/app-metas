-- Carrinho do robô de preços: estado da conversa (último produto mostrado e itens do carrinho) e rodapés com o código do produto.
alter table wa_conversas add column if not exists contexto jsonb not null default '{}'::jsonb;

insert into wa_textos (chave, texto) values
 ('preco_rodape', $t$Para ver a *foto*, digite o *código* do produto (ex.: 54166). Para pôr no carrinho: *add código* (ex.: add 54166). Veja seus itens com *carrinho*. Outro produto? É só digitar o nome. *menu* volta ao início. 💚$t$),
 ('preco_rodape_unico', $t$Para pôr no carrinho digite *add* (ou *add 2* para 2 unidades). *carrinho* mostra seus itens e *finalizar* envia o pedido ao atendente. Outro produto? É só digitar o nome. *menu* volta ao início. 💚$t$),
 ('carrinho_vazio', $t$Seu carrinho está vazio. Digite o nome de um produto para começar. 🛒$t$),
 ('carrinho_rodape', $t$Digite o nome de outro produto para continuar, *remover 1* para tirar o item 1, *limpar* para esvaziar ou *finalizar* para enviar o pedido ao atendente.$t$),
 ('carrinho_finalizado', $t$Pedido enviado! 🛒 Um atendente vai confirmar a disponibilidade, o endereço e a forma de pagamento. Os valores são os do nosso catálogo e podem ser ajustados na confirmação. 💚$t$),
 ('carrinho_ajuda', $t$Para pôr um produto no carrinho, primeiro consulte o produto e depois digite *add* (ou *add código*, ex.: add 54166; *add 54166 2* para 2 unidades).$t$)
on conflict (chave) do update set texto = excluded.texto, atualizado_em = now();
