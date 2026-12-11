// Recuperar conversas perdidas: lembrete único quando o cliente some depois da resposta do vendedor.
import { config, horaBrasilia } from "./avaliacao.ts";
export const TEXTO_RECUPERACAO = "Olá! Passando para saber se ficou alguma dúvida sobre o atendimento de hoje. Posso ajudar a finalizar seu pedido? 💚";
const JANELA_MS = (24 * 60 - 5) * 60 * 1000;
function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}

export async function recuperarConversas(db: any, waToken: string, chamar: typeof fetch = fetch, agora = Date.now()): Promise<{ enviadas: number; puladas: number; motivo?: string }> {
  const cfg = await config(db);
  if (cfg.recuperacao_ativa !== "sim") return { enviadas: 0, puladas: 0, motivo: "desligada" };
  const h = horaBrasilia(agora);
  if (h < 8 || h >= 21) return { enviadas: 0, puladas: 0, motivo: "fora_do_horario" };
  const horas = Math.min(20, Math.max(1, Number(cfg.recuperacao_horas) || 3));
  const limite = new Date(agora - horas * 3600000).toISOString();
  const { data: convs } = await db.from("wa_conversas").select("id,numero_id,status,ultima_msg_em,ultima_msg_cliente_em,recuperacao_em,wa_contatos(telefone)")
    .in("status", ["fila", "atendendo"]).lte("ultima_msg_em", limite).not("ultima_msg_cliente_em", "is", null).order("ultima_msg_em", { ascending: false }).limit(60);
  const { data: tx } = await db.from("wa_textos").select("texto").eq("chave", "recuperacao_mensagem").maybeSingle();
  const texto = (tx?.texto as string | undefined) || TEXTO_RECUPERACAO;
  let enviadas = 0, puladas = 0;
  for (const c of (convs ?? []).slice(0, 15)) {
    const tel = c.wa_contatos?.telefone as string | undefined;
    if (!tel) continue;
    if (agora - Date.parse(c.ultima_msg_cliente_em) > JANELA_MS) continue; // janela de 24 h fechada: não dá mais para escrever
    if (c.recuperacao_em && Date.parse(c.recuperacao_em) >= Date.parse(c.ultima_msg_cliente_em)) continue; // já lembrou desde a última fala do cliente
    const { data: ult } = await db.from("wa_mensagens").select("direcao,origem").eq("conversa_id", c.id).order("criado_em", { ascending: false }).limit(1);
    if (ult?.[0]?.direcao !== "saida" || ult[0].origem !== "vendedor") continue; // só quando a última fala foi do vendedor
    if (!waToken) { puladas++; continue; }
    const { data: pegou } = await db.from("wa_conversas").update({ recuperacao_em: new Date(agora).toISOString() }).eq("id", c.id)
      .or(`recuperacao_em.is.null,recuperacao_em.lt.${c.ultima_msg_cliente_em}`).select("id");
    if (!pegou?.length) continue;
    const r = await chamar(`https://graph.facebook.com/v21.0/${c.numero_id}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "text", text: { body: texto.slice(0, 1024) } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("recuperacao", r.status, JSON.stringify(j).slice(0, 200)); puladas++; continue; }
    await db.from("wa_mensagens").insert({ conversa_id: c.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto, status_envio: "sent" });
    enviadas++;
  }
  return { enviadas, puladas };
}
