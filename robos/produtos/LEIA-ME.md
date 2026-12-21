# Robô de produtos e preços (Automatiza → Supabase)

Copia o catálogo (nome, EAN, preço, preço promocional, estoque das 4 lojas, tarja) do Automatiza para o Supabase,
para o atendente consultar na tela do WhatsApp (`atendimento/`, botão "Buscar produto e preço").
Só **lê** o MySQL do Automatiza (view `view_botvendas_produto`); não grava nada nele.

## Instalar no SV-MATRIZ
1. Python 3 instalado (marque "Add to PATH") e, no Prompt de Comando: `pip install pymysql`
2. Crie a pasta `C:\Robos\produtos` e copie para ela `sincronizar_produtos.py` e `config.ini.exemplo`.
3. Renomeie `config.ini.exemplo` para `config.ini` e preencha o usuário/senha (somente leitura) do MySQL e o `sync_token`.
4. O `sync_token` é o mesmo valor do segredo **SYNC_TOKEN** das Edge Functions da Supabase.
5. Teste: `python C:\Robos\produtos\sincronizar_produtos.py` — deve terminar com "ok: NNNNN linhas enviadas".
6. Agende (Prompt de Comando como administrador), a cada 30 minutos:
   `schtasks /Create /TN "ProdutosWhatsApp" /SC MINUTE /MO 30 /TR "python C:\Robos\produtos\sincronizar_produtos.py" /RU SYSTEM`

O resultado de cada rodada fica em `sincronizar_produtos.log` (mesma pasta). Código de saída 0 = ok.

## Segurança
- O `config.ini` tem senhas: fica só no servidor e **não vai para o GitHub** (está no `.gitignore`).
- A função `wa-sync-produtos` só aceita quem enviar o `x-sync-token` correto, e só apaga produtos antigos se a rodada chegou completa (99%+).

## Fotos dos produtos (sincronizar_fotos.py)
Envia a foto de cada produto do catálogo para o Supabase, para o atendente mandar a foto junto com o preço.
1. Instale a biblioteca de imagens: `pip install pillow`
2. Rode uma vez para testar: `python sincronizar_fotos.py` (a primeira vez leva uns 20 minutos; depois só envia fotos novas ou alteradas).
3. Agende uma vez por dia, de madrugada (Prompt de Comando como administrador):
   `schtasks /Create /TN "FotosWhatsApp" /SC DAILY /ST 03:00 /TR "cmd /c cd /d \"C:\Robo WhatsFarmanutri\" && python sincronizar_fotos.py" /RU SYSTEM`

O resultado fica em `sincronizar_fotos.log`. Usa o mesmo `config.ini` do robô de produtos.
As fotos são reduzidas (até 640 px) e ficam no bucket público `wa-produtos` do Supabase.

**De onde vêm as fotos (por ordem):**
1. A foto do Automatiza, quando é foto de verdade. A maioria dos produtos tem só o ícone cinza de "sem foto" (imagem de menos de 5 KB), que **não** é enviado.
2. A foto do site da Farmanutri (`https://drogariafarmanutri.com.br/img/<código>.webp`), para os produtos do catálogo que o site publica com foto (`catalogo.json`, campo `img`). Se o site mudar de endereço, coloque no `config.ini` uma seção `[site]` com `url = https://...`.
3. Sem foto em nenhum dos dois: o ícone cinza que já estava no Supabase é apagado e o robô responde só com texto e preço.

A foto do Automatiza (de verdade) sempre ganha da do site. A primeira rodada depois desta atualização baixa as fotos do site (milhares, leva um tempo); depois só vai o que mudou.

**Foto cadastrada pelo atendente:** na tela de atendimento, quando um produto não tem foto, qualquer atendente pode
mandar uma pelo botão "📷 Adicionar foto". Essa foto fica marcada com um hash que começa com "manual:" e o robô
nunca apaga nem substitui por uma foto genérica do site — só uma foto de verdade do Automatiza pode substituí-la.

## Produtos habituais do cliente (sincronizar_habituais.py)
Descobre o que cada cliente costuma comprar (últimos 12 meses, pelo menos 2 compras do mesmo produto) para o bot mostrar a lista
"o que você costuma levar" enquanto o atendente é chamado. Só trabalha com telefones que já conversaram com o bot.
Telefone que aparece em mais de um cadastro (ou no "BALCAO") é ignorado. Só LÊ o MySQL; usa o mesmo `config.ini`.
O usuário do MySQL precisa de leitura nas tabelas `venda` e `itens_venda_mercadoria` (além das views que já usa).
1. Copie `sincronizar_habituais.py` para a mesma pasta do robô de produtos.
2. Teste: `python sincronizar_habituais.py` — deve terminar com "ok: N telefones conferidos".
3. Agende a cada 30 minutos:
   `schtasks /Create /TN "HabituaisWhatsApp" /SC MINUTE /MO 30 /TR "cmd /c cd /d \"C:\Robo WhatsFarmanutri\" && python sincronizar_habituais.py" /RU SYSTEM`
Resultado em `sincronizar_habituais.log`.

## Bairros de Montes Claros (sincronizar_bairros.py)
Copia a lista de bairros ativos cadastrados no Automatiza (nome + taxa de entrega) pro Supabase, pra o formulário de
pedido do WhatsApp sugerir o bairro certinho (mesma grafia) em vez do cliente digitar errado. A lista muda pouco, não
precisa rodar com frequência. Só LÊ o MySQL (tabela `bairro`); usa o mesmo `config.ini`.
1. Copie `sincronizar_bairros.py` para a mesma pasta do robô de produtos.
2. Teste: `python sincronizar_bairros.py` — deve terminar com "ok: N bairros enviados".
3. Agende a cada 6 horas:
   `schtasks /Create /TN "BairrosWhatsApp" /SC HOURLY /MO 6 /TR "python C:\Robos\produtos\sincronizar_bairros.py" /RU SYSTEM`
Resultado em `sincronizar_bairros.log`.
