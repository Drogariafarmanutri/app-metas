// Página de atendimento do cliente (site da Farmanutri). Não tem login: quem prova quem é o cliente é o link secreto que ele
// recebeu no próprio WhatsApp (vale 20 h). Corpo: { token, acao, ... }
//   entrar (abriu a página) · ler (sinal + novidades) · enviar { texto, uid } · opcao { id, titulo, lista, uid } (botão/lista) ·
//   foto { mime, base64, uid } · sair (fechou ou escondeu a página) · voltar (prefere o WhatsApp)
// O que o cliente escreve aqui é entregue ao wa-webhook no mesmo formato da Meta (assinado), então segue o fluxo de sempre.
import "../_shared/simulacao.ts";
import { configPagina, hash, ligadaNo, PREFIXO, telefoneDoNumero, topicoDe } from "../_shared/pagina.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BASE = Deno.env.get("SUPABASE_URL")!;
const db = createClient(BASE, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? "";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (status: number, o: unknown) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const POR_MINUTO = 20, FOTO_MAX = 5 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

async function entregar(numeroId: string, tel: string, nome: string | null, msg: Record<string, unknown>): Promise<boolean> {
  const corpo = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "PAGINA", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp", metadata: { phone_number_id: numeroId }, contacts: nome ? [{ profile: { name: nome }, wa_id: tel }] : [],
    messages: [{ from: tel, timestamp: String(Date.now() / 1000), ...msg }] } }] }] });
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corpo))), (b) => b.toString(16).padStart(2, "0")).join("");
  const r = await fetch(`${BASE}/functions/v1/wa-webhook`, { method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": "sha256=" + mac }, body: corpo });
  return r.ok;
}
const publica = (balde: string, p: string) => `${BASE}/storage/v1/object/public/${balde}/${p}`;
async function linkDaMidia(p: string): Promise<string | null> {
  if (p.startsWith("produto/")) return publica("wa-produtos", p.slice(8));
  if (p.startsWith("atalho/")) return publica("wa-atalhos", p.slice(7));
  if (p.startsWith("anexo/")) return publica("wa-anexos", p.slice(6));
  const { data } = await db.storage.from("wa-midia").createSignedUrl(p, 3600);
  return data?.signedUrl ?? null;
}
const opcoesDe = (corpo: any): { id: string; titulo: string; descricao?: string | null }[] => {
  const i = corpo?.interactive;
  if (i?.type === "button") return (i.action?.buttons ?? []).map((b: any) => ({ id: b.reply?.id, titulo: b.reply?.title }));
  if (i?.type === "list") return (i.action?.sections ?? []).flatMap((s: any) => s.rows ?? []).map((r: any) => ({ id: r.id, titulo: r.title, descricao: r.description ?? null }));
  return [];
};

async function mensagens(s: any) {
  const { data } = await db.from("wa_mensagens").select("id,direcao,origem,tipo,texto,wa_id,criado_em,midia_path,midia_mime").eq("conversa_id", s.conversa_id).neq("tipo", "nota")
    .gt("criado_em", s.desde).order("criado_em", { ascending: false }).limit(100);
  const linhas = (data ?? []).reverse();
  const ids = linhas.filter((m: any) => m.direcao === "saida" && m.wa_id?.startsWith(PREFIXO)).map((m: any) => m.wa_id.slice(PREFIXO.length));
  const envios = new Map<string, any>();
  if (ids.length) {
    const { data: e } = await db.from("wa_pagina_envios").select("id,corpo,lida_em").in("id", ids);
    for (const x of e ?? []) envios.set(x.id, x);
  }
  const novas = [...envios.values()].filter((e) => !e.lida_em).map((e) => e.id);
  if (novas.length) {
    await db.from("wa_pagina_envios").update({ lida_em: new Date().toISOString() }).in("id", novas).is("lida_em", null);
    await db.from("wa_mensagens").update({ status_envio: "read" }).in("wa_id", novas.map((i) => PREFIXO + i));
  }
  return await Promise.all(linhas.map(async (m: any) => {
    const de = m.direcao === "entrada" ? "cliente" : m.origem === "vendedor" ? "atendente" : "robo";
    const c = m.direcao === "saida" ? envios.get(String(m.wa_id ?? "").slice(PREFIXO.length))?.corpo : null;
    const base: any = { id: m.id, uid: m.direcao === "entrada" && m.wa_id?.startsWith(PREFIXO + "in.") ? m.wa_id.slice(PREFIXO.length + 3) : null, de, em: m.criado_em };
    if (c) return { ...base,
      texto: c.text?.body ?? c.image?.caption ?? c.video?.caption ?? c.interactive?.body?.text ?? "",
      imagem: c.image?.link ?? c.interactive?.header?.image?.link ?? null, figurinha: c.sticker?.link ?? null, video: c.video?.link ?? null,
      opcoes: opcoesDe(c), lista: c.interactive?.type === "list" ? c.interactive.action?.button ?? "Ver opções" : null };
    // Saiu pelo WhatsApp (ou o cliente escreveu lá): aparece também aqui, sem os botões.
    const img = m.midia_path && String(m.midia_mime ?? "").startsWith("image/") ? await linkDaMidia(m.midia_path) : null;
    return { ...base, texto: String(m.texto ?? "").split("\n\n▫ ")[0] || (img ? "" : m.tipo === "audio" ? "🎤 Áudio (ouça no WhatsApp)" : m.texto ? "" : "Mensagem enviada no WhatsApp"), imagem: img, opcoes: [], lista: null };
  }));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json(405, { erro: "use_post" });
  let b: any; try { b = JSON.parse(await req.text()); } catch { return json(400, { erro: "dados_invalidos" }); }
  const token = String(b?.token ?? ""), acao = String(b?.acao ?? "");
  if (!/^[\w-]{20,64}$/.test(token)) return json(200, { estado: "expirado" });
  const { data: s } = await db.from("wa_pagina_sessoes").select("*, wa_conversas(status,canal,vendedor_id,wa_contatos(nome,telefone))").eq("token_hash", await hash(token)).maybeSingle();
  if (!s || Date.parse(s.expira_em) < Date.now()) return json(200, { estado: "expirado" });
  const conv = s.wa_conversas as any, contato = conv?.wa_contatos, tel = String(contato?.telefone ?? ""), agora = new Date().toISOString();
  const whatsapp = telefoneDoNumero(s.numero_id);
  const canal = async (c: string) => { if (conv?.canal !== c) await db.from("wa_conversas").update({ canal: c }).eq("id", s.conversa_id); };
  const mudar = (x: Record<string, unknown>) => db.from("wa_pagina_sessoes").update(x).eq("id", s.id);

  if (acao === "sair" || acao === "voltar") {
    await mudar({ visto_em: null, ...(acao === "voltar" ? { no_whatsapp: true, voltou_em: agora } : {}) });
    await canal("whatsapp");
    return json(200, { estado: "whatsapp", whatsapp });
  }
  if (!ligadaNo(await configPagina(), s.numero_id)) {
    if (s.visto_em) await mudar({ visto_em: null });
    await canal("whatsapp");
    return json(200, { estado: "desligado", whatsapp });
  }
  if (acao === "ler" && s.no_whatsapp) return json(200, { estado: "whatsapp", whatsapp });
  const aberta = conv?.status !== "fechada";

  if (acao === "enviar" || acao === "opcao" || acao === "foto") {
    if (!aberta) return json(409, { erro: "encerrada", estado: "encerrado", whatsapp });
    if (!/^[0-9a-f-]{36}$/i.test(String(b.uid ?? ""))) return json(400, { erro: "dados_invalidos" });
    const { count } = await db.from("wa_mensagens").select("id", { count: "exact", head: true }).eq("conversa_id", s.conversa_id).eq("direcao", "entrada").gt("criado_em", new Date(Date.now() - 60_000).toISOString());
    if ((count ?? 0) >= POR_MINUTO) return json(429, { erro: "muitas_mensagens" });
    const id = `${PREFIXO}in.${b.uid}`;
    let msg: Record<string, unknown>;
    if (acao === "enviar") {
      const texto = String(b.texto ?? "").trim().slice(0, 1500);
      if (!texto) return json(400, { erro: "dados_invalidos" });
      msg = { id, type: "text", text: { body: texto } };
    } else if (acao === "opcao") {
      // O código da opção pode levar preço: só vale se veio numa mensagem desta mesma conversa.
      const { data: envs } = await db.from("wa_pagina_envios").select("corpo").eq("conversa_id", s.conversa_id).order("criado_em", { ascending: false }).limit(100);
      const o = (envs ?? []).flatMap((e: any) => opcoesDe(e.corpo).map((x) => ({ ...x, lista: e.corpo.interactive?.type === "list" }))).find((x) => x.id === String(b.id ?? ""));
      if (!o) return json(400, { erro: "opcao_invalida" });
      msg = { id, type: "interactive", interactive: o.lista ? { type: "list_reply", list_reply: { id: o.id, title: o.titulo } } : { type: "button_reply", button_reply: { id: o.id, title: o.titulo } } };
    } else {
      const mime = String(b.mime ?? "");
      if (!EXT[mime]) return json(400, { erro: "formato_invalido" });
      let bytes: Uint8Array; try { bytes = Uint8Array.from(atob(String(b.base64 ?? "")), (c) => c.charCodeAt(0)); } catch { return json(400, { erro: "formato_invalido" }); }
      if (!bytes.length || bytes.length > FOTO_MAX) return json(400, { erro: "foto_grande" });
      const caminho = `${tel}/pagina_${b.uid}.${EXT[mime]}`;
      const { error } = await db.storage.from("wa-midia").upload(caminho, bytes, { contentType: mime, upsert: true });
      if (error) { console.error("pagina: foto", error.message); return json(500, { erro: "falha" }); }
      msg = { id, type: "image", image: { id: "pagina", mime_type: mime, pagina_path: caminho } };
    }
    await mudar({ visto_em: agora, no_whatsapp: false, aberta_em: s.aberta_em ?? agora, primeira_msg_em: s.primeira_msg_em ?? agora });
    if (!(await entregar(s.numero_id, tel, contato?.nome ?? null, msg))) return json(502, { erro: "falha" });
    await canal("pagina");
  } else if (acao === "entrar" || acao === "ler") {
    if (aberta) { await mudar({ visto_em: agora, no_whatsapp: false, aberta_em: s.aberta_em ?? agora }); await canal("pagina"); }
    else if (s.visto_em) { await mudar({ visto_em: null }); await canal("whatsapp"); }
  } else return json(400, { erro: "acao_invalida" });

  let atendente: string | null = null;
  if (conv?.status === "atendendo" && conv.vendedor_id) {
    const { data: v } = await db.from("vendedores").select("nome").eq("user_id", conv.vendedor_id).maybeSingle();
    const n = String(v?.nome ?? "").trim().split(/\s+/)[0]; atendente = n ? n[0].toUpperCase() + n.slice(1).toLowerCase() : null;
  }
  return json(200, { estado: aberta ? "aberto" : "encerrado", whatsapp, nome: String(contato?.nome ?? "").trim().split(/\s+/)[0] || null, atendente, topico: topicoDe(s.token_hash), mensagens: await mensagens(s) });
});
