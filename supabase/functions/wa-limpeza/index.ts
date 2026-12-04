// Limpeza diária: apaga do Storage vídeos com mais de 3 dias e fotos, áudios e documentos com mais de 14 dias.
// Também tira do histórico, no fim de cada dia, a foto de produto que o vendedor enviou junto com o preço
// (a mensagem fica só com o texto do preço; o arquivo da foto do produto continua guardado para os próximos envios).
// Chamada todo dia pelo pg_cron (ver migração 20261206_whatsapp_limpeza_videos.sql). Exige JWT do Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";

const PRAZOS: Record<string, number> = { video: 3, image: 14, audio: 14, document: 14 }; // dias por tipo de mensagem
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async () => {
  let total = 0;
  for (const [tipo, dias] of Object.entries(PRAZOS)) {
    const limite = new Date(Date.now() - dias * 24 * 3600 * 1000).toISOString();
    const { data, error } = await db.from("wa_mensagens").select("id, midia_path")
      .eq("tipo", tipo).not("midia_path", "is", null).not("midia_path", "like", "produto/%").lt("criado_em", limite).limit(200);
    if (error) { console.error("limpeza consulta", tipo, error.message); continue; }
    const itens = data ?? [];
    if (!itens.length) continue;
    const { error: e2 } = await db.storage.from("wa-midia").remove(itens.map((i: any) => i.midia_path));
    if (e2) { console.error("limpeza remover", tipo, e2.message); continue; }
    const { error: e3 } = await db.from("wa_mensagens").update({ midia_path: null, midia_mime: null, midia_nome: null })
      .in("id", itens.map((i: any) => i.id));
    if (e3) console.error("limpeza atualizar", tipo, e3.message);
    total += itens.length;
  }
  // Dia de Brasília (UTC-3, sem horário de verão): tudo criado antes da meia-noite de hoje já é de ontem ou antes.
  const b = new Date(Date.now() - 3 * 3600 * 1000);
  const meiaNoite = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) + 3 * 3600 * 1000).toISOString();
  const { data: fotosOrc, error: e4 } = await db.from("wa_mensagens")
    .update({ tipo: "text", midia_path: null, midia_mime: null, midia_nome: null })
    .like("midia_path", "produto/%").lt("criado_em", meiaNoite).select("id");
  if (e4) console.error("limpeza fotos de orçamento", e4.message);
  console.log("arquivos apagados", total, "fotos de orçamento tiradas do histórico", fotosOrc?.length ?? 0);
  return new Response(JSON.stringify({ apagados: total, fotos_orcamento: fotosOrc?.length ?? 0 }), { status: 200 });
});
