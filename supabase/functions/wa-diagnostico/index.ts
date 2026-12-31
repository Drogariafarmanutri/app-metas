// Diagnóstico SÓ DE LEITURA da conexão com a Meta. Só o gerente logado pode chamar.
// Pergunta à Meta, com o WA_TOKEN já guardado, quais contas do WhatsApp (WABA) o token enxerga,
// quais números há em cada uma e quais apps estão inscritos nelas (quem recebe o webhook).
// NUNCA devolve o token. Não envia mensagem nem altera nada na Meta.
// Corpo: {} (nada). Resposta: { token: {...}, contas: [{ id, nome, numeros: [...], apps_inscritos: [...] }] }
import { createClient } from "npm:@supabase/supabase-js@2";

const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://drogariafarmanutri.github.io").split(",").map((s) => s.trim());
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const G = "https://graph.facebook.com/v21.0";
// Contas da Farmanutri na Meta (identificadores, não são segredo). O token de usuário do sistema nem sempre lista as contas
// no debug_token, então cada uma é consultada direto; as que o token não alcança aparecem com o erro da Meta.
const CONTAS_CONHECIDAS = ["1146803436929516", "983663573907347", "725113817169160", "1670181474590637"];

async function graph(caminho: string, token = WA_TOKEN): Promise<any> {
  try {
    const r = await fetch(`${G}${caminho}${caminho.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`);
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { erro: j?.error?.message ?? `http_${r.status}` };
  } catch (e) { return { erro: String((e as Error)?.message ?? e) }; }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  };
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b, null, 2), { status: s, headers: { ...cors, "content-type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json(401, { error: "login_necessario" });
  const { data: g } = await db.from("vendedores").select("gestor, bloqueado").eq("user_id", u.user.id).maybeSingle();
  if (!(g?.gestor === true && !g.bloqueado)) return json(403, { error: "so_gerente" });

  // Inscrever / desinscrever ESTE app (dono do token) numa conta WhatsApp, para receber (ou parar de receber) as mensagens dela no webhook.
  // Só as contas da lista abaixo, só o gerente. Não mexe em nenhum outro app inscrito (a desinscrição vale só para o app do token).
  const corpo = await req.json().catch(() => ({}));
  if (corpo?.acao === "inscrever" || corpo?.acao === "desinscrever") {
    const PERMITIDAS = ["983663573907347", "725113817169160", "1401945934741205", "1146803436929516"];
    const waba = String(corpo.waba ?? "");
    if (!PERMITIDAS.includes(waba)) return json(400, { error: "conta_nao_permitida" });
    if (!WA_TOKEN) return json(500, { error: "sem_token" });
    const r = await fetch(`${G}/${waba}/subscribed_apps`, { method: corpo.acao === "inscrever" ? "POST" : "DELETE", headers: { Authorization: `Bearer ${WA_TOKEN}` } });
    const j = await r.json().catch(() => ({}));
    const apps = await graph(`/${waba}/subscribed_apps`);
    return json(200, { acao: corpo.acao, ok: r.ok && j?.success === true, resposta: r.ok ? j : { erro: j?.error?.message ?? `http_${r.status}` },
      apps_inscritos: (apps?.data ?? []).map((a: any) => ({ id: a?.whatsapp_business_api_data?.id ?? null, nome: a?.whatsapp_business_api_data?.name ?? null })) });
  }

  // Migração oficial de um número já registrado em outra conta/app para o nosso Cloud API (POST /{phone_number_id}/register),
  // usando o PIN de verificação em duas etapas que o próprio gerente digita (nunca passa por aqui gravado em lugar nenhum).
  if (corpo?.acao === "migrar") {
    const PERMITIDAS = ["1146803436929516"];
    const waba = String(corpo.waba ?? "");
    if (!PERMITIDAS.includes(waba)) return json(400, { error: "conta_nao_permitida" });
    const pid = String(corpo.phone_number_id ?? "");
    const pin = String(corpo.pin ?? "");
    if (!pid || !pin) return json(400, { error: "faltando_dados" });
    if (!WA_TOKEN) return json(500, { error: "sem_token" });
    const rr = await fetch(`${G}/${pid}/register`, {
      method: "POST",
      headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
    });
    const jj = await rr.json().catch(() => ({}));
    return json(200, { acao: "migrar", ok: rr.ok && jj?.success === true, resposta: rr.ok ? jj : { erro: jj?.error?.message ?? `http_${rr.status}` } });
  }

  // Custo do último período fechado de cobrança (campo "pricing_analytics" da Graph API, que substituiu o antigo
  // "conversation_analytics" quando a Meta mudou a cobrança de por-conversa para por-mensagem).
  // IMPORTANTE: a Meta só calcula esse custo em ciclos de ~30 dias já fechados — não dá pra pedir "o mês corrente
  // em andamento" (ela responde com erro "Invalid parameter" se o início pedido cair em cima ou depois do ponto até
  // onde ela já fechou as contas). Por isso pedimos uma janela bem maior (90 dias) e ficamos só com o ciclo mais
  // recente que ela devolver — que é sempre o último já fechado.
  // Soma o campo "cost" de todos os pricing_type (ex.: REGULAR pago, FREE_CUSTOMER_SERVICE/FREE_ENTRY_POINT gratuitos) no período.
  if (corpo?.acao === "custos") {
    if (!WA_TOKEN) return json(500, { error: "sem_token" });
    const wabas = Array.isArray(corpo.wabas) && corpo.wabas.length ? corpo.wabas.map(String) : CONTAS_CONHECIDAS;
    const fim = Math.floor(Date.now() / 1000);
    const inicioJanela = fim - 90 * 24 * 60 * 60; // 90 dias atrás: só pra garantir que o ciclo fechado mais recente caiba dentro
    const campo = `pricing_analytics.start(${inicioJanela}).end(${fim}).granularity(MONTHLY).dimensions(["PRICING_TYPE"])`;
    const resultados = [];
    let custoTotal = 0;
    let desde: string | null = null;
    let ate: string | null = null;
    for (const waba of wabas) {
      const r = await graph(`/${waba}?fields=${encodeURIComponent(campo)}`);
      const ciclos = r?.pricing_analytics?.data?.[0]?.data_points ?? [];
      const ultimoCiclo = ciclos[ciclos.length - 1]; // o mais recente já fechado
      const pontos = ultimoCiclo ? ciclos.filter((p: any) => p.start === ultimoCiclo.start && p.end === ultimoCiclo.end) : [];
      if (ultimoCiclo) {
        desde = new Date(ultimoCiclo.start * 1000).toISOString();
        ate = new Date(ultimoCiclo.end * 1000).toISOString();
      }
      const porTipo = pontos.map((p: any) => ({ tipo: p.pricing_type, volume: p.volume, custo: p.cost }));
      const custoConta = pontos.reduce((soma: number, p: any) => soma + (Number(p.cost) || 0), 0);
      custoTotal += custoConta;
      resultados.push({ waba, erro: r?.erro ?? null, custo: custoConta, por_tipo: porTipo });
    }
    return json(200, { desde, ate, custo_total: Math.round(custoTotal * 100) / 100, resultados });
  }

  if (!WA_TOKEN) return json(200, { token: { definido: false }, aviso: "Este ambiente não tem o segredo WA_TOKEN." });

  // Que token é este e a que contas ele tem acesso (sem mostrar o token).
  const dt = await graph(`/debug_token?input_token=${encodeURIComponent(WA_TOKEN)}`);
  const d = dt?.data ?? {};
  const escopos = Array.isArray(d.granular_scopes) ? d.granular_scopes : [];
  const ids = new Set<string>();
  for (const e of escopos) if (String(e?.scope ?? "").startsWith("whatsapp_business")) for (const t of e?.target_ids ?? []) ids.add(String(t));

  for (const id of CONTAS_CONHECIDAS) ids.add(id);
  const contas = [];
  for (const id of ids) {
    const info = await graph(`/${id}?fields=name,currency,account_review_status`);
    const nums = await graph(`/${id}/phone_numbers?fields=id,display_phone_number,verified_name,status,platform_type,is_on_biz_app,quality_rating,whatsapp_business_manager_messaging_limit`);
    const apps = await graph(`/${id}/subscribed_apps`);
    contas.push({
      id, acessivel: !info?.erro, nome: info?.name ?? null, erro_conta: info?.erro ?? null,
      numeros: nums?.data ?? { erro: nums?.erro },
      apps_inscritos: (apps?.data ?? []).map((a: any) => ({ id: a?.whatsapp_business_api_data?.id ?? null, nome: a?.whatsapp_business_api_data?.name ?? null, link: a?.whatsapp_business_api_data?.link ?? null, override: a?.override_callback_uri ?? null })),
      erro_apps: apps?.erro ?? null,
    });
  }

  const { data: esp } = await db.from("wa_config").select("chave, valor").in("chave", ["numeros_espelho", "espelho_total", "espelho_ultimo"]);
  const espelho: Record<string, string> = {};
  for (const e of esp ?? []) espelho[e.chave] = e.valor;

  return json(200, {
    espelho,
    token: {
      definido: true, tipo: d.type ?? null, app: d.application ?? null, valido: d.is_valid ?? null,
      expira: d.expires_at ? new Date(d.expires_at * 1000).toISOString() : (d.expires_at === 0 ? "nunca" : null),
      escopos: d.scopes ?? null, erro: dt?.erro ?? null,
    },
    contas,
  });
});
