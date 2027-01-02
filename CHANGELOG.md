# Changelog do BOTFARMANUTRI

Lista do que foi implementado, em ordem (mais recente primeiro). Cada item vira um Pull Request
na branch `staging` (ambiente de testes) e só entra em produção quando liberado pelo painel
`/atendimento/liberar/` (aba só para gerentes).

Status possíveis: **em teste** (já no ambiente de testes, esperando liberação) · **em produção**
(já liberado) · **revertido** (foi desfeito pelo painel).

## Em teste

- **Rastreio da entrega no mapa (nasce desligado)** — na Logística, o entregador toca em "🛵 Saí para entrega", escolhe as
  entregas na ordem e o cliente recebe no WhatsApp um botão para acompanhar no mapa, com quantas entregas há antes da dele. O
  mapa para quando a entrega é concluída (ou em 6 horas). A posição vem do aplicativo gratuito Traccar Client, configurado por
  um botão no celular do entregador, depois de ele ler e concordar. Fora da rota a posição é descartada; na rota só a última fica
  guardada, e é apagada no fim. Aba nova "🛵 Rastreio da entrega" em Configurações: Desligado, Só teste (telefones escolhidos) ou
  Ligado. Só para pedidos do BOTFARMANUTRI. **Precisa da migração `20270123_whatsapp_rastreio.sql`.**

- **Ofertas de vitaminas no atendimento (Good Vit e Explend)** — botão "💊 Ofertas de vitaminas" ao lado da busca de produto.
  Mostra cada vitamina com estoque, das mais vendidas para as menos (🏆 nas 3 primeiras), com foto, preço, estoque e
  palavras-chave para filtrar (cabelo, energia, ossos…). "Oferecer ao cliente" monta a mensagem com a foto e o botão "Quero
  este"; o vendedor confere e envia. Os textos ao cliente só usam alegações autorizadas pela Anvisa; os cuidados aparecem só
  para o vendedor. Ficaram sem botão os ingredientes com restrição da Anvisa (ora-pro-nóbis, maca peruana, amora miura, ginseng,
  tribulus e ginkgo). Foto trocada no cadastro não é enviada. A ordem de venda é atualizada uma vez por dia pelo robô. Não
  precisa de migração. **Depois de liberar:** atualizar o robô no SV-MATRIZ.

- **Aviso de transferência de estoque com começo, meio e fim** — antes ele nunca saía da tela e o pedido ficava preso em
  "Separação". Agora o robô confere no Automatiza: some quando o item entra no cupom do pedido; vira "Incluir no cupom" quando o
  produto já está na loja; e fica vermelho, com som, se o cupom sair sem o item. Botões "Já está no cupom" (para venda lançada à
  parte) e "Não vai mais". O aviso mostra o pedido e o cliente. O pedido só sai da separação com todos os itens resolvidos.
  Segurança: a tabela desses avisos podia ser lida e alterada sem login; agora não pode.
  **Precisa da migração `20270122_whatsapp_transferencia_baixa.sql` e de atualizar o robô no SV-MATRIZ.**

- **Logística: entregas das vendas feitas direto no Automatiza** — a tele-entrega lançada no Automatiza (e no BotVendas), de
  qualquer loja, aparece na tela de logística em cerca de 1 minuto, junto com as do robô, com valor, troco e observação. Só as
  dos entregadores da rede (RYD, 99, iFood e Mercado Livre ficam de fora), lançadas a partir de 02/01/2027. Venda de outra loja
  mostra "Buscar antes na loja" e a rota vira Matriz → loja → cliente. Cancelou no Automatiza, sai da lista. A tela passa a se
  atualizar sozinha a cada minuto. "Entrega concluída" fica só no aplicativo: o caixa continua dando a baixa no Automatiza.
  **Precisa da migração `20270121_whatsapp_entregas_automatiza.sql` e de atualizar o robô no SV-MATRIZ.**

- **Entregador: cria a senha e entra pela tela de logística** — novo botão "Primeiro acesso? Crie sua senha" em
  `/atendimento/logistica/` (código e CPF do Automatiza). Corrigido também: o entregador cairia em "Acesso restrito" mesmo com
  a senha certa, porque a tela não conseguia ler o cargo dele no banco de produção. Não precisa de migração.

- **Saúde do WhatsApp: nome em aprovação não é mais alarme** — o 3212-4433 aparecia como "Limitado" em vermelho só porque a
  Meta ainda não aprovou o nome de exibição. O número envia normalmente; agora isso vira uma observação, sem alarme.

- **Saúde do WhatsApp: os três números vigiados + avisos da Meta** — nova aba "🛡 Saúde do WhatsApp" em Configurações, com a
  nota de qualidade (Alta/Média/Baixa), a situação e a liberação de envio de cada número (3212-4433, 3216-2700 e 3223-1139),
  conferidas de hora em hora. Antes o robô olhava só o número da conversa mais recente e misturava um com o outro. O robô
  também passa a receber os avisos da Meta (violação de regra, restrição, conta desativada, parceiro com acesso novo, foto
  apagada), que antes ignorava. Quando algo piora, os gerentes recebem um recado com som (os vendedores não recebem mais).
  Não precisa de migração. **Depois de liberar:** ligar `account_update`, `account_review_update` e `account_alerts` no webhook do app da Meta.

- **Alarme para o vendedor + avisos de mensagem que não falham** — quando uma conversa é encaminhada, a tela do vendedor
  toca um alarme de cerca de 8 s com uma faixa vermelha "Atenda agora" (repete até 3 vezes, a cada 30 s, até ele abrir).
  O gerente ganhou o botão "🔔 Chamar vendedor" na conversa, e é avisado se o vendedor está com a tela fechada.
  Correções no aviso de mensagem nova: agora toca também com a conversa aberta quando o vendedor está em outro
  programa; som mais forte; se o navegador bloquear o som, aparece um botão para liberar; com a aba escondida, a
  conferência de segurança não atrasa mais; e quem já tinha mais de 50 recados volta a receber os novos.

- **Correção: "Agrupar mensagens" voltou a funcionar** — o código da tela do atendente tinha sido apagado sem querer
  na liberação da rota de entrega (#187); a opção aparecia em Configurações, mas não agrupava nada. Além disso, se o
  envio agrupado falhar, o texto volta para a caixa do atendente em vez de se perder.

- **Pesquisa de conversas e mensagens** — campo de busca acima da lista: acha por nome, telefone ou palavra dita
  na conversa (cliente ou atendente), sem diferenciar acentos, e abre a conversa já na mensagem encontrada. Dentro
  da conversa, "🔍 Procurar" busca só naquele cliente. Gerente acha tudo, inclusive o histórico do BotVendas; o
  vendedor só acha o texto das conversas que são dele. De quebra, conversa com mais de 300 mensagens passa a abrir
  nas mais recentes (antes mostrava as mais antigas). **Antes de liberar:** aplicar a migração `20270119`.

- **Cargo ENTREGADOR + marcar entrega concluída + link de rota reativo** — três ajustes na rota de entrega:
  o botão "Abrir rota no Maps" no pedido agora atualiza sozinho (sem precisar salvar) assim que o atendente
  digita rua/número/bairro/CEP, pra já ajudar a decidir o frete pela distância. Novo cargo **entregador**
  (campo em `vendedores`), que só enxerga `/atendimento/logistica/` — ao logar, é mandado direto pra lá e não
  acessa a tela de atendimento. Nessa tela, cada entrega ganhou o botão "✅ Marcar entrega concluída", que
  grava `fase = entregue` no pedido (`entregue_por`/`entregue_em`); a entrega some da lista na hora. O botão só
  aparece depois do cupom faturado. O cargo **vem do Automatiza** (atividade 1, ENTREGADOR): o sincronizador do
  app de metas preenche `vendedores.entregador`, sem marcar nada à mão. O servidor também recusa ao entregador
  o resto do atendimento (conversas, mensagens, dados de clientes) e ele não aparece na lista de transferência.
  **Antes de liberar:** aplicar em produção as migrações `20270117` e `20270118` (migração não vai sozinha).

- **Atendimento pela página do site ("chatweb")** — nasce **desligado**. Quem pede atendente recebe, no mesmo aviso de
  sempre, um botão opcional "Abrir atendimento" para continuar a conversa numa página da Farmanutri; essas mensagens
  não são cobradas pela Meta. Em Configurações › "🌐 Atendimento pela página": liga/desliga, escolha dos **números de
  WhatsApp**, parcela de clientes, telefones de teste, texto do convite e acompanhamento. Se o cliente fechar a página
  ou escrever no WhatsApp, o atendimento segue por lá; mensagem não vista em cerca de 1 minuto é reenviada pelo WhatsApp.
  O vendedor vê o selo "🌐 na página". Botões ("Quero este"), fotos e Pix copia e cola funcionam na página.
  **Antes de ligar:** aplicar a migração `20270120` e publicar a página no repositório do site.

- **Rota de entrega no Google Maps** — inspirado numa funcionalidade do BotVendas. No pedido com entrega,
  na tela do atendente, um botão "Abrir rota no Maps" leva direto ao endereço do cliente (sem precisar de
  chave de API: usa o link público do Maps). Além disso, nova tela `/atendimento/logistica/` (só gerente,
  mesmo login do atendimento) lista os pedidos já gravados no Automatiza com entrega pendente, agrupados
  por bairro, com um link "Rota com N paradas" por bairro (até 9 paradas por link, limite do Maps) e um
  filtro entre "Prontos pra sair" (cupom já faturado) e "Todos" (inclui ainda aguardando separação). Acesso
  pelo botão "🚚 Logística" no topo de Configurações.
  **Ajuste:** toda rota agora sai da Matriz (Av. das Américas, 170), então os quilômetros são sempre contados de
  lá; e bairro com mais de 10 entregas vira mais de uma rota, em vez de deixar paradas de fora.

- **Agrupar mensagens do atendente** — inspirado numa funcionalidade do BotVendas. Quando o atendente manda
  várias mensagens de texto puro seguidas (sem o cliente responder entre elas), o app espera alguns segundos
  (janela configurável em `/atendimento/config/`, 0 = desativado) e junta tudo numa mensagem só antes de
  enviar pro WhatsApp — reduz o custo cobrado pela Meta por mensagem. Só junta texto puro: foto avulsa,
  produto com botão "Quero este" e atalho de encarte continuam saindo na hora, e se um deles for enviado
  com um texto ainda esperando a janela, o texto sai primeiro (mantém a ordem certa). Também sai na hora se
  o atendente transferir, cancelar, devolver ou finalizar a conversa com texto pendente. Ao fechar a aba com
  texto ainda esperando, o app tenta mandar mesmo assim (melhor esforço, sem travar o fechamento).

- **Deploy automático das Edge Functions em produção** — até agora, liberar uma PR pelo painel
  `/atendimento/liberar/` só atualizava o código no GitHub (branch `main`); alguém ainda precisava
  publicar manualmente no painel do Supabase para a mudança valer de verdade. Agora um workflow do
  GitHub Actions publica automaticamente as Edge Functions em produção sempre que `main` muda em
  `supabase/functions/`. Não mexe em migrações nem em segredos — isso continua manual, por ser mais
  arriscado.

- **wa-diagnostico: ações `migrar` e `custos` + libera WABA 1146803436929516/1401945934741205** —
  leva pro repositório as mudanças feitas direto em produção durante a migração emergencial do
  número 3216-2700 (que ficou Offline ao remover o acesso da Iqnus): a ação `migrar` completa o
  registro de um número no nosso Cloud API via `/register` com o PIN que o gerente digita (nunca
  passa por aqui); as duas WABAs foram liberadas para inscrever/desinscrever app. Também adiciona
  uma ação `custos`, só de leitura, que soma o custo cobrado pela Meta no mês (campo
  `pricing_analytics` da Graph API — a Meta substituiu a cobrança por conversa pela cobrança por
  mensagem; o campo antigo `conversation_analytics` não existe mais), com um cartão novo em
  Configurações › Conexão Meta mostrando o total em dólar e o detalhe por conta/tipo de mensagem.
  Correção: a Meta só calcula esse custo por ciclos de ~30 dias já fechados — pedir o "mês corrente
  em andamento" fazia ela responder com erro. A ação agora busca os últimos 90 dias e mostra sempre
  o último ciclo fechado (a tela foi ajustada de "custo acumulado no mês" para "custo do último
  período fechado", com as datas de início/fim desse ciclo).

- **Configurações › Conexão Meta: estatística de atendimentos por número** — novo cartão mostrando,
  por período (hoje/7/30 dias), quantas conversas e mensagens de clientes cada número do WhatsApp
  recebeu (agrupado pelo `phone_number_id` em `wa_conversas`/`wa_mensagens`). Útil agora que a
  Farmanutri tem mais de um número ativo no BOTFARMANUTRI (3223-1139, 3216-2700 e 3212-4433).

- **Menos logs no Supabase** — a monitoria por IA passa a buscar numa única consulta só o que falta
  avaliar (antes ficava presa nas 60 conversas mais antigas), dando nota a atendimentos dos últimos 7 dias,
  os mais recentes primeiro, sem o histórico importado do BotVendas. A tela do atendente recarrega no máximo
  a cada 3 s quando há muitas mudanças; transferências e recados são conferidos a cada minuto, aproximadamente.
  Mensagem nova e Pix pago continuam avisando na hora.

- **wa-diagnostico: libera a WABA 725113817169160 (3216-2700) para inscrever/desinscrever app** —
  ação emergencial: ao remover o acesso total da Iqnus para iniciar a migração do número
  3216-2700, ele ficou Offline (nenhum app inscrito recebendo webhook). Essa mudança permite usar
  o `wa-diagnostico` (ação `inscrever`) para religar o BOTFARMANUTRI nesse número.

- **Migração de clientes e conversas do BotVendas** — novo robô (`robos/migracao_botvendas`) que
  puxa o cadastro e o histórico de mensagens do BotVendas e grava em `wa_contatos`/`wa_conversas`/
  `wa_mensagens` (função `wa-sync-migracao-botvendas`), casando pelo telefone. Roda aos poucos, com
  checkpoint, e continua sincronizando até o BotVendas ser desligado de vez. Só migra cadastro e
  mensagens por enquanto; pedidos e o código do Automatiza (`wa_clientes`) ficam para depois.

- **App de metas · Gestão › Caixa: gráfico de contas a pagar (hoje e próximos 7 dias)** — novo gráfico de colunas
  com o total a pagar em cada um dos 8 dias (hoje + 7), separando fornecedores (azul) das demais contas (dourado),
  com o total do período, a quantidade de títulos e o maior dia. Os dados vêm do sincronizador
  (`financeiro.contas_pagar_dias`, em `gestao.py`), a partir das contas a pagar ativas do Automatiza.

- **Corrige "Informar carrinho" com quantidade desatualizada** — o botão 🛒 Informar carrinho montava o
  rascunho da mensagem usando a quantidade original do pedido, e não a quantidade que o atendente acabava
  de editar na tela (ainda não salva). Resultado: o atendente zerava ou mudava a quantidade de um item e,
  ao clicar em "Informar carrinho", a mensagem continuava mostrando o item e o total antigos. Agora usa a
  mesma quantidade (e o mesmo frete) que o botão 💰 Enviar total já usava corretamente.

- **Gerente pode reabrir conversa finalizada ou cancelada** — nas conversas encerradas (aba Equipe),
  o gerente agora vê o botão "↩️ Reabrir e encaminhar": a conversa volta a ficar ativa, já direto com
  o atendente escolhido (que é avisado), com todo o histórico junto. Antes, depois de finalizada ou
  cancelada, não tinha como voltar a atender aquele cliente pelo painel.

- **Pix na Farmanutri TV** — a função `wa-sync-produtos` ganhou a ação `pix_tv`: cria a cobrança Pix do Sicoob
  (valor digitado no painel da TV) e consulta se foi paga e quem pagou. Usa o mesmo Sicoob e o mesmo `sync_token`
  do alerta da TV; não grava nada no banco. O painel da TV (aba Pix) mostra o QR Code por 1 minuto e depois a
  confirmação com o nome de quem pagou, e mantém o registro de quem criou cada Pix.

- **Temas sazonais de fundo/cabeçalho** — a tela de Atendimento e a de Configurações agora mudam
  de cor sozinhas conforme a data, batendo com o tema que já roda no site da Farmanutri (hoje é
  Natal: fundo pontilhado vermelho/verde e cabeçalho em gradiente). Já vem programado pra Ano Novo,
  Carnaval, Páscoa, Dia dos Namorados, Dia das Mães, Dia dos Pais e Black Friday — as datas de
  Carnaval e Páscoa são calculadas sozinhas a cada ano. Só muda aparência, nenhuma função muda.

- **PR #146 — Histórico de recados para o vendedor** — botão 🔔 no topo da tela (com a contagem de
  não lidos) que abre os últimos 50 recados recebidos do gerente, lidos ou não. Antes, depois de
  clicar em "OK, entendi", o recado sumia de vez e só o gerente via de novo.

_(a PR #146 depende da **#148** abaixo ser mesclada em `staging` primeiro, senão dá conflito.)_

- **PR #148 — Sincroniza `staging` com `main`** — não é uma funcionalidade nova: o ambiente de
  testes estava 31 commits atrasado (coisas já liberadas antes nunca chegaram lá), o que estava
  causando conflito toda vez que eu tentava testar algo novo. Esta PR só atualiza `staging` para
  ficar igual a `main`. **Precisa ser mesclada antes das outras.**

## Em produção

- **24/12/2026 — Correção emergencial: catálogo de produtos do bot estava com estoque
  desatualizado há 7 dias** — investigação de uma venda do produto 54031 sem estoque real revelou
  que a tarefa agendada no SV-MATRIZ que sincroniza produtos/preços/estoque do Automatiza para o
  Supabase (`sincronizar_produtos.py`) parou de rodar em 17/12 às 12:20, sem erro no log. Isso não
  é uma mudança de código (nenhuma PR): foi feita uma correção manual de dados, atualizando o
  estoque de ~40 mil combinações produto/loja direto a partir do Automatiza, para o bot parar de
  oferecer itens já zerados. Falta ainda: verificar no próprio SV-MATRIZ por que a tarefa agendada
  do Windows parou e recriá-la, para a sincronização automática voltar a funcionar sozinha.
- **23/12/2026 — Transferência de conversa: vendedores online primeiro, com indicador (PR #141,
  liberado pelo gerente)** — na tela de "Encaminhar"/"Redirecionar" conversa, a lista de atendentes
  agora mostra quem está com o painel aberto (🟢) no topo, e os offline depois, em ordem alfabética.
  "Online" = bateu presença nos últimos 3 minutos (mesma regra já usada no redirecionamento
  automático).
- **23/12/2026 — Painel do gerente: faturamento por dia e carrinho abandonado** — novo gráfico de
  faturamento diário (card "Pedidos feitos pelo WhatsApp") e novo card "Carrinho abandonado"
  (quantidade, valor total e lista de clientes que colocaram produto na cesta mas não fecharam o
  pedido).
- **23/12/2026 — Bot: esconde produto sem estoque e mostra economia no preço** — a pesquisa de
  produtos no WhatsApp não mostra mais itens sem estoque em loja nenhuma; a mensagem de preço
  agora mostra valor cheio, valor com desconto e quanto o cliente economizou.
- **22/12/2026 — Sugestão de indicação na cesta do cliente** — painel do atendente mostra, ao
  passar o mouse perto do carrinho do cliente, sugestões de produtos para indicar (baseado nos
  "Produtos alternativos" cadastrados no Automatiza).

> Os três itens acima foram publicados direto na produção (sem passar pelo painel de liberação).
> A partir de agora toda mudança nova segue o fluxo normal: branch → ambiente de testes (staging)
> → Pull Request → liberação pelo gerente no painel.
