// Cliente da API Pix do Sicoob (cobrança imediata). Toda chamada usa o certificado do cliente (mTLS).
// Segredos (cadastrados pelo dono no Supabase): SICOOB_CLIENT_ID, SICOOB_CERT_PEM, SICOOB_KEY_PEM, SICOOB_TOKEN_URL, SICOOB_CHAVE_PIX.
// Opcionais, só para o botão nativo "Copy Pix code" (ver pixpedido.ts/enviarPixBotao): PIX_MERCHANT_NAME (nome do titular da chave)
// e SICOOB_CHAVE_PIX_TIPO (CPF, CNPJ, EMAIL, PHONE ou EVP, conforme o tipo da SICOOB_CHAVE_PIX). Sem os dois, o Pix continua
// sendo enviado do jeito de sempre (texto com "toque e segure" para copiar).
// NUNCA registra nem devolve token, certificado, chave ou client id.
import { lerCobranca, valorPix, type SituacaoCobranca } from "./pix.ts";

const API = (Deno.env.get("SICOOB_API_URL") || "https://api.sicoob.com.br/pix/api/v2").replace(/\/+$/, "");
const ESCOPOS = "cob.write cob.read pix.read";
const pem = (n: string) => (Deno.env.get(n) ?? "").replace(/\\n/g, "\n").trim();

export class ErroSicoob extends Error {
  codigo: string;
  detalhe: string;
  constructor(codigo: string, detalhe = "") { super(codigo); this.codigo = codigo; this.detalhe = detalhe; }
}

export const sicoobConfigurado = () =>
  !!(Deno.env.get("SICOOB_CLIENT_ID") && pem("SICOOB_CERT_PEM") && pem("SICOOB_KEY_PEM") && Deno.env.get("SICOOB_TOKEN_URL") && Deno.env.get("SICOOB_CHAVE_PIX"));

// deno-lint-ignore no-explicit-any
let cliente: any = null;
function clienteHttp() {
  // deno-lint-ignore no-explicit-any
  const D = Deno as any;
  if (typeof D.createHttpClient !== "function") throw new ErroSicoob("mtls_indisponivel");
  if (!cliente) cliente = D.createHttpClient({ cert: pem("SICOOB_CERT_PEM"), key: pem("SICOOB_KEY_PEM") });
  return cliente;
}

let tokenGuardado: { valor: string; vence: number } | null = null;
async function token(): Promise<string> {
  if (tokenGuardado && Date.now() < tokenGuardado.vence) return tokenGuardado.valor;
  const r = await fetch(Deno.env.get("SICOOB_TOKEN_URL")!, {
    method: "POST", client: clienteHttp(), signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: Deno.env.get("SICOOB_CLIENT_ID")!, scope: ESCOPOS }),
  } as RequestInit);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.access_token) throw new ErroSicoob("sicoob_token", String(j?.error_description ?? j?.error ?? r.status).slice(0, 200));
  tokenGuardado = { valor: j.access_token, vence: Date.now() + Math.max(30, (Number(j.expires_in) || 300) - 45) * 1000 };
  return tokenGuardado.valor;
}

// deno-lint-ignore no-explicit-any
async function chamar(metodo: string, caminho: string, corpo?: unknown): Promise<{ status: number; dados: any }> {
  const r = await fetch(`${API}${caminho}`, {
    method: metodo, client: clienteHttp(), signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json", client_id: Deno.env.get("SICOOB_CLIENT_ID")! },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  } as RequestInit);
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401) tokenGuardado = null; // token recusado: pega outro na próxima
  return { status: r.status, dados };
}
const motivo = (d: any) => String(d?.detail ?? d?.title ?? d?.message ?? d?.moreInformation ?? "").slice(0, 200);

/** Cria a cobrança imediata (PUT é idempotente pelo txid). Devolve o "copia e cola". */
export async function criarCobranca(p: { txid: string; valor: number; expiracaoSeg: number; descricao: string }): Promise<{ copiaCola: string }> {
  const { status, dados } = await chamar("PUT", `/cob/${p.txid}`, {
    calendario: { expiracao: p.expiracaoSeg },
    valor: { original: valorPix(p.valor) },
    chave: Deno.env.get("SICOOB_CHAVE_PIX"),
    solicitacaoPagador: p.descricao.slice(0, 140),
  });
  const cc = dados?.pixCopiaECola ?? dados?.brcode ?? dados?.qrcode;
  if (status >= 300 || typeof cc !== "string" || !cc) throw new ErroSicoob("sicoob_cobranca", `${status} ${motivo(dados)}`);
  return { copiaCola: cc };
}

export async function consultarCobranca(txid: string, valorCobrado: number): Promise<SituacaoCobranca> {
  const { status, dados } = await chamar("GET", `/cob/${txid}`);
  if (status === 404) return { situacao: "removida" };
  if (status >= 300) throw new ErroSicoob("sicoob_consulta", `${status} ${motivo(dados)}`);
  return lerCobranca(dados, valorCobrado);
}

/** Cancela uma cobrança ainda aberta (o cliente deixa de poder pagar). */
export async function cancelarCobranca(txid: string): Promise<void> {
  const { status, dados } = await chamar("PATCH", `/cob/${txid}`, { status: "REMOVIDA_PELO_USUARIO_RECEBEDOR" });
  if (status >= 300 && status !== 404) throw new ErroSicoob("sicoob_cancelar", `${status} ${motivo(dados)}`);
}

const nomeDe = (o: any): string => String(o?.pagador?.nome ?? o?.nomePagador ?? "").trim();

/** Como consultarCobranca, mas também devolve o nome de quem pagou (para a Farmanutri TV). O nome vem vazio se o Sicoob não informar. */
export async function consultarPagamento(txid: string, valorCobrado: number): Promise<SituacaoCobranca & { pagador: string }> {
  const { status, dados } = await chamar("GET", `/cob/${txid}`);
  if (status === 404) return { situacao: "removida", pagador: "" };
  if (status >= 300) throw new ErroSicoob("sicoob_consulta", `${status} ${motivo(dados)}`);
  const s = lerCobranca(dados, valorCobrado);
  let nome = nomeDe(dados?.pix?.[0]);
  if (s.situacao === "paga" && !nome && s.e2e) {
    try { const r = await chamar("GET", `/pix/${encodeURIComponent(s.e2e)}`); if (r.status < 300) nome = nomeDe(r.dados); } catch { /* sem nome: a TV mostra só o valor */ }
  }
  return { ...s, pagador: nome };
}
