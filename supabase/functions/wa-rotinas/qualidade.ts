// Confere de hora em hora, na Meta, a saúde de CADA número do WhatsApp: nota de qualidade (Alta/Média/Baixa), situação do
// número, limite de conversas e se a Meta deixa enviar (health_status, que também acusa conta bloqueada ou falta de
// pagamento). Se algo piorar, manda recado aos gerentes. O retrato fica em wa_config (meta_saude:<numero_id>) e aparece
// em Configurações › Saúde do WhatsApp.
// Antes, só o número da conversa mais recente era conferido, e a comparação misturava um número com o outro.
import { avisarGerentes, NUMEROS } from "../_shared/saude.ts";

const ORDEM_QUALIDADE: Record<string, number> = { RED: 0, YELLOW: 1 };                        // GREEN, UNKNOWN e NA contam como bom (2)
const NOMES_QUALIDADE: Record<string, string> = { RED: "Baixa", YELLOW: "Média", GREEN: "Alta" };
const ORDEM_LIMITE: Record<string, number> = { TIER_50: 0, TIER_250: 1, TIER_1K: 2, TIER_2K: 3, TIER_10K: 4, TIER_100K: 5, TIER_UNLIMITED: 6 };
const NOMES_LIMITE: Record<string, string> = { TIER_50: "50 por dia", TIER_250: "250 por dia", TIER_1K: "1 mil por dia", TIER_2K: "2 mil por dia", TIER_10K: "10 mil por dia", TIER_100K: "100 mil por dia", TIER_UNLIMITED: "sem limite" };
const ORDEM_ENVIO: Record<string, number> = { BLOCKED: 0, LIMITED: 1 };
const INTERVALO_MS = 55 * 60 * 1000;      // a rotina roda a cada minuto; perguntar à Meta 1x por hora basta
const FALHAS_PARA_AVISAR = 3;             // ~3 h sem conseguir consultar um número (número banido pode simplesmente sumir)

export type Saude = { qualidade: string; status: string; limite: string; envio: string; motivos: string[]; em: string; falhas: number; erro: string; obs?: string };
const nota = (m: Record<string, number>, v: string | undefined, bom: number) => m[v ?? ""] ?? bom;

/** O que piorou de um retrato para o outro, em português. Sem retrato anterior, compara com "tudo bem". */
export function pioras(antes: Partial<Saude> | null, agora: Saude): string[] {
  const p: string[] = [];
  if (nota(ORDEM_QUALIDADE, agora.qualidade, 2) < nota(ORDEM_QUALIDADE, antes?.qualidade, 2)) p.push(`a nota caiu para ${NOMES_QUALIDADE[agora.qualidade]}`);
  if (agora.status && agora.status !== "CONNECTED" && agora.status !== antes?.status) p.push(`a situação do número mudou para ${agora.status}`);
  if (nota(ORDEM_ENVIO, agora.envio, 2) < nota(ORDEM_ENVIO, antes?.envio, 2)) p.push(`${agora.envio === "BLOCKED" ? "a Meta BLOQUEOU o envio de mensagens" : "a Meta limitou o envio de mensagens"}${agora.motivos.length ? ` (${agora.motivos.join("; ")})` : ""}`);
  if (antes?.limite && agora.limite in ORDEM_LIMITE && antes.limite in ORDEM_LIMITE && ORDEM_LIMITE[agora.limite] < ORDEM_LIMITE[antes.limite]) p.push(`o limite de conversas caiu para ${NOMES_LIMITE[agora.limite]}`);
  return p;
}

function lerSaude(j: any, em: string): Saude {
  const h = j?.health_status ?? {};
  // só quem de fato atrapalha o envio; "errors" de ligação telefônica vem em entidades que continuam AVAILABLE
  const motivos: string[] = (Array.isArray(h.entities) ? h.entities : []).filter((e: any) => e?.can_send_message && e.can_send_message !== "AVAILABLE")
    .flatMap((e: any) => [...(e.errors ?? []).map((x: any) => String(x?.error_description ?? "")), ...(e.additional_info ?? []).map(String)]).filter(Boolean);
  let envio = String(h.can_send_message ?? "").toUpperCase(), obs = "";
  // nome de exibição ainda em aprovação: o número envia normalmente, só o limite é menor. Não é problema, é só uma observação.
  if (envio === "LIMITED" && motivos.length && motivos.every((m) => /display name has not been approved/i.test(m))) {
    envio = "AVAILABLE"; motivos.length = 0;
    obs = "A Meta ainda não aprovou o nome de exibição deste número. Ele envia normalmente, e o limite aumenta quando o nome for aprovado.";
  }
  return {
    qualidade: String(j?.quality_rating ?? "UNKNOWN").toUpperCase(), status: String(j?.status ?? "").toUpperCase(),
    limite: String(j?.whatsapp_business_manager_messaging_limit ?? "").toUpperCase(), envio,
    motivos: [...new Set<string>(motivos)].slice(0, 4).map((m) => m.slice(0, 300)), em, falhas: 0, erro: "", obs,
  };
}

/** Quais avisos o app da Meta está configurado para mandar ao robô (só leitura). null = não deu para saber. */
async function camposDoWebhook(waToken: string, segredo: string, chamar: typeof fetch): Promise<string[] | null> {
  if (!segredo) return null;
  try {
    const h = { headers: { Authorization: `Bearer ${waToken}` }, signal: AbortSignal.timeout(15000) };
    const d = await (await chamar(`https://graph.facebook.com/v21.0/debug_token?input_token=${encodeURIComponent(waToken)}`, h)).json();
    const app = String(d?.data?.app_id ?? ""); if (!/^\d+$/.test(app)) return null;
    const r = await chamar(`https://graph.facebook.com/v21.0/${app}/subscriptions`, { headers: { Authorization: `Bearer ${app}|${segredo}` }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const s = ((await r.json())?.data ?? []).find((x: any) => x?.object === "whatsapp_business_account");
    return (s?.fields ?? []).map((f: any) => String(f?.name ?? f)).filter(Boolean);
  } catch { return null; }
}

export async function verificarQualidadeMeta(db: any, waToken: string, chamar: typeof fetch = fetch, agora = Date.now(), segredo = ""): Promise<Record<string, unknown>> {
  if (!waToken) return { checado: false, motivo: "sem_token" };
  const { data: ultima } = await db.from("wa_config").select("valor").eq("chave", "meta_qualidade_checada_em").maybeSingle();
  if (ultima?.valor && agora - Date.parse(String(ultima.valor)) < INTERVALO_MS) return { checado: false, motivo: "ainda_nao_e_hora" };
  const em = new Date(agora).toISOString();
  await db.from("wa_config").upsert({ chave: "meta_qualidade_checada_em", valor: em }, { onConflict: "chave" });

  const ids = Object.keys(NUMEROS);
  const { data: ant } = await db.from("wa_config").select("chave,valor").in("chave", ids.map((id) => `meta_saude:${id}`));
  const antes: Record<string, Saude | null> = {};
  for (const a of ant ?? []) { try { antes[String(a.chave).split(":")[1]] = JSON.parse(String(a.valor)); } catch { /* retrato ilegível: começa de novo */ } }

  const problemas: string[] = [], resumo: Record<string, string> = {};
  const novos = await Promise.all(ids.map(async (id) => {
    let s: Saude;
    try {
      const r = await chamar(`https://graph.facebook.com/v21.0/${id}?fields=quality_rating,status,whatsapp_business_manager_messaging_limit,health_status`, { headers: { Authorization: `Bearer ${waToken}` }, signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(String(j?.error?.message ?? `código ${r.status}`));
      s = lerSaude(j, em);
    } catch (e) {
      const v = antes[id]; // mantém o último retrato bom e conta as falhas seguidas
      s = { qualidade: v?.qualidade ?? "", status: v?.status ?? "", limite: v?.limite ?? "", envio: v?.envio ?? "", motivos: v?.motivos ?? [], obs: v?.obs ?? "", em: v?.em ?? "", falhas: (v?.falhas ?? 0) + 1, erro: String((e as Error)?.message ?? e).slice(0, 200) };
    }
    return [id, s] as const;
  }));
  for (const [id, s] of novos) {
    const nome = NUMEROS[id].rotulo;
    if (s.falhas) { if (s.falhas === FALHAS_PARA_AVISAR) problemas.push(`${nome}: não consigo consultar este número na Meta há cerca de ${FALHAS_PARA_AVISAR} horas`); }
    else { const p = pioras(antes[id] ?? null, s); if (p.length) problemas.push(`${nome}: ${p.join("; ")}`); }
    resumo[nome] = s.falhas ? `falha ${s.falhas}` : `${s.qualidade}/${s.status}/${s.envio || "?"}`;
    await db.from("wa_config").upsert({ chave: `meta_saude:${id}`, valor: JSON.stringify(s) }, { onConflict: "chave" });
  }
  if (problemas.length) await avisarGerentes(db, `🚨 Saúde do WhatsApp — ${problemas.join(" | ")}. Veja em Configurações › 🛡 Saúde do WhatsApp.`);

  const campos = await camposDoWebhook(waToken, segredo, chamar);
  if (campos) await db.from("wa_config").upsert({ chave: "meta_webhook_campos", valor: campos.join(",") }, { onConflict: "chave" });
  await db.from("wa_config").delete().like("chave", "meta_aviso:%").lt("chave", `meta_aviso:${new Date(agora - 365 * 86400_000).toISOString()}`); // guarda 1 ano de avisos
  return { checado: true, piorou: problemas.length > 0, numeros: resumo };
}
