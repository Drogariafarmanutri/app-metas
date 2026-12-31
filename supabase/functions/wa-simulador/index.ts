// Simulador de cliente WhatsApp: SÓ funciona no projeto de TESTES (segredo WA_SIMULAR=1). Na produção responde 404.
// Faz de conta que um cliente escreveu: monta o mesmo aviso que a Meta mandaria e entrega ao wa-webhook (assinado),
// e devolve a conversa (com botões/listas decodificados) para a tela /atendimento/simulador/.
import { createClient } from "npm:@supabase/supabase-js@2";
import { codificar, decodificar, SIMULAR } from "../_shared/simulacao.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? "";
const NUMERO_SIMULADO = "SIMULADOR";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function assinar(corpo: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corpo)));
  return "sha256=" + Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function entregarAoBot(tel: string, nome: string, msg: Record<string, unknown>) {
  const corpo = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "SIM", changes: [{ field: "messages", value: {
      messaging_product: "whatsapp", metadata: { display_phone_number: "550000000000", phone_number_id: NUMERO_SIMULADO },
      contacts: [{ profile: { name: nome }, wa_id: tel }],
      messages: [{ from: tel, id: "wamid.CLI" + crypto.randomUUID().replace(/-/g, ""), timestamp: String(Math.floor(Date.now() / 1000)), ...msg }],
    } }] }],
  });
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/wa-webhook`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": await assinar(corpo) }, body: corpo,
  });
  return r.status;
}

function interativoDe(waId: string | null): unknown {
  if (!waId?.startsWith("wamid.SIM")) return null;
  const corpo = decodificar(waId.slice(waId.indexOf(".", 9) + 1));
  const i = corpo?.interactive;
  if (corpo?.type === "image") return { imagem: true };
  if (corpo?.type === "sticker") return { figurinha: corpo.sticker?.link ?? null };
  if (!i) return null;
  if (i.type === "button") return { botoes: (i.action?.buttons ?? []).map((b: any) => ({ id: b.reply.id, title: b.reply.title })) };
  if (i.type === "list") return { botao: i.action?.button, linhas: (i.action?.sections ?? []).flatMap((s: any) => s.rows ?? []).map((r: any) => ({ id: r.id, title: r.title, description: r.description ?? null })) };
  if (i.type === "flow") return { formulario: true };
  if (i.type === "cta_url") return { link: { titulo: i.action?.parameters?.display_text, url: i.action?.parameters?.url } };
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (!SIMULAR) return new Response("not found", { status: 404 });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json({ erro: "json inválido" }, 400); }

  const tel = String(b.telefone ?? "").replace(/\D/g, "");
  if (!/^\d{10,15}$/.test(tel)) return json({ erro: "telefone inválido" }, 400);
  const nome = String(b.nome ?? "Cliente Teste").slice(0, 60);

  if (b.acao === "texto") {
    const texto = String(b.texto ?? "").slice(0, 1000);
    if (!texto) return json({ erro: "texto vazio" }, 400);
    return json({ ok: true, webhook: await entregarAoBot(tel, nome, { type: "text", text: { body: texto } }) });
  }
  if (b.acao === "opcao") { // clique em botão ou item de lista
    const msg = { type: "interactive", interactive: b.lista
      ? { type: "list_reply", list_reply: { id: String(b.id), title: String(b.titulo ?? "") } }
      : { type: "button_reply", button_reply: { id: String(b.id), title: String(b.titulo ?? "") } } };
    return json({ ok: true, webhook: await entregarAoBot(tel, nome, msg) });
  }
  if (b.acao === "imagem") { // cliente "manda uma foto" (ex.: receita) no simulador
    const mime = String(b.mime ?? "");
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) return json({ erro: "formato de imagem não aceito" }, 400);
    let bytes: Uint8Array;
    try {
      const bin = atob(String(b.base64 ?? ""));
      bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    } catch { return json({ erro: "imagem inválida" }, 400); }
    if (bytes.length < 1 || bytes.length > 8 * 1024 * 1024) return json({ erro: "imagem vazia ou grande demais (máx. 8 MB)" }, 400);
    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const caminho = `teste-simulador/${crypto.randomUUID()}.${ext}`;
    const { error: erroUpload } = await db.storage.from("wa-midia").upload(caminho, bytes, { contentType: mime, upsert: true });
    if (erroUpload) return json({ erro: "falha ao enviar a foto de teste" }, 500);
    const idFalso = `SIMFOTO.${codificar({ p: caminho, m: mime })}`;
    return json({ ok: true, webhook: await entregarAoBot(tel, nome, { type: "image", image: { id: idFalso, mime_type: mime } }) });
  }

  const { data: contato } = await db.from("wa_contatos").select("id").eq("telefone", tel).maybeSingle();
  if (b.acao === "recomecar") { // fecha a conversa para o próximo "oi" começar do zero
    if (contato) await db.from("wa_conversas").update({ status: "fechada" }).eq("contato_id", contato.id).neq("status", "fechada");
    return json({ ok: true });
  }
  if (b.acao === "ler") {
    if (!contato) return json({ mensagens: [], status: null });
    const { data: conv } = await db.from("wa_conversas").select("id,status,etapa").eq("contato_id", contato.id).order("criado_em", { ascending: false }).limit(1).maybeSingle();
    if (!conv) return json({ mensagens: [], status: null });
    const { data: msgs } = await db.from("wa_mensagens").select("id,direcao,origem,tipo,texto,wa_id,criado_em")
      .eq("conversa_id", conv.id).neq("tipo", "nota").gte("criado_em", String(b.depois || "1970-01-01T00:00:00Z")).order("criado_em").limit(100);
    return json({ status: conv.status, etapa: conv.etapa, mensagens: (msgs ?? []).map((m) => ({
      id: m.id, direcao: m.direcao, origem: m.origem, tipo: m.tipo, texto: m.texto, criado_em: m.criado_em, interativo: m.direcao === "saida" ? interativoDe(m.wa_id) : null })) });
  }
  return json({ erro: "ação desconhecida" }, 400);
});
