// Monitoria de atendimento via IA (#4): conversas em que um atendente (pessoa) participou e já terminaram (fechadas
// ou sem mensagem nova há um tempo) são avaliadas pela IA (nota 1 a 10), com os critérios que o gerente escreveu
// em Configurações. Nunca manda nada ao cliente — só lê a conversa já terminada e grava a nota. Desligada por padrão.
// Segredo necessário (o mesmo do assistente de IA do atendente): ANTHROPIC_API_KEY. Opcional: IA_MODELO.
const MODELO_PADRAO = "claude-haiku-5-5"; // nota de qualidade não precisa do modelo mais caro
const JANELA_PARADA_MS = 30 * 60 * 1000; // considera "terminada" se não tem vendedor mandando mensagem há 30 min
const JANELA_DIAS_MS = 7 * 24 * 60 * 60 * 1000; // só dá nota a atendimentos da última semana

export async function avaliarAtendimentoIA(db: any, chave: string, modelo: string = MODELO_PADRAO, chamar: typeof fetch = fetch, agora = Date.now()): Promise<{ avaliadas: number; puladas: number; motivo?: string }> {
  const { data: cfg } = await db.from("wa_config").select("chave,valor").in("chave", ["monitoria_ia_ativa", "monitoria_ia_criterios"]);
  const c = Object.fromEntries((cfg ?? []).map((x: any) => [x.chave, String(x.valor ?? "")]));
  if (c.monitoria_ia_ativa !== "sim") return { avaliadas: 0, puladas: 0, motivo: "desligada" };
  if (!chave) return { avaliadas: 0, puladas: 0, motivo: "sem_chave" };
  const criterios = c.monitoria_ia_criterios || "Educação, clareza e rapidez no atendimento.";
  const limite = new Date(agora - JANELA_PARADA_MS).toISOString();

  // Candidatas: o banco já devolve só as que têm atendente, estão paradas, ainda sem nota e dos últimos 7 dias.
  const { data: convs, error: erroPendentes } = await db.rpc("wa_monitoria_pendentes", {
    p_parada: limite, p_desde: new Date(agora - JANELA_DIAS_MS).toISOString(), p_limite: 15, // não gasta a cota toda numa execução só
  });
  if (erroPendentes) { console.error("monitoria_ia pendentes", String(erroPendentes.message ?? erroPendentes)); return { avaliadas: 0, puladas: 0, motivo: "erro_consulta" }; }
  let avaliadas = 0, puladas = 0;
  for (const conv of (convs ?? [])) {
    // As 80 mais recentes, em ordem de conversa, sem o histórico importado do BotVendas.
    const { data: recentes } = await db.from("wa_mensagens").select("wa_id,direcao,origem,tipo,texto,vendedor_id,criado_em").eq("conversa_id", conv.id).order("criado_em", { ascending: false }).limit(80);
    const msgs = (recentes ?? []).filter((m: any) => !String(m.wa_id ?? "").startsWith("bv:")).reverse();
    const temVendedor = msgs.some((m: any) => m.origem === "vendedor");
    if (!temVendedor) continue; // só avalia atendimento humano, não o robô sozinho
    const transcricao = msgs.map((m: any) => {
      const quem = m.direcao === "entrada" ? "Cliente" : m.origem === "vendedor" ? "Atendente" : "Robô";
      const t = (m.texto ?? "").trim() || (m.tipo !== "text" ? `[${m.tipo}]` : "");
      return t ? `${quem}: ${t.slice(0, 500)}` : "";
    }).filter(Boolean).join("\n").slice(0, 6000);
    if (!transcricao) continue;
    const vendedorId = msgs.find((m: any) => m.origem === "vendedor")?.vendedor_id ?? conv.vendedor_id ?? null;

    const sistema = `Você avalia a qualidade do atendimento humano (farmacêutico/vendedor) numa conversa de WhatsApp de uma farmácia de Montes Claros/MG.
Critérios definidos pelo gerente: ${criterios}
Dê uma nota de 1 a 10 (10 = excelente) e um comentário curto (até 200 caracteres) explicando a nota, em português.
Responda SOMENTE com um JSON válido, sem nada antes ou depois: {"nota": <inteiro 1-10>, "comentario": "<texto>"}`;
    let r: Response;
    try {
      r = await chamar("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": chave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: modelo, max_tokens: 300, system: sistema, messages: [{ role: "user", content: `Conversa:\n\n${transcricao}` }] }),
        signal: AbortSignal.timeout(30000),
      });
    } catch (e) { console.error("monitoria_ia rede", String(e)); puladas++; continue; }
    if (!r.ok) { console.error("monitoria_ia", r.status, (await r.text()).slice(0, 300)); puladas++; continue; }
    const j = await r.json().catch(() => ({}));
    const texto = (j.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
    let nota: number | null = null, comentario = "";
    try {
      const m2 = texto.match(/\{[\s\S]*\}/);
      const obj = JSON.parse(m2 ? m2[0] : texto);
      nota = Math.round(Number(obj.nota));
      comentario = String(obj.comentario ?? "").slice(0, 300);
    } catch { puladas++; continue; }
    if (!Number.isInteger(nota) || nota < 1 || nota > 10) { puladas++; continue; }
    const { error } = await db.from("wa_avaliacoes_ia").insert({ conversa_id: conv.id, vendedor_id: vendedorId, nota, comentario });
    if (error) { console.error("monitoria_ia insert", String(error)); puladas++; continue; }
    avaliadas++;
  }
  return { avaliadas, puladas };
}
