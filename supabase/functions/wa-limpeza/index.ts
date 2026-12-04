// Limpeza diária: apaga do Storage os VÍDEOS recebidos há mais de 3 dias (fotos, áudios e documentos ficam).
// Chamada todo dia pelo pg_cron (ver migração 20261206_whatsapp_limpeza_videos.sql). Exige JWT do Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";

const DIAS = 3;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async () => {
  const limite = new Date(Date.now() - DIAS * 24 * 3600 * 1000).toISOString();
  const { data, error } = await db.from("wa_mensagens").select("id, midia_path")
    .eq("tipo", "video").not("midia_path", "is", null).lt("criado_em", limite).limit(200);
  if (error) { console.error("limpeza consulta", error.message); return new Response("erro", { status: 500 }); }
  const itens = data ?? [];
  if (!itens.length) return new Response(JSON.stringify({ apagados: 0 }), { status: 200 });

  const { error: e2 } = await db.storage.from("wa-midia").remove(itens.map((i: any) => i.midia_path));
  if (e2) { console.error("limpeza remover", e2.message); return new Response("erro", { status: 500 }); }
  const { error: e3 } = await db.from("wa_mensagens").update({ midia_path: null, midia_mime: null, midia_nome: null })
    .in("id", itens.map((i: any) => i.id));
  if (e3) console.error("limpeza atualizar", e3.message);
  console.log("vídeos apagados", itens.length);
  return new Response(JSON.stringify({ apagados: itens.length }), { status: 200 });
});
