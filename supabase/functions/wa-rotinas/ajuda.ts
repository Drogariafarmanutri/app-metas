// Cliente parado no menu principal por mais de 3 minutos: pode estar com dificuldade com o robô, então vai para a fila de atendimento.
// Roda junto das outras rotinas (a cada minuto). Só conversas com o robô, na etapa "menu", cuja última mensagem foi o menu principal (botões
// "Consultar preço" / "Falar c/ atendente"), dentro do horário de atendimento e sem passar de 30 min parado (evita pegar conversa antiga).
import { horaBrasilia } from "./avaliacao.ts";
export const TEXTO_MENU_AJUDA = "Percebi que você pode estar com alguma dificuldade. 💚 Já chamei uma pessoa da nossa equipe para te atender, é só aguardar um instante.";
const ESPERA_MIN = 3, LIMITE_MIN = 30;
function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}

export async function ajudarQuemParouNoMenu(db: any, waToken: string, chamar: typeof fetch = fetch, agora = Date.now()): Promise<{ encaminhadas: number; motivo?: string }> {
  const h = horaBrasilia(agora);
  if (h < 8 || h >= 21) return { encaminhadas: 0, motivo: "fora_do_horario" };
  const { data: cfg } = await db.from("wa_config").select("valor").eq("chave", "menu_ajuda_ativo").maybeSingle();
  if (cfg && String(cfg.valor).toLowerCase() === "nao") return { encaminhadas: 0, motivo: "desligada" };
  const de = new Date(agora - LIMITE_MIN * 60000).toISOString(), ate = new Date(agora - ESPERA_MIN * 60000).toISOString();
  const { data: convs } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)")
    .eq("status", "bot").eq("etapa", "menu").gte("ultima_msg_em", de).lte("ultima_msg_em", ate).not("ultima_msg_cliente_em", "is", null).limit(30);
  const { data: tx } = await db.from("wa_textos").select("texto").eq("chave", "menu_ajuda").maybeSingle();
  const texto = (tx?.texto as string | undefined) || TEXTO_MENU_AJUDA;
  let encaminhadas = 0;
  for (const c of convs ?? []) {
    const { data: ult } = await db.from("wa_mensagens").select("direcao,origem,texto").eq("conversa_id", c.id).order("criado_em", { ascending: false }).limit(1);
    const u = ult?.[0];
    if (!u || u.direcao !== "saida" || u.origem !== "bot" || !String(u.texto ?? "").includes("Botões: Consultar preço")) continue; // só o menu principal
    // Reserva a conversa antes de falar: o filtro por status/etapa impede que duas execuções peguem a mesma.
    const { data: pegou } = await db.from("wa_conversas").update({ status: "fila", setor: "televendas", etapa: "encaminhada", ultima_msg_em: new Date(agora).toISOString() })
      .eq("id", c.id).eq("status", "bot").eq("etapa", "menu").select("id");
    if (!pegou?.length) continue;
    encaminhadas++;
    const tel = c.wa_contatos?.telefone as string | undefined;
    if (!tel || !waToken || agora - Date.parse(c.ultima_msg_cliente_em) > (24 * 60 - 5) * 60000) continue; // sem janela de 24 h: vai para a fila sem aviso
    try {
      const r = await chamar(`https://graph.facebook.com/v21.0/${c.numero_id}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "text", text: { body: texto.slice(0, 1024) } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { console.error("menu_ajuda", r.status, JSON.stringify(j).slice(0, 200)); continue; }
      await db.from("wa_mensagens").insert({ conversa_id: c.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto, status_envio: "sent" });
    } catch (e) { console.error("menu_ajuda", String(e)); }
  }
  return { encaminhadas };
}
