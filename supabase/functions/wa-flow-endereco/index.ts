// Endpoint do WhatsApp Flow "pedido" (campo data_api_version + endpoint_uri configurados no Flow, na Meta).
// Toda troca é criptografada (regra da Meta): decripta com a chave privada, processa, criptografa a resposta.
//
// Segredos:
//   FLOW_PRIVATE_KEY  — chave privada RSA (PEM, PKCS#8) gerada com robos/gerar_chave_flow.sh; a pública foi
//                        registrada na Meta (ver instruções entregues com esta função).
//   FLOW_PRIVATE_KEY_PASSPHRASE — se a chave foi gerada com senha (opcional; deixe o segredo vazio se não usou).
//   WA_APP_SECRET     — mesma chave já usada pelo wa-webhook, aqui pra validar a assinatura x-hub-signature-256.
//
// O que faz, por ação do Flow:
//   ping            → responde {status:"active"} (teste de saúde que a Meta faz de vez em quando).
//   INIT            → devolve a tela "PEDIDO" sem sugestões (usuário ainda não digitou a rua).
//   data_exchange   → recebe {rua, numero}; procura o bairro pelo nome em wa_bairros (cópia do Automatiza) e
//                      pede pro ViaCEP um CEP a partir da rua (sempre em Montes Claros/MG, cidade da rede);
//                      devolve a lista de bairros encontrados (pro Dropdown) e o CEP sugerido (preenche sozinho).
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? "";
const CIDADE = "Montes Claros", UF = "MG";

function pemParaDer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
async function chavePrivada(): Promise<CryptoKey> {
  const pem = (Deno.env.get("FLOW_PRIVATE_KEY") ?? "").trim();
  return await crypto.subtle.importKey("pkcs8", pemParaDer(pem), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
}
function b64paraBytes(s: string): Uint8Array {
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesParaB64(b: Uint8Array): string {
  let bin = ""; for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin);
}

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

// Procura o(s) bairro(s) mais parecido(s) com o que a pessoa digitou (ou todos, se não digitou nada ainda).
async function buscarBairros(pista: string): Promise<{ id: string; title: string }[]> {
  let q = db.from("wa_bairros").select("codigo, nome").order("nome").limit(8);
  if (pista.trim()) q = q.ilike("nome", `%${pista.trim()}%`);
  const { data } = await q;
  return (data ?? []).map((b: any) => ({ id: String(b.codigo), title: b.nome }));
}

// ViaCEP: busca endereços por nome de rua dentro da cidade da rede. É só sugestão — quem decide é a pessoa.
async function cepPorRua(rua: string): Promise<string | null> {
  if (!rua.trim()) return null;
  try {
    const url = `https://viacep.com.br/ws/${UF}/${encodeURIComponent(CIDADE)}/${encodeURIComponent(rua.trim())}/json/`;
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const lista = await r.json();
    if (!Array.isArray(lista) || !lista.length) return null;
    const cep = String(lista[0]?.cep ?? "").replace(/\D/g, "");
    return cep.length === 8 ? cep : null;
  } catch (e) { console.error("viacep", String(e)); return null; }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("", { status: 405 });
  const bruto = await req.text();
  if (APP_SECRET && !(await assinaturaValida(bruto, req.headers.get("x-hub-signature-256")))) {
    return new Response("", { status: 432 }); // assinatura inválida
  }
  let corpo: { encrypted_flow_data: string; encrypted_aes_key: string; initial_vector: string };
  try { corpo = JSON.parse(bruto); } catch { return new Response("", { status: 400 }); }

  let aesKey: CryptoKey, iv: Uint8Array, dadosDecriptados: any;
  try {
    const priv = await chavePrivada();
    const aesKeyBytes = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, priv, b64paraBytes(corpo.encrypted_aes_key));
    aesKey = await crypto.subtle.importKey("raw", aesKeyBytes, { name: "AES-GCM" }, false, ["decrypt", "encrypt"]);
    iv = b64paraBytes(corpo.initial_vector);
    const dados = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, b64paraBytes(corpo.encrypted_flow_data));
    dadosDecriptados = JSON.parse(new TextDecoder().decode(dados));
  } catch (e) {
    console.error("decriptar", String(e));
    return new Response("", { status: 421 }); // a Meta reenvia a chave pública quando vê 421
  }

  // resposta precisa ir com o IV invertido bit a bit (regra da Meta)
  const ivResposta = iv.map((b) => b ^ 0xff);
  async function responder(objeto: unknown): Promise<Response> {
    const bytes = new TextEncoder().encode(JSON.stringify(objeto));
    const cripto = await crypto.subtle.encrypt({ name: "AES-GCM", iv: ivResposta }, aesKey, bytes);
    return new Response(bytesParaB64(new Uint8Array(cripto)), { status: 200, headers: { "content-type": "text/plain" } });
  }

  const { action, data } = dadosDecriptados ?? {};
  if (action === "ping") return responder({ data: { status: "active" } });
  if (action === "INIT") {
    return responder({ screen: "PEDIDO", data: { bairro_opcoes: [], cep_sugerido: "", aviso_endereco: "" } });
  }
  if (action === "data_exchange") {
    const rua = String(data?.rua ?? "").trim();
    const [bairros, cep] = await Promise.all([buscarBairros(rua), cepPorRua(rua)]);
    const aviso = !rua ? "" : bairros.length ? "" : "Não achei esse bairro na nossa lista — digite abaixo, por favor.";
    return responder({ screen: "PEDIDO", data: { bairro_opcoes: bairros, cep_sugerido: cep ?? "", aviso_endereco: aviso } });
  }
  if (action === "BACK") return responder({ screen: "PEDIDO", data: { bairro_opcoes: [], cep_sugerido: "", aviso_endereco: "" } });
  return responder({ data: { acknowledged: true } });
});
