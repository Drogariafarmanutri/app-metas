// Recebe o catálogo do Automatiza enviado pelo robô (robos/produtos/sincronizar_produtos.py).
// Segredo: SYNC_TOKEN (o mesmo configurado no robô, enviado no cabeçalho x-sync-token).
// Corpo: { rodada, itens: [...] }  (lote de produtos)   ou   { rodada, fim: true, total }  (encerra a rodada).
// No fim, apaga os produtos que não vieram nesta rodada (deixaram de existir no Automatiza) — mas só se
// chegaram pelo menos 99% do total anunciado, para uma rodada incompleta nunca esvaziar o catálogo.
import { createClient } from "npm:@supabase/supabase-js@2";

const TOKEN = Deno.env.get("SYNC_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function igual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const resp = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const num = (v: unknown) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return resp(405, { erro: "metodo" });
  if (!TOKEN || !igual(req.headers.get("x-sync-token") ?? "", TOKEN)) return resp(401, { erro: "token" });

  let corpo: any;
  try { corpo = await req.json(); } catch { return resp(400, { erro: "json" }); }
  const rodada = String(corpo.rodada ?? "");
  if (isNaN(Date.parse(rodada))) return resp(400, { erro: "rodada" });

  if (corpo.fim) {
    const total = Number(corpo.total ?? 0);
    const { count } = await db.from("wa_produtos").select("product_id", { count: "exact", head: true }).eq("atualizado_em", rodada);
    if (!total || (count ?? 0) < total * 0.99) {
      console.error("rodada incompleta, nada apagado", count, total);
      return resp(409, { erro: "rodada_incompleta", recebidos: count, total });
    }
    const { error, count: apagados } = await db.from("wa_produtos").delete({ count: "exact" }).lt("atualizado_em", rodada);
    if (error) { console.error("apagar", error.message); return resp(500, { erro: "apagar" }); }
    return resp(200, { ok: true, recebidos: count, apagados });
  }

  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  if (!itens.length || itens.length > 1000) return resp(400, { erro: "itens" });
  const linhas = itens.map((i: any) => ({
    product_id: Number(i.product_id), shop_id: Number(i.shop_id), ean: i.ean ? String(i.ean) : null,
    titulo: String(i.titulo ?? "").slice(0, 300), laboratorio: i.laboratorio ? String(i.laboratorio).slice(0, 120) : null,
    preco: num(i.preco), preco_promo: num(i.preco_promo), estoque: num(i.estoque),
    tarja: i.tarja ? String(i.tarja).slice(0, 60) : null, receita: !!i.receita,
    busca: String(i.busca ?? "").slice(0, 600), atualizado_em: rodada,
  })).filter((l: any) => Number.isFinite(l.product_id) && Number.isFinite(l.shop_id) && l.titulo);
  const { error } = await db.from("wa_produtos").upsert(linhas, { onConflict: "product_id,shop_id" });
  if (error) { console.error("upsert", error.message); return resp(500, { erro: "upsert" }); }
  return resp(200, { ok: true, gravados: linhas.length });
});
