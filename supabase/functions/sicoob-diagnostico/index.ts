// Diagnóstico SÓ DE LEITURA da conexão com a API Pix do Sicoob. Só o gerente logado pode chamar.
// Confere (1) se os segredos existem, (2) se este ambiente consegue usar o certificado do cliente (mTLS)
// e (3) se o Sicoob entrega um token. NÃO cria cobrança, NÃO mexe em nada no Sicoob.
// NUNCA devolve o token, o certificado, a chave nem o client id: só "tem/não tem", códigos e mensagens de erro.
// Segredos (todos cadastrados pelo dono no Supabase): SICOOB_CLIENT_ID, SICOOB_CERT_PEM, SICOOB_KEY_PEM,
// SICOOB_TOKEN_URL (endereço de autenticação) e SICOOB_SCOPE (opcional, padrão "cob.read").
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://drogariafarmanutri.github.io").split(",").map((s) => s.trim());
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const segredo = (n: string) => (Deno.env.get(n) ?? "").trim();
const curto = (s: unknown) => String(s ?? "").slice(0, 300);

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

  const clientId = segredo("SICOOB_CLIENT_ID"), cert = segredo("SICOOB_CERT_PEM"), key = segredo("SICOOB_KEY_PEM");
  const tokenUrl = segredo("SICOOB_TOKEN_URL"), scope = segredo("SICOOB_SCOPE") || "cob.read";
  const r: Record<string, unknown> = {
    segredos: {
      SICOOB_CLIENT_ID: !!clientId,
      SICOOB_CERT_PEM: cert.includes("BEGIN CERTIFICATE"),
      SICOOB_KEY_PEM: /BEGIN (RSA |EC )?PRIVATE KEY/.test(key),
      SICOOB_TOKEN_URL: tokenUrl ? new URL(tokenUrl).host : false, // só o domínio, para conferir se é sandbox ou produção
    },
  };
  const faltando = Object.entries(r.segredos as Record<string, unknown>).filter(([, v]) => !v).map(([k]) => k);
  if (faltando.length) return json(200, { ...r, resultado: "faltam_segredos", faltando });

  // 1) O ambiente deixa criar um cliente HTTPS com certificado próprio (mTLS)?
  // deno-lint-ignore no-explicit-any
  const D = Deno as any;
  r.mtls_suportado = typeof D.createHttpClient === "function";
  if (!r.mtls_suportado) return json(200, { ...r, resultado: "mtls_indisponivel", dica: "Este ambiente não aceita certificado de cliente em chamadas de saída. Plano B: serviço intermediário." });

  // 2) O Sicoob entrega um token?
  let client: unknown;
  try {
    client = D.createHttpClient({ cert, key });
  } catch (e) { return json(200, { ...r, resultado: "certificado_invalido", erro: curto((e as Error)?.message) }); }
  try {
    const resp = await fetch(tokenUrl, {
      method: "POST", client,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, scope }),
    } as RequestInit);
    const texto = await resp.text();
    let j: any = {}; try { j = JSON.parse(texto); } catch { /* resposta que não é JSON */ }
    r.http = resp.status;
    if (resp.ok && j?.access_token) {
      return json(200, { ...r, resultado: "ok", token_recebido: true, tipo: j.token_type ?? null, expira_em_s: j.expires_in ?? null, escopos: j.scope ?? null });
    }
    return json(200, { ...r, resultado: "sicoob_recusou", erro: curto(j?.error_description ?? j?.error ?? j?.message ?? texto) });
  } catch (e) {
    return json(200, { ...r, resultado: "falha_de_conexao", erro: curto((e as Error)?.message) });
  } finally {
    try { (client as { close?: () => void })?.close?.(); } catch { /* ignora */ }
  }
});
