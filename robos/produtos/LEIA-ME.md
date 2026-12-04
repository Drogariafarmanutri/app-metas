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
