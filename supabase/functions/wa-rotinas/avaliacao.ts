// Pedido de avaliação: algum tempo depois do aviso "saiu para entrega" / "pronto para retirada", o cliente recebe uma lista de 1 a 5 estrelas.
export const TEXTOS_AVAL: Record<string, string> = {
  avaliacao_pergunta: "Olá! Como foi sua experiência com a Farmanutri no pedido #{pedido}? Sua opinião ajuda a gente a melhorar. 💚",
};
const JANELA_MS = (24 * 60 - 5) * 60 * 1000; // o WhatsApp só aceita texto livre até 24 h depois da última mensagem do cliente
const JANELA_PEDIDO_MS = 6 * 3600 * 1000;    // só pergunta sobre pedidos finalizados nas últimas 6 h (evita despejar atrasados ao ligar)
export const LINHAS_NOTA = [
  { n: 5, t: "⭐⭐⭐⭐⭐ Excelente" }, { n: 4, t: "⭐⭐⭐⭐ Muito bom" }, { n: 3, t: "⭐⭐⭐ Regular" }, { n: 2, t: "⭐⭐ Ruim" }, { n: 1, t: "⭐ Péssimo" },
];
function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}
export function horaBrasilia(agora: number): number { return Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date(agora))) % 24; }
export async function config(db: any): Promise<Record<string, string>> {
  const { data } = await db.from("wa_config").select("chave,valor");
  return Object.fromEntries((data ?? []).map((c: any) => [c.chave, String(c.valor ?? "")]));
}

export async function pedirAvaliacoes(db: any, waToken: string, chamar: typeof fetch = fetch, agora = Date.now()): Promise<{ enviadas: number; puladas: number; motivo?: string }> {
  const cfg = await config(db);
  if (cfg.avaliacao_ativa !== "sim") return { enviadas: 0, puladas: 0, motivo: "desligada" };
  const h = horaBrasilia(agora);
  if (h < 8 || h >= 21) return { enviadas: 0, puladas: 0, motivo: "fora_do_horario" };
  const atrasoEntrega = Math.max(5, Number(cfg.avaliacao_atraso_entrega) || 60) * 60000;
  const atrasoRetirada = Math.max(5, Number(cfg.avaliacao_atraso_retirada) || 120) * 60000;
  const desde = new Date(agora - JANELA_PEDIDO_MS).toISOString();
  const { data: peds } = await db.from("wa_pedidos").select("id,conversa_id,entrega,avisou_saida_em,fase").eq("status", "enviado").in("fase", ["faturado", "entregue"])
    .is("pediu_avaliacao_em", null).gte("avisou_saida_em", desde).order("avisou_saida_em").limit(40);
  const { data: tx } = await db.from("wa_textos").select("texto").eq("chave", "avaliacao_pergunta").maybeSingle();
  const modelo = (tx?.texto as string | undefined) || TEXTOS_AVAL.avaliacao_pergunta;
  let enviadas = 0, puladas = 0;
  for (const p of (peds ?? []).filter((x: any) => x.avisou_saida_em && agora - Date.parse(x.avisou_saida_em) >= (x.entrega ? atrasoEntrega : atrasoRetirada)).slice(0, 15)) {
    const { data: pegou } = await db.from("wa_pedidos").update({ pediu_avaliacao_em: new Date(agora).toISOString() }).eq("id", p.id).is("pediu_avaliacao_em", null).select("id");
    if (!pegou?.length) continue; // outra execução pegou
    const falhou = async (m: string) => { await db.from("wa_pedidos").update({ aviso_erro: `avaliacao: ${m}`.slice(0, 200) }).eq("id", p.id); puladas++; };
    const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)").eq("id", p.conversa_id).maybeSingle();
    const tel = conv?.wa_contatos?.telefone as string | undefined;
    if (!conv || !tel) { await falhou("conversa_nao_encontrada"); continue; }
    { // número bloqueado pelo gerente: não pede avaliação
      const d = tel.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
      const { data: bl } = d.length >= 10 ? await db.from("wa_bloqueios").select("chave").eq("chave", d.slice(0, 2) + d.slice(-8)).maybeSingle() : { data: null };
      if (bl) { await falhou("bloqueado"); continue; }
    }
    if (!conv.ultima_msg_cliente_em || agora - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) { await falhou("janela_24h"); continue; }
    if (!waToken) { await falhou("sem_token"); continue; }
    const corpo = modelo.replace(/\{pedido\}/g, String(p.id));
    const r = await chamar(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "interactive", interactive: { type: "list", body: { text: corpo.slice(0, 1024) },
        action: { button: "⭐ Avaliar", sections: [{ title: "Sua nota", rows: LINHAS_NOTA.map((l) => ({ id: `nota:${p.id}:${l.n}`, title: l.t, description: `Pedido #${p.id}` })) }] } } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("avaliacao", r.status, JSON.stringify(j).slice(0, 200)); await falhou(`meta_${r.status}`); continue; }
    await db.from("wa_mensagens").insert({ conversa_id: conv.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: corpo + `\n\n▫ Lista "⭐ Avaliar": ${LINHAS_NOTA.map((l) => l.t).join(" · ")}`, status_envio: "sent" });
    await db.from("wa_conversas").update({ ultima_msg_em: new Date(agora).toISOString() }).eq("id", conv.id);
    enviadas++;
  }
  return { enviadas, puladas };
}
