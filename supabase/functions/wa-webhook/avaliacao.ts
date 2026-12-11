// Resposta do cliente à lista de avaliação (id "nota:<pedido>:<1-5>"): grava a nota e diz o que o robô deve responder.
export type ResultadoNota = { resultado: "ok" | "duplicada" | "invalida"; nota?: number; baixa?: boolean; google?: string };
export async function registrarNota(db: any, pedidoId: number, nota: number, telefone: string): Promise<ResultadoNota> {
  if (!Number.isInteger(pedidoId) || pedidoId < 1 || !Number.isInteger(nota) || nota < 1 || nota > 5) return { resultado: "invalida" };
  const { data: ped } = await db.from("wa_pedidos").select("id,conversa_id,telefone").eq("id", pedidoId).maybeSingle();
  const fim = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "").slice(-8);
  if (!ped || !fim(ped.telefone) || fim(ped.telefone) !== fim(telefone)) return { resultado: "invalida" }; // só o dono do pedido avalia
  const { data: ja } = await db.from("wa_avaliacoes").select("id").eq("pedido_id", pedidoId).maybeSingle();
  if (ja) return { resultado: "duplicada" };
  const { error } = await db.from("wa_avaliacoes").insert({ pedido_id: pedidoId, conversa_id: ped.conversa_id, telefone, nota });
  if (error) return { resultado: error.code === "23505" ? "duplicada" : "invalida" };
  const { data: cfg } = await db.from("wa_config").select("chave,valor").in("chave", ["avaliacao_alerta_ate", "avaliacao_google"]);
  const v = (k: string) => String(cfg?.find((c: any) => c.chave === k)?.valor ?? "").trim();
  const alerta = Math.min(5, Math.max(0, Number(v("avaliacao_alerta_ate")) || 3));
  const link = v("avaliacao_google");
  return { resultado: "ok", nota, baixa: nota <= alerta, google: nota === 5 && /^https:\/\//.test(link) ? link : undefined };
}
