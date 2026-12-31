// ATENDIMENTO PELA PÁGINA ("chatweb"): enquanto o cliente está com a página aberta e visível, as mensagens que iriam para o
// WhatsApp dele são entregues na página. Todo o resto do sistema continua chamando a Meta como sempre: é aqui, num ponto só,
// que o envio é desviado (interceptando o fetch para graph.facebook.com/.../messages). Regras de segurança:
//   - desligado em Configurações, tabela inexistente, erro de banco ou página fechada = vai pelo WhatsApp, como antes;
//   - mensagem entregue na página e não vista em ~1 minuto é reenviada pelo WhatsApp (reenviarNaoVistas, no wa-rotinas).
// Importe DEPOIS de simulacao.ts (o fetch simulado precisa ficar por baixo deste).
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_BASE = Deno.env.get("SUPABASE_URL") ?? "", CHAVE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
let cliente: any = null;
const db = () => (cliente ??= createClient(URL_BASE, CHAVE));

export const PREFIXO = "web.";                 // ids das mensagens entregues pela página ("web.in." = escritas pelo cliente nela)
export const VISIVEL_MS = 70_000;              // a página dá sinal a cada ~25 s; sem sinal por mais que isto = fechada
const VALIDADE_MS = 20 * 3600_000;             // o link vence antes da janela de 24 h do WhatsApp
const SEM_VER_MS = 60_000;
const PAGINA = Deno.env.get("PAGINA_URL") ?? "https://drogariafarmanutri.com.br/atendimento/";
// Telefone de cada número (para o botão "Voltar para o WhatsApp").
const TELEFONES: Record<string, string> = { "644765092054426": "553832124433", "665029300027668": "553832231139", "545175952018961": "553832162700" };
export const telefoneDoNumero = (numeroId: string) => TELEFONES[numeroId] ?? "553832124433";

export type ConfigPagina = { ativa: boolean; numeros: Set<string>; percentual: number; testadores: Set<string> };
let cache: { em: number; cfg: ConfigPagina } | null = null;
/** DDD + 8 últimos dígitos (com ou sem o 9). */
export function chaveTel(tel: string): string {
  let d = String(tel ?? "").replace(/\D/g, "");
  if (/^55\d{10,11}$/.test(d)) d = d.slice(2);
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d;
}
export async function configPagina(): Promise<ConfigPagina> {
  if (cache && Date.now() - cache.em < 15_000) return cache.cfg;
  const { data } = await db().from("wa_config").select("chave,valor").in("chave", ["pagina_ativa", "pagina_numeros", "pagina_percentual", "pagina_testadores"]);
  const c: Record<string, string> = Object.fromEntries((data ?? []).map((x: any) => [x.chave, String(x.valor ?? "")]));
  const lista = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const pct = parseInt(c.pagina_percentual ?? "", 10);
  const cfg = { ativa: c.pagina_ativa === "sim", numeros: new Set(lista(c.pagina_numeros)), percentual: Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0, testadores: new Set(lista(c.pagina_testadores).map(chaveTel)) };
  cache = { em: Date.now(), cfg };
  return cfg;
}
export const ligadaNo = (c: ConfigPagina, numeroId: string) => c.ativa && c.numeros.has(numeroId);

export async function hash(t: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");
}
export const topicoDe = (tokenHash: string) => `pagina:${tokenHash}`;

// ---------- convite ----------
/** Mesmo cliente, mesma resposta: o sorteio é pelo telefone, então ele não vê o convite num dia e no outro não. */
export async function noPercentual(tel: string, pct: number): Promise<boolean> {
  return parseInt((await hash("pagina:" + chaveTel(tel))).slice(0, 8), 16) % 100 < pct;
}
/** Prepara o convite (botão de link) ou devolve null se este cliente não deve recebê-lo. */
export async function prepararConvite(p: { conversaId: any; numeroId: string; telefone: string; para: string; texto: string }): Promise<{ sessaoId: string; interactive: Record<string, unknown> } | null> {
  const c = await configPagina();
  if (!ligadaNo(c, p.numeroId)) return null;
  const testador = c.testadores.has(chaveTel(p.telefone));
  if (!testador && !(await noPercentual(p.telefone, c.percentual))) return null;
  // Já recebeu 3 convites seguidos e não abriu nenhum: não insiste.
  const { data: ult, error } = await db().from("wa_pagina_sessoes").select("aberta_em").eq("para", p.para).order("convidada_em", { ascending: false }).limit(3);
  if (error) return null;
  if (!testador && ult.length === 3 && ult.every((x: any) => !x.aberta_em)) return null;
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, "-").replace(/\//g, "_");
  const { data: s, error: e2 } = await db().from("wa_pagina_sessoes")
    .insert({ token_hash: await hash(token), conversa_id: p.conversaId, numero_id: p.numeroId, para: p.para, expira_em: new Date(Date.now() + VALIDADE_MS).toISOString() }).select("id").single();
  if (e2 || !s) { console.error("pagina: convite", e2?.message); return null; }
  const url = PAGINA + (Deno.env.get("WA_SIMULAR") === "1" ? "?a=teste" : "") + "#" + token; // depois do "#" o endereço não vai para nenhum servidor nem estatística
  return { sessaoId: s.id, interactive: { type: "cta_url", body: { text: p.texto.slice(0, 1024) }, footer: { text: "Mesma equipe. Sem senha e sem instalar nada." }, action: { name: "cta_url", parameters: { display_text: "Abrir atendimento", url } } } };
}
export async function conviteEnviado(sessaoId: string) { await db().from("wa_pagina_sessoes").update({ desde: new Date().toISOString() }).eq("id", sessaoId); }
export async function conviteFalhou(sessaoId: string) { await db().from("wa_pagina_sessoes").delete().eq("id", sessaoId); }

/** O cliente escreveu no WhatsApp: a conversa volta para lá (a página oferece "continuar por aqui"). */
export async function voltarAoWhatsApp(conversaId: any) {
  if (!(await configPagina()).ativa) return;
  const { data } = await db().from("wa_pagina_sessoes").update({ no_whatsapp: true, voltou_em: new Date().toISOString(), visto_em: null })
    .eq("conversa_id", conversaId).eq("no_whatsapp", false).not("aberta_em", "is", null).select("token_hash");
  if (!data?.length) return;
  await db().from("wa_conversas").update({ canal: "whatsapp" }).eq("id", conversaId);
  for (const s of data) await avisar(s.token_hash);
}

/** Toca a campainha da página (sem conteúdo): ela busca as novidades com o próprio link. */
async function avisar(tokenHash: string) {
  try {
    await original(`${URL_BASE}/realtime/v1/api/broadcast`, {
      method: "POST", signal: AbortSignal.timeout(3000), headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: topicoDe(tokenHash), event: "novo", payload: {} }] }),
    });
  } catch (e) { console.error("pagina: campainha", String(e)); } // a página também confere sozinha
}

// ---------- desvio do envio ----------
const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const NA_PAGINA = new Set(["text", "image", "video", "sticker", "interactive"]);
async function desviar(numeroId: string, bruto: unknown): Promise<Response | null> {
  let corpo: any; try { corpo = JSON.parse(String(bruto ?? "")); } catch { return null; }
  if (!corpo?.to || !NA_PAGINA.has(corpo.type)) return null;
  if (!ligadaNo(await configPagina(), numeroId)) return null;
  const agora = Date.now();
  const { data } = await db().from("wa_pagina_sessoes").select("id,conversa_id,token_hash").eq("para", String(corpo.to)).eq("numero_id", numeroId).eq("no_whatsapp", false)
    .gt("visto_em", new Date(agora - VISIVEL_MS).toISOString()).gt("expira_em", new Date(agora).toISOString()).order("visto_em", { ascending: false }).limit(1);
  const s = data?.[0];
  if (!s) return null;
  // Formulário, catálogo e botão nativo de Pix só existem no WhatsApp: recusa, e quem enviou cai na versão em texto (que a página mostra).
  if (corpo.type === "interactive" && !["button", "list"].includes(corpo.interactive?.type)) return resposta(400, { error: { message: "nao_disponivel_na_pagina" } });
  const id = crypto.randomUUID();
  const { error } = await db().from("wa_pagina_envios").insert({ id, sessao_id: s.id, conversa_id: s.conversa_id, numero_id: numeroId, corpo });
  if (error) { console.error("pagina: envio", error.message); return null; }
  await avisar(s.token_hash);
  return resposta(200, { messaging_product: "whatsapp", messages: [{ id: PREFIXO + id }] });
}

const g = globalThis as any;
const original: typeof fetch = g.__fetchSemPagina ?? globalThis.fetch.bind(globalThis);
if (!g.__fetchSemPagina) {
  g.__fetchSemPagina = original;
  globalThis.fetch = async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const m = (init?.method ?? "GET").toUpperCase() === "POST" ? url.match(/^https:\/\/graph\.facebook\.com\/v[\d.]+\/([^/]+)\/messages$/) : null;
    if (m) { try { const r = await desviar(m[1], init?.body); if (r) return r; } catch (e) { console.error("pagina: desvio", String(e)); } }
    return original(input as any, init);
  };
}

/** A cada minuto: o que foi para a página e o cliente não viu vai pelo WhatsApp, uma vez só. */
export async function reenviarNaoVistas(waToken: string, agora = Date.now()): Promise<{ reenviadas: number; falhas: number }> {
  let reenviadas = 0, falhas = 0;
  if (!waToken) return { reenviadas, falhas };
  const { data } = await db().from("wa_pagina_envios").select("id,conversa_id,numero_id,corpo").is("lida_em", null).is("reenviada_em", null)
    .lt("criado_em", new Date(agora - SEM_VER_MS).toISOString()).gt("criado_em", new Date(agora - 23 * 3600_000).toISOString()).order("criado_em").limit(40);
  for (const e of data ?? []) {
    const { data: pegou } = await db().from("wa_pagina_envios").update({ reenviada_em: new Date(agora).toISOString() }).eq("id", e.id).is("lida_em", null).is("reenviada_em", null).select("id");
    if (!pegou?.length) continue;
    let r: Response | null = null, j: any = {};
    try {
      r = await original(`https://graph.facebook.com/v21.0/${e.numero_id}/messages`, { method: "POST", signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" }, body: JSON.stringify(e.corpo) });
      j = await r.json().catch(() => ({}));
    } catch (x) { console.error("pagina: reenvio", String(x)); }
    if (r?.ok) reenviadas++; else { falhas++; console.error("pagina: reenvio recusado", r?.status, JSON.stringify(j).slice(0, 200)); }
    await db().from("wa_mensagens").update(r?.ok ? { wa_id: j.messages?.[0]?.id ?? null, status_envio: "sent" } : { status_envio: "failed" }).eq("wa_id", PREFIXO + e.id);
    await db().from("wa_conversas").update({ canal: "whatsapp" }).eq("id", e.conversa_id).eq("canal", "pagina");
  }
  return { reenviadas, falhas };
}
