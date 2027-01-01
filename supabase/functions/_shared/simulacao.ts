// MODO SIMULAÇÃO (só no projeto de TESTES, com o segredo WA_SIMULAR=1).
// Em vez de enviar pela Meta, as respostas do bot são "entregues" de mentira: o fetch para graph.facebook.com
// é interceptado e devolve um id falso. O corpo que seria enviado vai codificado dentro do id (wamid.SIM...),
// que fica gravado em wa_mensagens.wa_id; a tela do simulador decodifica para mostrar botões e listas.
// Fotos mandadas pelo simulador (/atendimento/simulador/) também passam por aqui: o próprio simulador já
// sobe a foto de teste no bucket wa-midia, e aqui a gente finge ser a Meta devolvendo essa mesma foto quando
// o wa-webhook (baixarMidia) tenta "baixar da Meta" — sem mudar nada do código real de mídia.
// Na produção o segredo não existe e este arquivo não faz nada.
import { createClient } from "npm:@supabase/supabase-js@2";

export const SIMULAR = Deno.env.get("WA_SIMULAR") === "1";

let dbServico: ReturnType<typeof createClient> | null = null;
function db() {
  dbServico ??= createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return dbServico;
}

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
      // Metadados de uma foto "de mentira" mandada pelo simulador (o id da mídia vem como SIMFOTO.<caminho+mime>).
      const metaFoto = url.match(/\/v21\.0\/SIMFOTO\.([^/?]+)$/);
      if (metaFoto) {
        const info = decodificar(metaFoto[1]);
        if (!info?.p) return new Response(JSON.stringify({ error: { message: "foto de teste não encontrada" } }), { status: 404, headers: { "Content-Type": "application/json" } });
        return new Response(JSON.stringify({ url: `https://graph.facebook.com/v21.0/simfoto-arquivo.${metaFoto[1]}`, mime_type: info.m }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      // Download da foto "de mentira": busca de verdade no bucket wa-midia (onde o simulador já upou).
      const arqFoto = url.match(/\/v21\.0\/simfoto-arquivo\.([^/?]+)$/);
      if (arqFoto) {
        const info = decodificar(arqFoto[1]);
        const resultado = info?.p ? await db().storage.from("wa-midia").download(info.p) : { data: null, error: true };
        if (resultado.error || !resultado.data) return new Response("foto de teste não encontrada", { status: 404 });
        return new Response(resultado.data, { status: 200, headers: { "Content-Type": info.m || "application/octet-stream" } });
      }
      // Saúde dos números (Configurações › Saúde do WhatsApp): no ambiente de testes, tudo bem de mentira.
      if (/[?&]fields=quality_rating,[^&]*health_status/.test(url)) return new Response(JSON.stringify({ quality_rating: "GREEN", status: "CONNECTED", whatsapp_business_manager_messaging_limit: "TIER_2K", health_status: { can_send_message: "AVAILABLE", entities: [] } }), { status: 200, headers: { "Content-Type": "application/json" } });
      return new Response(JSON.stringify({ error: { message: "simulado: sem acesso à Meta" } }), { status: 404, headers: { "Content-Type": "application/json" } });
    }
    return original(input as any, init);
  };
}
