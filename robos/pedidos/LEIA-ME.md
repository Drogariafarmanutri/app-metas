# Robô de pedidos (BOTFARMANUTRI → Automatiza)

Pega os pedidos que o cliente fechou no WhatsApp e que o atendente **liberou** na tela de atendimento, e grava no Automatiza
como pedido de e-commerce (canal `BOTFARMANUTRI`), do mesmo jeito que o BotVendas faz com o canal `BOTVENDAS`:
`pedido_ecommerce` + `itens_pedido_ecommerce` + `itens_pedido_ecommerce_pagamento`. O Automatiza cria sozinho a pré-venda e a tele-entrega.

## Instalar no SV-MATRIZ
1. Já instalado para o robô de produtos: Python 3 e `pip install pymysql`.
2. Crie a pasta `C:\Robo WhatsFarmanutri\pedidos` e copie para ela `enviar_pedidos.py` e `config_pedidos.ini.exemplo`.
3. Renomeie `config_pedidos.ini.exemplo` para `config_pedidos.ini` e preencha a **senha do usuário `botfarmaclaude`** e o `sync_token`
   (o mesmo do robô de produtos).
4. **Confira a conexão e as permissões** (não grava nada): `python enviar_pedidos.py --conferir`
   Deve mostrar "conectado como botfarmaclaude@...", as permissões (leitura em `automatiza.*` e INSERT nas 3 tabelas) e "leitura ok".
5. Primeiro teste real, com um pedido de teste (veja "Teste" abaixo): `python enviar_pedidos.py`
6. Só depois do teste, agende a cada 1 minuto (Prompt de Comando como administrador):
   `schtasks /Create /TN "PedidosWhatsApp" /SC MINUTE /MO 1 /TR "cmd /c cd /d \"C:\Robo WhatsFarmanutri\pedidos\" && python enviar_pedidos.py" /RU SYSTEM`

## Teste (uma vez, antes de agendar)
1. Faça um pedido pequeno pelo WhatsApp (menu → produto → carrinho → finalizar), com seu próprio número.
2. Na tela de atendimento, assuma a conversa, escolha o vendedor e o frete e toque em **Enviar ao Automatiza**.
3. Rode `python enviar_pedidos.py`. Deve aparecer "pedido N gravado no Automatiza: código X".
4. No Automatiza, procure o pedido de e-commerce do canal BOTFARMANUTRI e confira se virou **pré-venda / tele-entrega** como os do BotVendas.
5. **Cancele esse pedido de teste no Automatiza.**
Se o Automatiza não criar a pré-venda para o canal novo, me avise: dá para trocar o nome do canal em `config_pedidos.ini`.

## Segurança
- O usuário `botfarmaclaude` só lê o banco e só **insere** nas 3 tabelas de pedido; não altera nem apaga nada que já existe.
- Cada pedido é entregue ao robô **uma única vez** (o Supabase marca "enviando"). Se algo falhar depois de gravar, o pedido fica
  "enviando" para conferência manual e **nunca é gravado de novo sozinho**. Falha antes de gravar volta como "erro" e o atendente corrige e libera de novo.
- Tudo é gravado numa transação: ou entram cabeçalho, itens e pagamento, ou nada.
- O `config_pedidos.ini` tem senha: fica só no servidor e não vai para o GitHub.
- O resultado de cada rodada fica em `enviar_pedidos.log`.

## Quem aparece como vendedor
A lista vem da view `view_botvendas_vendedores` (vendedores, caixas e gerentes). Quem tem outro cargo mas pode vender (ex.: diretoria) entra pela linha `vendedores_extras` do `config_pedidos.ini` (códigos do Automatiza separados por vírgula, ex.: `vendedores_extras = 3`). A lista é reenviada a cada hora.

## Acompanhamento (a cada execução)
Depois de gravar os pedidos novos, o robô só **lê** o Automatiza para ver se os pedidos já gravados foram faturados (cupom finalizado) ou cancelados e avisa o Supabase, que manda as mensagens ao cliente. Não precisa de nenhuma permissão a mais.

## Entregas lançadas direto no Automatiza (entregas.py)
No fim de cada rodada o robô **lê** as tele-entregas (últimos 7 dias, menos as do BOTFARMANUTRI) e manda as que mudaram para a tela de logística. Não grava nada no Automatiza.
`entregas.py` fica na mesma pasta do `enviar_pedidos.py`. O que já foi enviado fica em `entregas_enviadas.json` (apagar o arquivo só faz reenviar tudo, sem duplicar).
Opcional no `config_pedidos.ini`, seção `[entregas]`: `desde = 2027-01-02` e `ignorar_entregadores = 96,142,143,159` (IFOOD, RYD, MERCADO LIVRE, 99).

## Cadastro automático de cliente

Quando o cliente informa o CPF na nota ("Informar CPF" no WhatsApp) e não existe cliente com esse CPF nem esse telefone, o robô cadastra no Automatiza
(nome do WhatsApp em maiúsculas, CPF, celular, endereço do pedido, grupo 4, observação "Cadastrado pelo BOTFARMANUTRI") e o pedido já sai no nome dele.
Sem CPF o pedido continua saindo como cliente 1 (BALCAO). Se o cadastro falhar, só ele é desfeito e o pedido segue normalmente.
O Supabase guarda apenas telefone, código do cliente e primeiro nome (tabela `wa_clientes`), nunca o CPF na tabela de clientes.

Permissão necessária (executar uma vez no MySQL, como administrador):

```sql
GRANT INSERT ON automatiza.cliente TO 'botfarmaclaude'@'192.168.10.%';
FLUSH PRIVILEGES;
```

Teste supervisionado: faça um pedido pelo WhatsApp com CPF de teste, confira o cliente criado no Automatiza e depois exclua o cadastro e o pedido de teste.

## Taxa de entrega como item (cupom em vez de NF-e)

O frete NÃO vai no campo Frete do pedido: o robô inclui o item **53325 "ENTREGA 99"** (R$ 1,00 a unidade, quantidade = valor do frete em reais),
igual ao que os vendedores lançam. Frete no campo Frete faz a venda sair como NF-e (modelo 55) em vez de cupom (NFC-e).
Frete com centavos (não existe nas opções do painel: 3, 5, 7, 10) continua no campo Frete. O vendedor pode ajustar a quantidade da taxa na separação, como faz hoje.
