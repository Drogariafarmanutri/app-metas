// Monitora a qualidade/limite de mensagens do número no WhatsApp (Meta). Desde out/2025 a Meta reavalia o
// tier a cada ~6h (bem mais rápido que antes), então uma queda de qualidade agora afeta o atendimento rápido.
// Se piorar, avisa a equipe pelo mesmo mecanismo de "recado interno" (wa_recados, já usado pelo gerente),
// que já aparece como aviso na tela de atendimento — sem precisar de nada novo na Farmanutri TV ou no painel.
const ORDEM_QUALIDADE: Record<string, number> = { RED: 0, YELLOW: 1, GREEN: 2, UNKNOWN: 2, NA: 2 };
const ORDEM_LIMITE: Record<string, number> = { TIER_250: 0, TIER_2K: 1, TIER_10K: 2, TIER_100K: 3, TIER_UNLIMITED: 4, UNTIERED: 4 };
const NOMES_LIMITE: Record<string, string> = { TIER_250: "250/dia", TIER_2K: "2 mil/dia", TIER_10K: "10 mil/dia", TIER_100K: "100 mil/dia", TIER_UNLIMITED: "ilimitado", UNTIERED: "sem tier" };

const INTERVALO_MS = 55 * 60 * 1000; // essas rotinas rodam a cada minuto; checar a Meta 1x/hora já é mais que suficiente

export async function verificarQualidadeMeta(db: any, waToken: string, chamar: typeof fetch = fetch, agora = Date.now()): Promise<{ checado: boolean; piorou: boolean; motivo?: string; atual?: Record<string, string> }> {
  if (!waToken) return { checado: false, piorou: false, motivo: "sem_token" };
  const { data: ultima } = await db.from("wa_config").select("valor").eq("chave", "meta_qualidade_checada_em").maybeSingle();
  if (ultima?.valor && agora - Date.parse(String(ultima.valor)) < INTERVALO_MS) return { checado: false, piorou: false, motivo: "ainda_nao_e_hora" };
  await db.from("wa_config").upsert({ chave: "meta_qualidade_checada_em", valor: new Date(agora).toISOString() }, { onConflict: "chave" });
  const { data: conv } = await db.from("wa_conversas").select("numero_id").order("criado_em", { ascending: false }).limit(1).maybeSingle();
  const numeroId = conv?.numero_id;
  if (!numeroId) return { checado: false, piorou: false, motivo: "sem_numero_ainda" };

  let r: Response;
  try {
    r = await chamar(`https://graph.facebook.com/v21.0/${numeroId}?fields=quality_rating,status,whatsapp_business_manager_messaging_limit`, {
      headers: { Authorization: `Bearer ${waToken}` }, signal: AbortSignal.timeout(15000),
    });
  } catch (e) { return { checado: false, piorou: false, motivo: `rede: ${String((e as Error)?.message ?? e)}` }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { checado: false, piorou: false, motivo: `meta_recusou: ${JSON.stringify(j).slice(0, 200)}` };

  const qualidade = String(j.quality_rating ?? "UNKNOWN").toUpperCase();
  const status = String(j.status ?? "").toUpperCase();
  const limite = String(j.whatsapp_business_manager_messaging_limit ?? "").toUpperCase();

  const { data: cfg } = await db.from("wa_config").select("chave,valor").in("chave", ["meta_quality_rating", "meta_status", "meta_messaging_limit"]);
  const antes: Record<string, string> = Object.fromEntries((cfg ?? []).map((c: any) => [c.chave, String(c.valor ?? "")]));

  const piorouQualidade = antes.meta_quality_rating && (ORDEM_QUALIDADE[qualidade] ?? 2) < (ORDEM_QUALIDADE[antes.meta_quality_rating] ?? 2);
  const piorouLimite = antes.meta_messaging_limit && limite && (ORDEM_LIMITE[limite] ?? 9) < (ORDEM_LIMITE[antes.meta_messaging_limit] ?? 9);
  const ficouRestrito = (status === "FLAGGED" || status === "RESTRICTED") && antes.meta_status !== status;

  // Guarda o estado atual (pra comparar na próxima rodada), um upsert por chave.
  for (const [chave, valor] of [["meta_quality_rating", qualidade], ["meta_status", status], ["meta_messaging_limit", limite]] as const) {
    if (valor) await db.from("wa_config").upsert({ chave, valor }, { onConflict: "chave" });
  }

  if (piorouQualidade || piorouLimite || ficouRestrito) {
    const partes: string[] = [];
    if (piorouQualidade) partes.push(`qualidade do número caiu de ${antes.meta_quality_rating} para ${qualidade}`);
    if (piorouLimite) partes.push(`limite de mensagens caiu de ${NOMES_LIMITE[antes.meta_messaging_limit] ?? antes.meta_messaging_limit} para ${NOMES_LIMITE[limite] ?? limite}`);
    if (ficouRestrito) partes.push(`status do número mudou para ${status}`);
    const texto = `⚠️ Atenção com o WhatsApp do BOTFARMANUTRI: ${partes.join("; ")}. Isso pode limitar quantas mensagens o robô consegue mandar — evite disparar recados em massa até normalizar.`;
    const { data: gerente } = await db.from("vendedores").select("user_id").eq("gestor", true).not("user_id", "is", null).limit(1).maybeSingle();
    if (gerente?.user_id) await db.from("wa_recados").insert({ de: gerente.user_id, para: null, texto });
    return { checado: true, piorou: true, motivo: partes.join("; "), atual: { qualidade, status, limite } };
  }
  return { checado: true, piorou: false, atual: { qualidade, status, limite } };
}
