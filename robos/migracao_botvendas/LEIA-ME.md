# Robô de migração BotVendas → BOTFARMANUTRI

Puxa, aos poucos, o cadastro de clientes e o histórico de conversas do BotVendas
(farmanutri.botvendas.com) e grava no Supabase do BOTFARMANUTRI (`wa_contatos`, `wa_conversas`,
`wa_mensagens`), casando pelo telefone — do jeito que o BOTFARMANUTRI já reconhece clientes hoje.
Só **lê** o BotVendas; nada é alterado lá.

## Instalar no SV-MATRIZ
1. Já instalado para os robôs de produtos/pedidos: Python 3 (não precisa de biblioteca nova, só a
   biblioteca padrão do Python).
2. Crie a pasta `C:\Robo WhatsFarmanutri\migracao_botvendas` e copie pra ela `migrar_clientes_botvendas.py`
   e `config_migracao_botvendas.ini.exemplo`.
3. Renomeie `config_migracao_botvendas.ini.exemplo` para `config_migracao_botvendas.ini` e preencha:
   - `email` / `password`: o login do BotVendas que o robô vai usar.
   - `sync_token`: o mesmo dos outros robôs.
   - `numero_id`: o `phone_number_id` da Meta que vai "ser dono" das conversas migradas (o número que já
     recebeu o `38 3212-4433` no BOTFARMANUTRI, já que é o mesmo número que estava no BotVendas).
4. Primeiro teste, rodando na mão: `python migrar_clientes_botvendas.py`
   Confira o `migrar_clientes_botvendas.log`: deve aparecer "login ok" e no fim "rodada concluída: N clientes
   processados" — sem erros.
5. Confira no Supabase (tabela `wa_contatos`) se apareceram clientes novos com telefone e nome, e em
   `wa_mensagens` se as conversas antigas vieram. Veja um cliente que você conhece na tela de atendimento do
   BOTFARMANUTRI (aba de conversa fechada) pra comparar com o que tinha no BotVendas.
6. Só depois de conferir, agende para rodar sozinho (Prompt de Comando como administrador), por exemplo a
   cada 15 minutos, até o BotVendas ser desligado de vez:
   `schtasks /Create /TN "MigracaoBotVendas" /SC MINUTE /MO 15 /TR "cmd /c cd /d \"C:\Robo WhatsFarmanutri\migracao_botvendas\" && python migrar_clientes_botvendas.py" /RU SYSTEM`

## Como roda
- Cada execução processa até `clientes_por_rodada` clientes (300 por padrão) e para — não trava o servidor
  puxando os 32 mil de uma vez. O progresso fica em `checkpoint_migracao.json`: pode parar e rodar de novo a
  qualquer hora, do jeito que parou.
- **Primeira passada**: percorre a lista inteira de clientes do BotVendas (ordem da própria lista), uma vez
  cada, trazendo o cadastro e todo o histórico de mensagens.
- **Depois da primeira passada completa**: a cada rodada volta a percorrer a lista de novo, mas só busca
  mensagens mais novas que a última vista — assim mantém sincronizado enquanto o BotVendas continuar em uso,
  em paralelo, até a virada completa para o BOTFARMANUTRI.
- Se o BotVendas responder "limite de requisições", o robô espera o tempo pedido e continua sozinho.

## O que NÃO está automatizado ainda (de propósito, por segurança)
- **Pedidos (histórico de compras)**: o endpoint existe (`/clients/{id}/orders`) mas o formato ainda não foi
  mapeado pro Supabase — hoje só cadastro + mensagens são migrados. Posso adicionar depois, se for útil.
- **Casar com o código do cliente no Automatiza (`wa_clientes`)**: dá pra fazer por CPF, mas precisa antes
  conferir com segurança os nomes das colunas de CPF/código na tabela de cliente do Automatiza — por ora o
  cliente migrado só aparece com histórico de conversa; o código do Automatiza continua sendo preenchido do
  jeito que já funciona hoje (quando o cliente faz um pedido pelo BOTFARMANUTRI).
- O login é feito reaproveitando o formulário de login do site (igual um atendente faria pelo navegador),
  não uma API oficial de login — se o BotVendas mudar o formulário de login, o robô para com um aviso claro
  no log, não falha silenciosamente.

## Segurança
- O `config_migracao_botvendas.ini` tem senha: fica só no servidor e não vai para o GitHub (está no
  `.gitignore` desta pasta).
- O robô só faz leitura (GET) no BotVendas; nunca apaga, edita ou envia mensagem por lá.
- Mensagens migradas entram como conversa "fechada" (histórico), não reabrem atendimento nem disparam aviso
  nenhum ao cliente.
