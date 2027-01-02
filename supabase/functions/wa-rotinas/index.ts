// Rotinas agendadas (pg_cron, a cada minuto): pedido de avaliação depois da entrega, recuperação de conversas e ajuda a quem parou no menu. Exige JWT do Supabase (o cron manda a chave anon).
import "../_shared/simulacao.ts";
import { reenviarNaoVistas } from "../_shared/pagina.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { pedirAvaliacoes } from "./avaliacao.ts";
import { recuperarConversas } from "./recuperar.ts";
import { ajudarQuemParouNoMenu } from "./ajuda.ts";
import { verificarQualidadeMeta } from "./qualidade.ts";
import { avaliarAtendimentoIA } from "./monitoria.ts";
import { enviarCampanhasAprovadas } from "./campanhas.ts";
import { lembrarPosvenda } from "./posvenda.ts";
import { redirecionarConversasParadas } from "./reatribuicao.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
Deno.serve(async () => {
  const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
  const resultado: Record<string, unknown> = {};
  try { resultado.pagina = await reenviarNaoVistas(WA_TOKEN); } catch (e) { console.error("pagina", String(e)); resultado.pagina = { erro: String(e) }; }
  try { const { confirmarPix } = await import("../_shared/pixpedido.ts"); resultado.pix = await confirmarPix(db, WA_TOKEN); } catch (e) { console.error("pix", String(e)); resultado.pix = { erro: String(e) }; }
  try { resultado.avaliacao = await pedirAvaliacoes(db, WA_TOKEN); } catch (e) { console.error("avaliacao", String(e)); resultado.avaliacao = { erro: String(e) }; }
  try { resultado.recuperacao = await recuperarConversas(db, WA_TOKEN); } catch (e) { console.error("recuperacao", String(e)); resultado.recuperacao = { erro: String(e) }; }
  try { resultado.menu_ajuda = await ajudarQuemParouNoMenu(db, WA_TOKEN); } catch (e) { console.error("menu_ajuda", String(e)); resultado.menu_ajuda = { erro: String(e) }; }
  try { resultado.qualidade_meta = await verificarQualidadeMeta(db, WA_TOKEN, fetch, Date.now(), Deno.env.get("WA_APP_SECRET") ?? ""); } catch (e) { console.error("qualidade_meta", String(e)); resultado.qualidade_meta = { erro: String(e) }; }
  try { resultado.monitoria_ia = await avaliarAtendimentoIA(db, Deno.env.get("ANTHROPIC_API_KEY") ?? "", Deno.env.get("IA_MODELO") ?? "claude-haiku-5-5"); } catch (e) { console.error("monitoria_ia", String(e)); resultado.monitoria_ia = { erro: String(e) }; }
  try { resultado.campanhas = await enviarCampanhasAprovadas(db, WA_TOKEN); } catch (e) { console.error("campanhas", String(e)); resultado.campanhas = { erro: String(e) }; }
  try { resultado.posvenda = await lembrarPosvenda(db); } catch (e) { console.error("posvenda", String(e)); resultado.posvenda = { erro: String(e) }; }
  try { resultado.reatribuicao = await redirecionarConversasParadas(db); } catch (e) { console.error("reatribuicao", String(e)); resultado.reatribuicao = { erro: String(e) }; }
  try { await db.from("wa_rastreio_posicoes").delete().lt("em", new Date(Date.now() - 3600_000).toISOString()); } catch (e) { console.error("rastreio", String(e)); } // posição de entregador nunca fica guardada
  console.log(JSON.stringify(resultado));
  return new Response(JSON.stringify(resultado), { status: 200, headers: { "content-type": "application/json" } });
});
