// Assistente de IA do atendente: lê a conversa e sugere uma resposta. Quem decide é o atendente: o texto vai para a
// caixa de mensagem, ele edita e envia. A IA nunca envia nada ao cliente.
// Segredo necessário (Supabase > Edge Functions > Secrets): ANTHROPIC_API_KEY. Opcional: IA_MODELO.

const LOJAS: Record<number, string> = { 1: "Matriz", 3: "Maracanã", 4: "Interlagos", 6: "UPA" };

const SISTEMA = `Você ajuda atendentes de WhatsApp da Farmanutri, rede de farmácias de Montes Claros/MG (lojas: Matriz, Maracanã, Interlagos e UPA).
Sua tarefa: ler a conversa e escrever a PRÓXIMA mensagem que o atendente pode enviar ao cliente. O atendente vai revisar antes de enviar.

Regras:
- Português do Brasil, simpático, curto e direto, como um atendente de farmácia no WhatsApp. Sem markdown, sem listas longas, no máximo 1 ou 2 emojis.
- Preço, promoção e estoque só valem se vierem da ferramenta buscar_produto. Nunca invente preço, estoque, prazo ou taxa de entrega. Se não achar o produto, diga que vai conferir ou peça mais detalhes (nome completo, miligramas, marca).
- Não faça diagnóstico, não indique remédio para sintoma e não calcule dose. Para dúvida clínica, sugira falar com o farmacêutico da loja (ou procurar um médico se parecer grave).
- Produto marcado com receita só sai com receita. Avise isso com educação.
- Frete: o atendente escolhe na tela do pedido (R$ 3, 5, 7 ou 10); não prometa valor.
- Se o cliente já escolheu o que quer, ajude a fechar: confirme os itens, pergunte entrega ou retirada, endereço e forma de pagamento (PIX, cartão ou dinheiro).
- Responda só com o texto da mensagem, sem aspas e sem explicações. Se faltar informação para responder bem, escreva uma pergunta curta ao cliente.`;

const FERRAMENTAS = [{
  name: "buscar_produto",
  description: "Procura produtos no catálogo da farmácia por nome, código ou código de barras. Devolve preço, promoção, estoque por loja e se exige receita.",
  input_schema: { type: "object", properties: { consulta: { type: "string", description: "Nome do produto, código ou EAN" } }, required: ["consulta"] },
}];

type Linha = { product_id: number; shop_id: number; titulo: string; preco: number | null; preco_promo: number | null; estoque: number | null; receita: boolean | null };

export async function buscarParaIA(db: any, consulta: string): Promise<string> {
  const q0 = String(consulta ?? "").trim().slice(0, 80);
  if (!q0) return "Consulta vazia.";
  const COLS = "product_id,shop_id,titulo,preco,preco_promo,estoque,receita";
  let q = db.from("wa_produtos").select(COLS);
  if (/^\d{8,14}$/.test(q0)) q = q.eq("ean", q0);
  else if (/^\d{1,7}$/.test(q0)) q = q.eq("product_id", Number(q0));
  else for (const w of q0.split(/\s+/)) q = q.ilike("busca", `%${w.replace(/[%_\\]/g, "\\$&")}%`);
  const { data, error } = await q.order("titulo").limit(200);
  if (error) return "Erro ao consultar o catálogo.";
  const por = new Map<number, { t: string; r: boolean; lojas: string[]; preco: number | null; promo: number | null }>();
  for (const l of (data ?? []) as Linha[]) {
    const p = por.get(l.product_id) ?? { t: l.titulo, r: !!l.receita, lojas: [], preco: l.preco, promo: l.preco_promo };
    if ((l.estoque ?? 0) > 0) p.lojas.push(LOJAS[l.shop_id] ?? `loja ${l.shop_id}`);
    por.set(l.product_id, p);
  }
  if (!por.size) return "Nenhum produto encontrado.";
  const brl = (n: number | null) => (n == null ? "?" : `R$ ${Number(n).toFixed(2).replace(".", ",")}`);
  return [...por.entries()].slice(0, 6).map(([id, p]) =>
    `código ${id}: ${p.t} | preço ${brl(p.preco)}${p.promo != null && p.promo < (p.preco ?? Infinity) ? ` (promoção ${brl(p.promo)})` : ""} | ${p.lojas.length ? "em estoque: " + p.lojas.join(", ") : "sem estoque"}${p.r ? " | EXIGE RECEITA" : ""}`).join("\n");
}

export async function montarConversa(db: any, conversaId: string): Promise<{ historico: string; vazio: boolean }> {
  const { data: msgs } = await db.from("wa_mensagens").select("direcao,origem,tipo,texto,criado_em").eq("conversa_id", conversaId).neq("tipo", "nota").order("criado_em", { ascending: false }).limit(30);
  const linhas = ((msgs ?? []) as any[]).reverse().map((m) => {
    const quem = m.direcao === "entrada" ? "Cliente" : m.origem === "vendedor" ? "Atendente" : "Robô";
    const t = (m.texto ?? "").trim() || (m.tipo !== "text" ? `[${m.tipo}]` : "");
    return t ? `${quem}: ${t.slice(0, 600)}` : "";
  }).filter(Boolean);
  const { data: ctx } = await db.from("wa_conversas").select("contexto").eq("id", conversaId).maybeSingle();
  const cart = ((ctx as any)?.contexto?.carrinho ?? []) as any[];
  const { data: ped } = await db.from("wa_pedidos").select("itens,entrega,pagamento,endereco_texto,status").eq("conversa_id", conversaId).order("criado_em", { ascending: false }).limit(1);
  let extra = "";
  if (cart.length) extra += `\n\nCarrinho atual do cliente: ${cart.map((i) => `${i.q}x ${i.t}`).join("; ")}`;
  const p = (ped as any[])?.[0];
  if (p && ["aguardando", "liberado", "enviando", "erro"].includes(p.status)) {
    extra += `\n\nPedido em andamento (${p.status}): ${(p.itens ?? []).map((i: any) => `${i.q}x ${i.t}`).join("; ")}; ${p.entrega ? "entrega" : "retirada"}; pagamento ${p.pagamento ?? "?"}${p.endereco_texto ? `; endereço informado: ${p.endereco_texto}` : ""}`;
  }
  return { historico: linhas.join("\n") + extra, vazio: !linhas.length };
}

const SISTEMA_RECEITA = `Você ajuda um atendente de farmácia da Farmanutri (Montes Claros/MG) a ler uma foto que o cliente mandou pelo WhatsApp (pode ser uma receita médica, a caixa ou a bula de um remédio, ou qualquer outra foto).

Tarefa: leia o que está escrito ou impresso na imagem. Para cada medicamento que conseguir identificar, numa lista curta (uma linha cada), diga:
- o nome do medicamento como está na imagem;
- o princípio ativo, se você souber a partir do nome comercial;
- a concentração/dosagem, se estiver legível.

Regras:
- Você só transcreve e identifica o que está na imagem; nunca diz se a receita é válida, nunca sugere trocar de remédio, nunca calcula ou recomenda dose, nunca dá parecer clínico.
- Se a letra (receita manuscrita) estiver difícil de ler, diga isso claramente em vez de chutar um nome.
- Se a imagem não parecer ser de um remédio ou receita, diga isso em vez de inventar.
- Responda curto e em português, sem markdown. Termine sempre lembrando o atendente de conferir o que você leu com o cliente ou o farmacêutico antes de confiar, principalmente se a letra estiver difícil.`;

// Lê uma foto (receita, caixa de remédio) enviada pelo cliente e sugere nome + princípio ativo de cada medicamento.
// Só identifica o que está escrito na imagem: não é diagnóstico nem indicação de uso.
export async function analisarReceita(midiaBase64: string, mimeType: string, chave: string, modelo: string, chamar: typeof fetch = fetch): Promise<{ texto?: string; erro?: string }> {
  const r = await chamar("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: modelo, max_tokens: 1500, system: SISTEMA_RECEITA,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: mimeType, data: midiaBase64 } },
        { type: "text", text: "Leia essa foto e identifique o(s) medicamento(s), como combinado." },
      ] }],
    }),
  });
  if (!r.ok) { console.error("ia_receita", r.status, (await r.text()).slice(0, 300)); return { erro: r.status === 401 ? "ia_chave_invalida" : r.status === 429 ? "ia_ocupada" : "ia_indisponivel" }; }
  const j = await r.json();
  const texto = (j.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
  // Se cortou por max_tokens mas já tinha escrito algo, ainda vale mostrar pro atendente (avisando que foi cortado)
  // em vez de descartar tudo; só falha de verdade se não sobrou texto nenhum.
  if (j.stop_reason === "max_tokens") {
    console.error("ia_receita: resposta cortada por max_tokens");
    if (!texto) return { erro: "ia_cortada" };
    return { texto: texto.slice(0, 1500) + "\n\n(resposta cortada — toque em Analisar foto de novo se faltar algo)" };
  }
  return texto ? { texto: texto.slice(0, 1500) } : { erro: "ia_sem_resposta" };
}

// Conversa com a API da Anthropic. `chamar` existe só para os testes poderem trocar o fetch.
export async function sugerirResposta(db: any, conversaId: string, chave: string, modelo: string, chamar: typeof fetch = fetch): Promise<{ texto?: string; erro?: string }> {
  const { historico, vazio } = await montarConversa(db, conversaId);
  if (vazio) return { erro: "conversa_vazia" };
  const mensagens: any[] = [{ role: "user", content: `Conversa até agora (mais recente por último):\n\n${historico}\n\nEscreva a próxima mensagem do atendente.` }];
  for (let volta = 0; volta < 4; volta++) {
    const r = await chamar("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: modelo, max_tokens: 2000, system: SISTEMA, tools: FERRAMENTAS, messages: mensagens }),
    });
    if (!r.ok) { console.error("ia", r.status, (await r.text()).slice(0, 300)); return { erro: r.status === 401 ? "ia_chave_invalida" : r.status === 429 ? "ia_ocupada" : "ia_indisponivel" }; }
    const j = await r.json();
    const usos = (j.content ?? []).filter((b: any) => b.type === "tool_use");
    if (j.stop_reason === "tool_use" && usos.length) {
      mensagens.push({ role: "assistant", content: j.content });
      const resultados = [];
      for (const u of usos) resultados.push({ type: "tool_result", tool_use_id: u.id, content: await buscarParaIA(db, u.input?.consulta) });
      mensagens.push({ role: "user", content: resultados });
      continue;
    }
    if (j.stop_reason === "max_tokens") { console.error("ia: resposta cortada por max_tokens"); return { erro: "ia_cortada" }; }
    const texto = (j.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim().replace(/^["“]|["”]$/g, "");
    return texto ? { texto: texto.slice(0, 1500) } : { erro: "ia_sem_resposta" };
  }
  return { erro: "ia_sem_resposta" };
}
