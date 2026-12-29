// Recebe, do robô de migração (R:\migrar_clientes_botvendas.py no SV-MATRIZ), lotes de clientes/conversas/mensagens
// puxados do BotVendas e grava em wa_contatos / wa_conversas / wa_mensagens (e, quando possível, wa_clientes),
// a fim de aproveitar o cadastro e o histórico de conversas do BotVendas no BOTFARMANUTRI.
// Segredo: SYNC_TOKEN (o mesmo das outras sincronizações), enviado no cabeçalho x-sync-token — ou, quando a
// chamada vem de um <form> no navegador (sem header customizado, por causa do CSP do BotVendas), em dois campos
// de um corpo application/x-www-form-urlencoded: token=<SYNC_TOKEN> e payload=<json do corpo abaixo>.
//
// Corpo esperado:
// {
//   numero_id: "<phone_number_id da Meta usado como dono destas conversas migradas>",
//   contatos: [
//     {
//       telefone: "5538999999999",          // só dígitos, com DDI (igual ao que o webhook grava hoje)
//       nome: "Fulano de Tal",
//       automatiza_codigo: 12345 | null,     // quando já casou por CPF com o Automatiza
//       mensagens: [
//         { bv_id: "123", direcao: "entrada"|"saida", origem: "cliente"|"vendedor", texto: "...", criado_em: "2026-01-01T12:00:00Z" },
//         ...
//       ]
//     },
//     ...
//   ]
// }
// Idempotente: cada mensagem migrada recebe wa_id = "bv:" + bv_id, então reenviar o mesmo lote não duplica
// (o robô pode rodar de novo, aos poucos, até o BotVendas ser descontinuado).
import { createClient } from "npm:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("SYNC_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function igual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
// CORS: permite chamar esta função a partir de uma aba logada em farmanutri.botvendas.com — usado quando a
// migração é feita "na mão" (sessão do navegador), em vez do robô autônomo no SV-MATRIZ (que não usa navegador).
const CORS = {
  "Access-Control-Allow-Origin": "https://farmanutri.botvendas.com",
  "Access-Control-Allow-Headers": "content-type, x-sync-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "content-type": "application/json" } });

type MsgIn = { bv_id: string; direcao: "entrada" | "saida"; origem?: "cliente" | "bot" | "vendedor"; texto?: string; criado_em: string };
type ContatoIn = { telefone: string; nome?: string; automatiza_codigo?: number | null; mensagens?: MsgIn[] };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return resp(405, { erro: "metodo" });

  const tipo = req.headers.get("content-type") ?? "";
  let corpo: { numero_id?: string; contatos?: ContatoIn[] };

  if (tipo.includes("application/x-www-form-urlencoded")) {
    // Veio de um <form> (navegador, sem conseguir setar x-sync-token por causa do CSP do BotVendas).
    const form = new URLSearchParams(await req.text());
    if (!TOKEN || !igual(form.get("token") ?? "", TOKEN)) return resp(401, { erro: "token" });
    try { corpo = JSON.parse(form.get("payload") ?? "{}"); } catch { return resp(400, { erro: "json" }); }
  } else {
    if (!TOKEN || !igual(req.headers.get("x-sync-token") ?? "", TOKEN)) return resp(401, { erro: "token" });
    try { corpo = await req.json(); } catch { return resp(400, { erro: "json" }); }
  }

  const numeroId = (corpo.numero_id ?? "").trim();
  const contatos = Array.isArray(corpo.contatos) ? corpo.contatos : [];
  if (!numeroId) return resp(400, { erro: "numero_id_obrigatorio" });
  if (contatos.length === 0) return resp(200, { ok: true, contatos: 0, mensagens: 0 });
  if (contatos.length > 200) return resp(400, { erro: "lote_grande_demais_max_200" });

  let totalMsg = 0;
  const erros: Record<string, string> = {};

  for (const c of contatos) {
    const telefone = (c.telefone ?? "").replace(/\D/g, "");
    if (!telefone) continue;
    try {
      // 1) contato (não sobrescreve nome já existente com vazio)
      const { data: existente } = await db.from("wa_contatos").select("id, nome").eq("telefone", telefone).maybeSingle();
      let contatoId: string;
      if (existente) {
        contatoId = existente.id;
        if (c.nome && !existente.nome) await db.from("wa_contatos").update({ nome: c.nome }).eq("id", contatoId);
      } else {
        const { data: novo, error } = await db.from("wa_contatos").insert({ telefone, nome: c.nome ?? null }).select("id").single();
        if (error || !novo) throw new Error(error?.message ?? "falha_criar_contato");
        contatoId = novo.id;
      }

      // 2) conversa "fechada" dona do histórico migrado (uma por contato+número; não reabre atendimento)
      const { data: conv } = await db.from("wa_conversas").select("id")
        .eq("contato_id", contatoId).eq("numero_id", numeroId).eq("status", "fechada")
        .order("criado_em", { ascending: true }).limit(1).maybeSingle();
      let conversaId: string;
      if (conv) {
        conversaId = conv.id;
      } else {
        const { data: novaConv, error } = await db.from("wa_conversas")
          .insert({ contato_id: contatoId, numero_id: numeroId, status: "fechada" }).select("id").single();
        if (error || !novaConv) throw new Error(error?.message ?? "falha_criar_conversa");
        conversaId = novaConv.id;
      }

      // 3) mensagens (upsert por wa_id prefixado "bv:" — repetir o envio não duplica)
      const msgs = (c.mensagens ?? []).filter((m) => m.bv_id && m.criado_em);
      if (msgs.length) {
        const linhas = msgs.map((m) => ({
          conversa_id: conversaId,
          wa_id: "bv:" + m.bv_id,
          direcao: m.direcao === "saida" ? "saida" : "entrada",
          origem: m.origem ?? (m.direcao === "saida" ? "vendedor" : "cliente"),
          tipo: "text",
          texto: m.texto ?? null,
          criado_em: m.criado_em,
        }));
        const { error } = await db.from("wa_mensagens").upsert(linhas, { onConflict: "wa_id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        totalMsg += linhas.length;
      }

      // 4) wa_clientes só quando já veio casado com um código do Automatiza (por CPF)
      if (c.automatiza_codigo) {
        await db.from("wa_clientes").upsert(
          { telefone, automatiza_codigo: c.automatiza_codigo, nome: c.nome ?? null, atualizado_em: new Date().toISOString() },
          { onConflict: "telefone" },
        );
      }
    } catch (e) {
      erros[telefone] = String((e as Error).message ?? e);
    }
  }

  return resp(200, { ok: true, contatos: contatos.length, mensagens: totalMsg, erros: Object.keys(erros).length ? erros : undefined });
});
