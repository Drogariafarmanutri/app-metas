// Rastreio da entrega. Três usos, cada um com a sua proteção:
//   1) Celular do entregador (aplicativo Traccar Client): ?id=<chave do aparelho>&lat=&lon=&timestamp=&accuracy= (na URL, em formulário
//      ou em JSON). Fora de rota a posição é DESCARTADA: só fica o horário do sinal, para a tela dizer se o aplicativo está ligado.
//   2) Mapa do cliente: { token } (link secreto que ele recebeu). Vale até a entrega ser concluída, ou no máximo 6 horas.
//   3) Entregador ou gerente logado: { acao: "situacao" | "configurar" | "sair" | "encerrar", ... }
//        configurar { concordo: true } devolve a chave do aparelho (só aparece nessa hora) · sair { itens: [{ t: "p"|"a", id }], sem_mapa? }
import "../_shared/simulacao.ts";
import { hash } from "../_shared/pagina.ts";
import { modoRastreio, rastreiaCliente, TEXTO_SAIU_SEM_MAPA, textoRastreio } from "../_shared/rastreio.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
const MAPA = "https://drogariafarmanutri.github.io/app-metas/entrega/";
const JANELA_MS = (24 * 60 - 5) * 60_000, SINAL_MS = 5 * 60_000, VELHA_MS = 10 * 60_000;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (s: number, o: unknown) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const aleatorio = (n: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const para = (tel: string) => { const d = String(tel).replace(/\D/g, ""); return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d; };
const primeiroNome = (n: unknown) => { const p = String(n ?? "").trim().split(/\s+/)[0] ?? ""; return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "O entregador"; };
const rotaDe = async (eu: string) => { const { data, error } = await db.rpc("wa_rastreio_rota", { p_entregador: eu }); if (error) throw new Error(error.message); return (data ?? []) as any[]; };

// ---------- 1) celular ----------
function quando(v: unknown): number {
  const t = String(v ?? "").trim(); if (!t) return Date.now();
  const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) * (Number(t) < 1e11 ? 1000 : 1) : Date.parse(t);
  return Number.isFinite(n) ? Math.min(n, Date.now()) : Date.now();
}
async function aparelho(p: Record<string, unknown>): Promise<Response> {
  const chave = String(p.id ?? p.deviceid ?? "");
  const { data: a } = chave.length >= 20 && chave.length <= 64 ? await db.from("wa_rastreio_aparelhos").select("entregador").eq("chave_hash", await hash(chave)).maybeSingle() : { data: null };
  if (!a) return json(401, { erro: "aparelho" });
  await db.from("wa_rastreio_aparelhos").update({ visto_em: new Date().toISOString() }).eq("entregador", a.entregador);
  if (!(await rotaDe(a.entregador)).length) { await db.from("wa_rastreio_posicoes").delete().eq("entregador", a.entregador); return json(200, { ok: true }); }
  const lat = Number(p.lat), lon = Number(p.lon), prec = Number(p.accuracy), em = quando(p.timestamp);
  if (p.lat == null || p.lon == null || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) return json(200, { ok: true });
  if (Number.isFinite(prec) && prec > 500) return json(200, { ok: true }); // posição de antena, longe demais da real
  const { data: ant } = await db.from("wa_rastreio_posicoes").select("em").eq("entregador", a.entregador).maybeSingle();
  if (!ant || Date.parse(ant.em) < em) await db.from("wa_rastreio_posicoes").upsert({ entregador: a.entregador, lat, lon, precisao: Number.isFinite(prec) ? prec : null, em: new Date(em).toISOString() });
  return json(200, { ok: true });
}

// ---------- 2) cliente ----------
async function mapa(token: string): Promise<Response> {
  if (token.length < 20 || token.length > 64) return json(404, { situacao: "invalido" });
  const { data: s } = await db.from("wa_rastreio_saidas").select("id,entregador,pedido_id,encerrada_em,saiu_em").eq("token_hash", await hash(token)).maybeSingle();
  if (!s) return json(404, { situacao: "invalido" });
  const { data: ped } = await db.from("wa_pedidos").select("fase,entregue_em").eq("id", s.pedido_id).maybeSingle();
  if (ped?.fase === "entregue") return json(200, { situacao: "entregue" });
  const rota = await rotaDe(s.entregador), eu = rota.find((r) => r.id === s.id);
  if (!eu) return json(200, { situacao: "encerrada" });
  const [{ data: v }, { data: pos }] = await Promise.all([db.from("vendedores").select("nome").eq("user_id", s.entregador).maybeSingle(), db.from("wa_rastreio_posicoes").select("lat,lon,precisao,em").eq("entregador", s.entregador).maybeSingle()]);
  const idade = pos ? Date.now() - Date.parse(pos.em) : Infinity;
  // O cliente recebe só isto: nada sobre as outras entregas além de quantas vêm antes.
  return json(200, { situacao: "rota", entregador: primeiroNome(v?.nome), antes: rota.filter((r) => r.ordem < eu.ordem).length, saiu_em: s.saiu_em,
    posicao: idade <= VELHA_MS ? { lat: pos!.lat, lon: pos!.lon, precisao: pos!.precisao, segundos: Math.max(0, Math.round(idade / 1000)) } : null });
}

// ---------- 3) entregador ----------
async function avisar(saidaId: number, pedidoId: number, nome: string, comMapa: boolean): Promise<string> {
  const { data: ped } = await db.from("wa_pedidos").select("telefone,conversa_id").eq("id", pedidoId).maybeSingle();
  const { data: conv } = ped ? await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)").eq("id", ped.conversa_id).maybeSingle() : { data: null };
  const tel = (conv as any)?.wa_contatos?.telefone ?? ped?.telefone;
  if (!conv || !tel) return "sem_conversa";
  if (!(await rastreiaCliente(db, tel))) return "fora_do_rastreio";
  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return "janela_24h";
  if (!WA_TOKEN) return "sem_token";
  const texto = (comMapa ? await textoRastreio(db, "rastreio_saiu") : TEXTO_SAIU_SEM_MAPA).replaceAll("{entregador}", nome).slice(0, 1000);
  let corpo: Record<string, unknown> = { type: "text", text: { body: texto } };
  if (comMapa) {
    const token = aleatorio(24);
    await db.from("wa_rastreio_saidas").update({ token_hash: await hash(token) }).eq("id", saidaId);
    const url = MAPA + (Deno.env.get("WA_SIMULAR") === "1" ? "?ambiente=teste" : "") + "#" + token; // depois do "#" o link não vai para servidor nem estatística
    corpo = { type: "interactive", interactive: { type: "cta_url", body: { text: texto }, footer: { text: "O mapa funciona só até a entrega." }, action: { name: "cta_url", parameters: { display_text: "Acompanhar entrega", url } } } };
  }
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, { method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to: para(tel), ...corpo }), signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("rastreio: aviso", r.status, JSON.stringify(j).slice(0, 300)); await db.from("wa_rastreio_saidas").update({ token_hash: null }).eq("id", saidaId); return `meta_${r.status}`; }
    await db.from("wa_mensagens").insert({ conversa_id: conv.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: texto + (comMapa ? "\n\n▫ Botão: Acompanhar entrega" : ""), status_envio: "sent" });
    await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conv.id);
    return "enviado";
  } catch (e) { console.error("rastreio: aviso", String(e)); await db.from("wa_rastreio_saidas").update({ token_hash: null }).eq("id", saidaId); return "sem_resposta"; }
}
async function logado(req: Request, c: any): Promise<Response> {
  const { data: u } = await db.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer /i, ""));
  if (!u?.user) return json(401, { error: "login_necessario" });
  const eu = u.user.id;
  const { data: v } = await db.from("vendedores").select("nome,gestor,entregador,bloqueado,ativo").eq("user_id", eu).maybeSingle();
  if (!v || v.bloqueado || v.ativo === false || !(v.gestor === true || v.entregador === true)) return json(403, { error: "sem_permissao" });

  if (c.acao === "configurar") {
    if (c.concordo !== true) return json(400, { error: "aceite" });
    const chave = aleatorio(18), agora = new Date().toISOString(); // configurar de novo troca a chave: o celular antigo para de valer
    const { error } = await db.from("wa_rastreio_aparelhos").upsert({ entregador: eu, chave_hash: await hash(chave), aceite_em: agora, criado_em: agora, visto_em: null });
    if (error) { console.error("rastreio: configurar", error.message); return json(500, { error: "falha" }); }
    return json(200, { ok: true, chave });
  }
  const { data: ap } = await db.from("wa_rastreio_aparelhos").select("aceite_em,visto_em").eq("entregador", eu).maybeSingle();
  const sinal = ap?.visto_em ? Date.now() - Date.parse(ap.visto_em) : null, comSinal = sinal != null && sinal <= SINAL_MS;
  if (c.acao === "situacao") {
    const [m, rota] = await Promise.all([modoRastreio(db), rotaDe(eu)]);
    return json(200, { modo: m.modo, configurado: !!ap, sinal_segundos: sinal == null ? null : Math.round(sinal / 1000), com_sinal: comSinal, rota: rota.map((r) => ({ t: r.pedido_id ? "p" : "a", id: r.pedido_id ?? r.entrega_id, ordem: r.ordem, nome: r.nome, bairro: r.bairro, mapa: r.avisado, aviso: r.aviso })) });
  }
  if (c.acao === "encerrar") {
    await db.from("wa_rastreio_saidas").update({ encerrada_em: new Date().toISOString() }).eq("entregador", eu).is("encerrada_em", null);
    await db.from("wa_rastreio_posicoes").delete().eq("entregador", eu);
    return json(200, { ok: true });
  }
  if (c.acao === "sair") {
    const itens = (Array.isArray(c.itens) ? c.itens : []).map((i: any) => ({ t: String(i?.t), id: Number(i?.id) })).filter((i: any) => (i.t === "p" || i.t === "a") && Number.isInteger(i.id) && i.id > 0).slice(0, 30);
    if (!itens.length) return json(400, { error: "escolha_as_entregas" });
    if ((await modoRastreio(db)).modo === "desligado") return json(409, { error: "desligado" });
    if (!comSinal && c.sem_mapa !== true) return json(409, { error: "sem_sinal" }); // não manda ao cliente um mapa vazio
    const aberta = await rotaDe(eu);
    // Encerra sobras de rotas passadas (concluídas ou vencidas) para liberar o índice, sem tocar na rota atual.
    const { data: sobras } = await db.from("wa_rastreio_saidas").select("id").eq("entregador", eu).is("encerrada_em", null);
    const vivos = new Set(aberta.map((r) => r.id)), mortos = (sobras ?? []).map((x: any) => x.id).filter((x: number) => !vivos.has(x));
    if (mortos.length) await db.from("wa_rastreio_saidas").update({ encerrada_em: new Date().toISOString() }).in("id", mortos);
    let ordem = Math.max(0, ...aberta.map((r) => r.ordem));
    const res: any[] = [], nome = primeiroNome(v.nome);
    for (const i of itens) {
      const { data: ok } = i.t === "p" ? await db.from("wa_pedidos").select("id").eq("id", i.id).eq("entrega", true).eq("status", "enviado").eq("fase", "faturado").maybeSingle()
        : await db.from("wa_entregas").select("id").eq("id", i.id).is("fase", null).maybeSingle();
      if (!ok) { res.push({ ...i, aviso: "nao_disponivel" }); continue; }
      const { data: s, error } = await db.from("wa_rastreio_saidas").insert({ entregador: eu, [i.t === "p" ? "pedido_id" : "entrega_id"]: i.id, ordem: ordem + 1 }).select("id").single();
      if (error || !s) { res.push({ ...i, aviso: "ja_em_rota" }); continue; } // já saiu com alguém
      ordem++;
      const aviso = i.t === "p" ? await avisar(s.id, i.id, nome, comSinal) : "automatiza";
      await db.from("wa_rastreio_saidas").update({ aviso }).eq("id", s.id);
      res.push({ ...i, aviso });
    }
    return json(200, { ok: true, itens: res, avisados: res.filter((r) => r.aviso === "enviado").length, com_mapa: comSinal });
  }
  return json(400, { error: "acao_invalida" });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    const q = Object.fromEntries(new URL(req.url).searchParams), bruto = req.method === "POST" ? (await req.text()).slice(0, 20_000) : "";
    let c: any = {};
    if (bruto.trim().startsWith("{")) { try { c = JSON.parse(bruto); } catch { return json(400, { error: "json" }); } } else if (bruto) c = Object.fromEntries(new URLSearchParams(bruto));
    if (typeof c.acao === "string") return await logado(req, c);
    if (typeof c.token === "string") return await mapa(c.token);
    // Versões antigas do Traccar mandam JSON no formato { device_id, location: { coords, timestamp } }.
    const l = c.location && typeof c.location === "object" ? c.location : null;
    const p = { ...q, ...c, ...(l ? { lat: l.coords?.latitude, lon: l.coords?.longitude, accuracy: l.coords?.accuracy, timestamp: l.timestamp } : {}), id: q.id ?? c.id ?? c.device_id ?? q.deviceid ?? c.deviceid };
    if (p.id) return await aparelho(p);
    return json(400, { error: "pedido_invalido" });
  } catch (e) { console.error("rastreio", String(e)); return json(500, { error: "falha" }); }
});
