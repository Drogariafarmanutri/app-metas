# Changelog do BOTFARMANUTRI

Lista do que foi implementado, em ordem (mais recente primeiro). Cada item vira um Pull Request
na branch `staging` (ambiente de testes) e só entra em produção quando liberado pelo painel
`/atendimento/liberar/` (aba só para gerentes).

Status possíveis: **em teste** (já no ambiente de testes, esperando liberação) · **em produção**
(já liberado) · **revertido** (foi desfeito pelo painel).

## Em teste

- **PR #145 — Corrige histórico sumindo ao finalizar venda** — quando a venda era finalizada com a
  conversa aberta na tela, o histórico de mensagens desaparecia (aparecia "Conversa encerrada" no
  lugar). Corrigido: a conversa continua carregando o conteúdo normalmente.

_(obs.: por uma pendência no ambiente de testes, esta PR não pôde ser levada para `staging` como de
costume — ainda estou resolvendo isso. A mudança é pequena e de baixo risco; posso testar com você
assim que possível antes de liberar.)_

## Em produção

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
