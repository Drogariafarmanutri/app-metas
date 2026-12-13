// MODO SIMULAÇÃO (só no projeto de TESTES, com o segredo WA_SIMULAR=1).
// Em vez de enviar pela Meta, as respostas do bot são "entregues" de mentira: o fetch para graph.facebook.com
// é interceptado e devolve um id falso. O corpo que seria enviado vai codificado dentro do id (wamid.SIM...),
// que fica gravado em wa_mensagens.wa_id; a tela do simulador decodifica para mostrar botões e listas.
// Na produção o segredo não existe e este arquivo não faz nada.
export const SIMULAR = Deno.env.get("WA_SIMULAR") === "1";

export function codificar(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodificar(s: string): any {
  try {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
  } catch { return null; }
}

if (SIMULAR && !(globalThis as any).__simulacaoLigada) {
  (globalThis as any).__simulacaoLigada = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: Request | URL | string, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://graph.facebook.com/")) {
      if (/\/messages(\?|$)/.test(url) && (init?.method ?? "GET").toUpperCase() === "POST") {
        let corpo: unknown = null;
        try { corpo = JSON.parse(String(init?.body ?? "null")); } catch { /* corpo não é JSON */ }
        const id = `wamid.SIM${crypto.randomUUID().replace(/-/g, "")}.${codificar(corpo)}`;
        return new Response(JSON.stringify({ messaging_product: "whatsapp", contacts: [], messages: [{ id }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ error: { message: "simulado: sem acesso à Meta" } }), { status: 404, headers: { "Content-Type": "application/json" } });
    }
    return original(input as any, init);
  };
}
