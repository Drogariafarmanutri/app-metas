// Webhook do WhatsApp Cloud API (Meta). Recebe mensagens/status e grava no Supabase.
// Segredos: WA_VERIFY_TOKEN (você inventa, usa na tela da Meta), WA_APP_SECRET (chave secreta do app).
import { createClient } from "npm:@supabase/supabase-js@2";

const VERIFY_TOKEN = Deno.env.get("WA_VERIFY_TOKEN") ?? "";
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function assinaturaValida(corpo: string, cabecalho: string | null): Promise<boolean> {
  if (!APP_SECRET || !cabecalho?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corpo)));
  const esperado = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const recebido = cabecalho.slice(7);
  if (esperado.length !== recebido.length) return false;
  let diff = 0;
  for (let i = 0; i < esperado.length; i++) diff |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i);
  return diff === 0;
}

function textoDa(m: any): string | null {
  switch (m.type) {
    case "text": return m.text?.body ?? null;
    case "button": return m.button?.text ?? null;
    case "interactive": return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null;
    case "image": case "video": case "document": return m[m.type]?.caption ?? null;
    default: return null;
  }
}

async function guardarMensagem(numeroId: string, nome: string | null, m: any) {
  const telefone = String(m.from).replace(/\D/g, "");
  const { data: contato } = await db.from("wa_contatos")
    .upsert({ telefone, ...(nome ? { nome } : {}) }, { onConflict: "telefone" }).select("id").single();
  if (!contato) return;

  let { data: conversa } = await db.from("wa_conversas").select("id")
    .eq("contato_id", contato.id).eq("numero_id", numeroId).neq("status", "fechada").maybeSingle();
  if (!conversa) {
    ({ data: conversa } = await db.from("wa_conversas")
      .insert({ contato_id: contato.id, numero_id: numeroId }).select("id").single());
  }
  if (!conversa) return;

  const agora = new Date().toISOString();
  await db.from("wa_mensagens").upsert({
    conversa_id: conversa.id, wa_id: m.id, direcao: "entrada", origem: "cliente", tipo: m.type,
    texto: textoDa(m), midia_id: m[m.type]?.id ?? null,
    criado_em: new Date(Number(m.timestamp) * 1000).toISOString(),
  }, { onConflict: "wa_id", ignoreDuplicates: true });
  await db.from("wa_conversas").update({ ultima_msg_em: agora, ultima_msg_cliente_em: agora }).eq("id", conversa.id);
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // Verificação inicial feita pela Meta ao cadastrar o webhook.
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && VERIFY_TOKEN !== "" &&
      url.searchParams.get("hub.verify_token") === VERIFY_TOKEN;
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const corpo = await req.text();
  if (!(await assinaturaValida(corpo, req.headers.get("x-hub-signature-256")))) {
    return new Response("invalid signature", { status: 401 });
  }

  try {
    const payload = JSON.parse(corpo);
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const v = change.value ?? {};
        const numeroId = v.metadata?.phone_number_id as string | undefined;
        if (!numeroId) continue;
        const nomes = new Map<string, string>((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
        for (const m of v.messages ?? []) await guardarMensagem(numeroId, nomes.get(m.from) ?? null, m);
        for (const s of v.statuses ?? []) {
          await db.from("wa_mensagens").update({ status_envio: s.status }).eq("wa_id", s.id);
        }
      }
    }
  } catch (e) {
    console.error("wa-webhook erro", e);
  }
  return new Response("ok", { status: 200 }); // sempre 200, senão a Meta reenvia sem parar
});
