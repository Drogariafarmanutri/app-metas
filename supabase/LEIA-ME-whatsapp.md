# Atendimento próprio no WhatsApp (API oficial da Meta)

Base do bot/central de atendimento da Farmanutri, nos moldes do BotVendas. Passo 1: receber e guardar mensagens.

## O que existe
- **Tabelas** (`migrations/20261203_whatsapp_base.sql`): `wa_contatos`, `wa_conversas`, `wa_mensagens`. Só usuários logados leem; a escrita é feita pelas funções.
- **`wa-webhook`**: recebe as mensagens e os status de entrega da Meta, confere a assinatura (HMAC) e grava no banco.
- **`wa-send`**: envia texto ao cliente. Só aceita chamadas de vendedor logado.

## Segredos (Edge Functions > Secrets)
- `WA_VERIFY_TOKEN`: senha inventada, a mesma digitada na tela de webhook da Meta.
- `WA_APP_SECRET`: chave secreta do app (Meta for Developers > Configurações do app > Básico).
- `WA_TOKEN`: token de acesso da Meta. O temporário vale 24 horas; para uso contínuo, gerar o permanente (usuário do sistema).

## Endereço do webhook (colar na Meta)
`https://pfhkysaprroqgfbzrgsr.supabase.co/functions/v1/wa-webhook`, com o campo `messages` assinado.

## Teste atual
App Meta "Farmanutri Atendimento", número de teste da Meta (+1 555 161 2626), um celular cadastrado como destinatário.

## Triagem do robô e tela do atendente
- **Robô** (`wa-webhook`): saudação, menu 1 a 5, horário 8:00 às 21:30, respostas automáticas (prazo de entrega, horário e lojas) e encaminhamento para a fila da Televendas. Textos editáveis na tabela `wa_textos`; respostas rápidas em `wa_respostas_rapidas`.
- **Tela do atendente**: página `atendimento/` (mesmo login dos vendedores: código e senha). Abas Fila, Meus e Outros; assumir, devolver à fila, finalizar, respostas rápidas e aviso sonoro de cliente novo na fila.
- **`wa-send`** agora também recebe `acao` (`assumir`, `devolver`, `finalizar`) e só envia texto se quem chama é o atendente da conversa e ainda está dentro das 24 h da última mensagem do cliente. Depois de mudar o código, é preciso republicar a função no Supabase (o plano gratuito não publica sozinho).
- Número em produção: +55 38 3223-1139 (os números do BotVendas continuam separados).

## Mídia dos clientes
- O webhook baixa foto, áudio, vídeo e documento da Meta e guarda no bucket privado `wa-midia` (Supabase Storage); a tela do atendente mostra via link assinado de 1 h. Limite de 20 MB por arquivo.
- **Retenção:** **vídeos são apagados após 3 dias; fotos, áudios e documentos após 14 dias** pela função `wa-limpeza` (pg_cron, todo dia às 03:00 de Brasília; migração `20261206_whatsapp_limpeza_videos.sql`). **A foto de produto enviada pelo vendedor junto com o preço sai do histórico no fim do dia** (a mensagem fica só com o texto do preço; o arquivo da foto do produto, no bucket `wa-produtos`, continua guardado). Para mudar o prazo, altere `PRAZOS` na função e (na tela) os prazos/textos em `atendimento/index.html`.

## Busca de produto e preço (atendente)
- Tabela `wa_produtos` (migração `20261208_whatsapp_produtos.sql`): um registro por produto e por loja, com preço, promoção, estoque e tarja.
- Abastecida pelo robô em `robos/produtos/` (roda no SV-MATRIZ a cada 30 min) através da função `wa-sync-produtos`, protegida pelo segredo `SYNC_TOKEN`.
- Na tela do atendente: botão "Buscar produto e preço" (nome ou código de barras); "Inserir na resposta" coloca nome e preço no campo de mensagem. O estoque é só para consulta interna e nunca é inserido na resposta.

## Robô de preços (opção 1 do menu)
- O cliente escolhe **1 – Consultar preço com Robô**, digita o nome do produto (ou o código de barras) e o robô responde com preço (com promoção, se houver) e se está **disponível** ou **sem estoque** (nunca mostra quantidade). Se achar um produto só, envia a **foto** com a legenda; se achar vários, lista até 5 com preço.
- Produtos que exigem receita levam o aviso de venda mediante receita. Para comprar, o cliente digita *atendente*; *menu* volta ao início.
- Também funciona digitando direto no menu: "1 dipirona" ou "quanto custa a dipirona?".
- Os dados vêm da tabela `wa_produtos` (robô `robos/produtos`). Os textos (`preco_pergunta`, `preco_nao_achou`, `preco_rodape`, `preco_rodape_unico`, `preco_erro` e o `menu`) ficam na tabela `wa_textos` e podem ser editados sem novo deploy. Migração: `20261210_whatsapp_preco_robo.sql`.
- O preço mostrado é o da Matriz (loja 1, balcão); a disponibilidade soma o estoque das 4 lojas.

### Código do produto e carrinho (migração `20261211_whatsapp_carrinho.sql`)
- Nas listas, cada produto mostra o **código** (o mesmo do Automatiza). O cliente digita o código para ver a **foto** com os detalhes.
- Comandos do carrinho (a mensagem inteira): `add` (último produto mostrado) · `add 2` (2 unidades) · `add 54166` · `add 54166 2` · `carrinho` · `remover 1` · `limpar` · `finalizar`.
- Só entra no carrinho produto com estoque e com valor no catálogo; o valor guardado é o da promoção, se houver. Máximo de 30 itens e 99 unidades por item.
- `finalizar` manda o resumo do pedido (com total e o aviso de receita) como mensagem do robô, que o atendente vê no histórico, e passa a conversa para a fila do Televendas. Digitar *atendente* (ou escolher 4/5 no menu) também leva o carrinho junto.
- O estado (último produto e carrinho) fica na coluna `wa_conversas.contexto`.

### Botões e listas (sem migração)
- O robô usa as mensagens interativas da Meta: **lista** no menu principal ("Ver opções") e na escolha entre vários produtos ("Ver produtos"); **botões** (máx. 3) após consultar um produto (🛒 Adicionar · Ver carrinho · Menu inicial, com a foto no topo), no carrinho (Finalizar pedido · Esvaziar · Menu inicial) e nas respostas de entrega/horário.
- Digitar continua funcionando (número do menu, nome, código, `add`, `carrinho`...).
- Se a Meta recusar a mensagem interativa, o robô manda a versão em texto de antes. Os textos novos (`menu_corpo`, `preco_lista_rodape`, `carrinho_rodape_btn` etc.) podem ser trocados na tabela `wa_textos`.
- O histórico mostra para o atendente os botões que o cliente viu ("▫ Botões: ...") e o título do que ele tocou.

### Pedido do WhatsApp → Automatiza (migração `20261212_whatsapp_pedidos.sql`)
- **Cliente:** ao tocar em *Finalizar pedido*, o robô pergunta Entrega/Retirada, endereço (texto livre) e pagamento (PIX, cartão ou dinheiro; no dinheiro pergunta o troco). Depois grava o pedido em `wa_pedidos` (status `aguardando`) e passa a conversa para a fila do Televendas.
- **Atendente:** na conversa aparece o painel **Pedido**. Ele confere os itens (pode mudar a quantidade ou zerar), preenche rua, número, bairro, escolhe o **frete** (R$ 3, 5, 7 ou 10) e o **vendedor** (o próprio nome; a lista vem do Automatiza) e toca em **Enviar ao Automatiza** (status `liberado`).
- **Robô** (`robos/pedidos/enviar_pedidos.py`, no SV-MATRIZ, a cada 1 minuto): pega os pedidos liberados e grava `pedido_ecommerce` + itens + pagamento no Automatiza com o canal `BOTFARMANUTRI`. Volta o resultado: `enviado` (com o código do Automatiza) ou `erro` (o atendente corrige e libera de novo). Veja `robos/pedidos/LEIA-ME.md`.
- O robô fala com o Supabase pela função `wa-sync-produtos` (mesmo `SYNC_TOKEN`); ela entrega cada pedido uma única vez (status `enviando`), então nunca grava duplicado.
- O cliente do Automatiza é achado pelo CPF ou telefone (se for único); senão o pedido sai no cliente 1 (BALCAO), como a maioria dos pedidos do BotVendas.

### Assistente de IA do atendente (botão "✨ Sugerir resposta")
- Na conversa que o atendente assumiu, o botão **✨ Sugerir resposta** manda as últimas 30 mensagens (mais o carrinho e o pedido em andamento) para a IA, que escreve um rascunho na caixa de texto. O atendente edita e envia. **A IA nunca envia nada sozinha.**
- A IA consulta o catálogo (`wa_produtos`) para preço, promoção, estoque por loja e receita; não inventa preço. Não faz diagnóstico nem indica remédio: encaminha ao farmacêutico.
- Código: `supabase/functions/wa-send/ia.ts` (ação `ia_sugerir` do `wa-send`).
- **Para ativar:** Supabase > Edge Functions > Secrets > criar `ANTHROPIC_API_KEY` (chave da API da Anthropic, criada em console.anthropic.com). Opcional: `IA_MODELO` (padrão `claude-haiku-5-5`, rápido e barato). Sem a chave o botão avisa que a IA não foi ativada.
- As mensagens da conversa são enviadas à Anthropic para gerar a sugestão.

### Ciclo do pedido depois de gravado (migração `20261213_whatsapp_ciclo_pedido.sql`)
1. **Gravado no Automatiza** → o robô informa o Supabase. A conversa sai do atendente e vai para a aba **Separação** (setor `separacao`, status fila) e o cliente recebe: "Seu pedido foi enviado para o setor de separação…".
2. **Cupom finalizado no caixa** (o robô vê `peecUltimo_Evento = pedido_faturado` ou nota emitida no Automatiza, só leitura) → o cliente recebe "…está com o entregador, saindo para a entrega" (ou "pronto para retirada") e a conversa é **encerrada**.
3. **Pedido cancelado no Automatiza** → o pedido some da tela de atendimento; o cliente **não** é avisado.
- Cada aviso sai uma única vez (`avisou_separacao_em`, `avisou_saida_em`). Se já passaram 24 h da última mensagem do cliente, o WhatsApp não aceita texto livre: o aviso não sai e o motivo fica em `aviso_erro`.
- Os textos podem ser trocados em `wa_textos` (chaves `pedido_separacao`, `pedido_saiu_entrega`, `pedido_pronto_retirada`).
- **Desfazer envio:** enquanto o pedido está *liberado* (o robô ainda não pegou, até 1 minuto), o atendente pode desfazer e corrigir. Depois de gravado, qualquer mudança é no Automatiza.

### Montar o pedido pela busca do atendente
Na busca de produtos da tela de atendimento, cada produto tem o botão **🛒 Adicionar ao pedido** (+1 a cada toque; a quantidade se ajusta no painel Pedido). Usa o pedido em revisão da conversa ou abre um novo, com o mesmo preço do robô (promoção quando houver) e recusa produto sem estoque ou sem preço. Depois é só preencher entrega, frete, pagamento e vendedor e tocar em **Enviar ao Automatiza**.

### Encaminhar, cancelar e supervisão do gerente (migração `20261216_whatsapp_transferir_cancelar.sql`)
- **Encaminhar** (botão no cabeçalho da conversa): o atendente passa a conversa direto para outro atendente (com recado opcional). O outro recebe um aviso sonoro na tela. Fica registrado em `wa_transferencias`.
- **Cancelar conversa**: o atendente escolhe um motivo (lista em `wa_motivos_cancelamento`, editável pelo gerente em Configurações › Cancelamento; "Outro" exige observação). A conversa fecha **sem mensagem ao cliente** (se ele escrever de novo, volta ao robô) e guarda motivo, observação, quem e quando em `wa_conversas.cancelada_*`. Pedidos ainda em revisão são descartados; se já houver pedido liberado/enviado ao Automatiza, o cancelamento é recusado (use Finalizar).
- **Gerente**: aba **Equipe** mostra os atendimentos de outros atendentes e as últimas 60 conversas encerradas (finalizadas ou canceladas), com o conteúdo das mensagens em modo leitura, e o botão **Redirecionar** passa a conversa para outro atendente (também vale para conversas na fila ou com o robô).
- **Quem vê o conteúdo**: a migração troca a leitura de `wa_mensagens` e `wa_pedidos` para `wa_pode_ver_conversa()` — o atendente vê só as conversas do robô, da fila e as próprias; o gerente vê todas. Vale no banco, não só na tela.
- **Ações novas da `wa-send`**: `transferir` (`para`, `obs`), `cancelar` (`motivo`, `obs`) e `atendentes` (lista quem pode receber). Para publicar: rodar a migração no SQL Editor e republicar a função `wa-send`.
- A aba "Outros" virou **Robô** (só conversas com o robô).
- **Conversa redirecionada (migração `20261217_whatsapp_transferida_do_dia.sql`)**: depois de um encaminhamento/redirecionamento, todos os atendentes veem as mensagens **de hoje** dessa conversa (aba Equipe, só leitura), para o novo atendente não perguntar de novo ao cliente. Mensagens de dias anteriores e conversas não redirecionadas continuam restritas ao dono e ao gerente.
