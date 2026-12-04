// Ações do atendente sobre as conversas do WhatsApp. Só vendedores logados no Supabase podem chamar.
// Segredo: WA_TOKEN (token permanente da Meta).
// Corpo: { conversa_id, acao: "assumir" | "assumir_robo" | "devolver" | "finalizar" }  ou  { conversa_id, texto } (envia; exige ser o atendente)
import { createClient } from "npm:@supabase/supabase-js@2";

const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://drogariafarmanutri.github.io").split(",").map((s) => s.trim());
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Brasil: o WhatsApp entrega o número do cliente sem o 9º dígito (55 + DDD + 8 dígitos), mas a Meta
// só aceita enviar para o formato com 9 (55 + DDD + 9 + 8 dígitos). Celulares começam com 6 a 9.
function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  };
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json(401, { error: "login_necessario" });

  const { conversa_id, texto, acao, produto_id } = await req.json().catch(() => ({}));
  if (!conversa_id) return json(400, { error: "dados_invalidos" });

  const { data: conv } = await db.from("wa_conversas").select("numero_id, status, vendedor_id, ultima_msg_cliente_em, wa_contatos(telefone)").eq("id", conversa_id).single();
  const telefone = (conv as any)?.wa_contatos?.telefone;
  if (!conv || !telefone) return json(404, { error: "conversa_nao_encontrada" });
  const eu = u.user.id;

  if (acao) {
    const agora = new Date().toISOString();
    let upd: Record<string, unknown> | null = null;
    // O filtro por status evita que dois atendentes assumam a mesma conversa ao mesmo tempo.
    if (acao === "assumir") upd = { status: "atendendo", vendedor_id: eu, ultima_msg_em: agora };
    else if (acao === "assumir_robo") upd = { status: "atendendo", vendedor_id: eu, setor: "televendas", etapa: "encaminhada", ultima_msg_em: agora };
    else if (acao === "devolver") upd = { status: "fila", vendedor_id: null, ultima_msg_em: agora };
    else if (acao === "finalizar") upd = { status: "fechada" };
    else return json(400, { error: "acao_invalida" });
    const q = db.from("wa_conversas").update(upd).eq("id", conversa_id);
    const { data: linhas } = await (acao === "assumir" ? q.eq("status", "fila") : acao === "assumir_robo" ? q.eq("status", "bot") : q.eq("vendedor_id", eu).eq("status", "atendendo")).select("id");
    if (!linhas?.length) return json(409, { error: acao === "assumir" ? "ja_assumida" : acao === "assumir_robo" ? "nao_esta_com_robo" : "nao_e_sua" });
    return json(200, { ok: true });
  }

  if (typeof texto !== "string" || !texto.trim()) return json(400, { error: "dados_invalidos" });
  if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
  // Fora das 24 h da última mensagem do cliente a Meta só aceita modelos aprovados, não texto livre.
  const ult = conv.ultima_msg_cliente_em ? new Date(conv.ultima_msg_cliente_em).getTime() : 0;
  if (Date.now() - ult > 24 * 3600 * 1000) return json(409, { error: "janela_24h_encerrada" });

  // Com produto_id vai a foto do produto (bucket público wa-produtos) e o texto vira a legenda.
  let foto: { id: number; hash: string } | null = null;
  if (produto_id != null) {
    const { data: f } = await db.from("wa_produto_fotos").select("product_id,hash").eq("product_id", Number(produto_id)).maybeSingle();
    if (!f) return json(409, { error: "sem_foto" });
    foto = { id: f.product_id, hash: f.hash };
  }
  const corpoMeta = foto
    ? { type: "image", image: { link: `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/wa-produtos/${foto.id}.jpg?v=${foto.hash.slice(0, 8)}`, caption: texto.slice(0, 1000) } }
    : { type: "text", text: { body: texto } };
  const r = await fetch(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${WA_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), ...corpoMeta }),
    signal: AbortSignal.timeout(20000),
  });
  const resp = await r.json().catch(() => ({}));
  if (!r.ok) return json(502, { error: "meta_recusou", detalhe: resp?.error?.message });

  await db.from("wa_mensagens").insert({
    conversa_id, wa_id: resp?.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", tipo: foto ? "image" : "text", texto, status_envio: "sent",
    ...(foto ? { midia_path: `produto/${foto.id}.jpg`, midia_mime: "image/jpeg" } : {}),
  });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversa_id);
  return json(200, { ok: true });
});
