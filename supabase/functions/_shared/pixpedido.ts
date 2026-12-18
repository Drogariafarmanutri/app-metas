// Pix do pedido: confirmar o pagamento (consulta ao Sicoob), liberar o pedido ao Automatiza quando pago, expirar e cancelar.
// Usado pelo wa-send (botões do atendente) e pelo wa-rotinas (a cada minuto). Cada passo "reserva" a mudança no banco antes de avisar o cliente,
// então nenhuma mensagem sai duas vezes mesmo se duas execuções rodarem juntas.
import { cancelarCobranca, consultarCobranca } from "./sicoob.ts";
import { brlPix, TEXTOS_PIX } from "./pix.ts";

const JANELA_MS = (24 * 60 - 5) * 60 * 1000; // o WhatsApp só aceita texto livre até 24 h depois da última mensagem do cliente
const numeroParaEnvio = (tel: string) => {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
};

/** Envia um texto ao cliente da conversa e registra na conversa. false se a janela de 24 h fechou ou a Meta recusou. */
export async function enviarTextoWa(db: any, waToken: string, conversaId: string, texto: string, vendedorId: string | null = null): Promise<boolean> {
  const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)").eq("id", conversaId).maybeSingle();
  const tel = conv?.wa_contatos?.telefone as string | undefined;
  if (!conv || !tel || !waToken) return false;
  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return false;
  const r = await fetch(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "text", text: { body: texto } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("pix: mensagem recusada", r.status, JSON.stringify(j)); return false; }
  await db.from("wa_mensagens").insert({
    conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: vendedorId ? "vendedor" : "bot",
    ...(vendedorId ? { vendedor_id: vendedorId } : {}), tipo: "text", texto, status_envio: "sent",
  });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
  return true;
}

// Pix com botão nativo "Copy Pix code" (mensagem "order_details" da Payments API Brasil da Meta — o mesmo recurso que
// Pague Menos/Extrafarma usam): o cliente toca um botão e o código já vai para a área de transferência, sem precisar
// tocar e segurar a mensagem. Precisa de PIX_MERCHANT_NAME e SICOOB_CHAVE_PIX_TIPO configurados (secrets do Supabase,
// junto dos outros SICOOB_*); sem isso, ou se a Meta recusar (ex.: recurso ainda não habilitado nesta conta), volta
// "false" e quem chamou cai no Pix de sempre (duas mensagens de texto, com "toque e segure" para copiar).
export async function enviarPixBotao(db: any, waToken: string, conversaId: string, p: { pedido: number; total: number; copia: string; ate: string }, vendedorId: string | null = null): Promise<boolean> {
  const merchantName = Deno.env.get("PIX_MERCHANT_NAME");
  const tipoChave = Deno.env.get("SICOOB_CHAVE_PIX_TIPO");
  const chave = Deno.env.get("SICOOB_CHAVE_PIX");
  if (!merchantName || !tipoChave || !chave || !waToken) return false;
  const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)").eq("id", conversaId).maybeSingle();
  const tel = conv?.wa_contatos?.telefone as string | undefined;
  if (!conv || !tel) return false;
  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return false;
  const texto = TEXTOS_PIX.cobrancaBotao({ pedido: p.pedido, total: p.total, ate: p.ate });
  const corpo = {
    messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "interactive",
    interactive: {
      type: "order_details",
      body: { text: texto },
      action: {
        name: "review_and_pay",
        parameters: {
          reference_id: `pedido-${p.pedido}`.slice(0, 60),
          type: "digital-goods",
          payment_type: "br",
          currency: "BRL",
          total_amount: { value: Math.round(p.total * 100), offset: 100 },
          payment_settings: [{ type: "pix_dynamic_code", pix_dynamic_code: { code: p.copia, merchant_name: merchantName, key: chave, key_type: tipoChave } }],
        },
      },
    },
  };
  let r: Response;
  try { r = await fetch(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, { method: "POST", signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo) }); }
  catch (e) { console.error("pix: order_details falhou (rede)", String((e as Error)?.message ?? e)); return false; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("pix: order_details recusado pela Meta, caindo pro Pix de texto", r.status, JSON.stringify(j).slice(0, 300)); return false; }
  await db.from("wa_mensagens").insert({
    conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: vendedorId ? "vendedor" : "bot",
    ...(vendedorId ? { vendedor_id: vendedorId } : {}), tipo: "interactive", texto, status_envio: "sent",
  });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
  return true;
}

const COLUNAS = "id,conversa_id,status,pix_txid,pix_status,pix_valor,pix_expira_em,pix_cobrado_por,pix_aviso_expirando_em";

/** Pago: o pedido é liberado ao Automatiza (como o botão "Enviar") e o cupom reservado vira usado. */
async function marcarPaga(db: any, waToken: string, ped: any, pago: number, e2e: string | null): Promise<string> {
  const agora = new Date().toISOString();
  const { data: l } = await db.from("wa_pedidos")
    .update({ pix_status: "paga", pix_pago_em: agora, pix_e2e: e2e, pix_erro: null, status: "liberado", liberado_por: ped.pix_cobrado_por ?? null, erro: null, atualizado_em: agora })
    .eq("id", ped.id).eq("pix_status", "ativa").in("status", ["aguardando", "erro"]).select("id");
  if (!l?.length) {
    // O pedido não está mais em revisão (foi cancelado ou já liberado): o dinheiro entrou, então só registra o pagamento e avisa o atendente pelo painel.
    const { data: m } = await db.from("wa_pedidos")
      .update({ pix_status: "paga", pix_pago_em: agora, pix_e2e: e2e, pix_erro: "Pix recebido, mas o pedido não estava em revisão. Confira o pedido e o valor recebido.", atualizado_em: agora })
      .eq("id", ped.id).eq("pix_status", "ativa").select("id");
    return m?.length ? "paga" : "ativa";
  }
  await db.from("wa_cupons").update({ status: "usado", usado_em: agora }).eq("pedido_id", ped.id).eq("status", "reservado");
  // Nota interna na conversa (o cliente não recebe): o vendedor vê no histórico que o Pix entrou e que o pedido já foi liberado.
  await db.from("wa_mensagens").insert({ conversa_id: ped.conversa_id, direcao: "saida", origem: "bot", tipo: "nota", texto: `💠 Pix de ${brlPix(pago)} confirmado. O pedido nº ${ped.id} foi enviado ao Automatiza.` });
  await enviarTextoWa(db, waToken, ped.conversa_id, TEXTOS_PIX.pago(pago));
  return "paga";
}

/** Consulta o Sicoob e atualiza o pedido. Devolve a situação: ativa | paga | expirada | cancelada | sem_pix. */
export async function verificarPedidoPix(db: any, pedidoId: number, waToken: string): Promise<{ situacao: string; erro?: string }> {
  const { data: ped } = await db.from("wa_pedidos").select(COLUNAS).eq("id", pedidoId).maybeSingle();
  if (!ped?.pix_txid) return { situacao: "sem_pix" };
  if (ped.pix_status !== "ativa") return { situacao: ped.pix_status ?? "sem_pix" };
  let s;
  try { s = await consultarCobranca(ped.pix_txid, Number(ped.pix_valor)); }
  catch (e) {
    const msg = String((e as any)?.detalhe || (e as Error)?.message || e).slice(0, 200);
    console.error("pix: consulta falhou", pedidoId, msg);
    await db.from("wa_pedidos").update({ pix_erro: `Consulta ao Sicoob falhou: ${msg}` }).eq("id", pedidoId).eq("pix_status", "ativa");
    return { situacao: "ativa", erro: "sicoob_consulta" };
  }
  if (s.situacao === "paga") return { situacao: await marcarPaga(db, waToken, ped, s.pago ?? Number(ped.pix_valor), s.e2e ?? null) };
  const vencida = !!ped.pix_expira_em && Date.now() > Date.parse(ped.pix_expira_em) + 30000;
  if (s.situacao === "removida" || vencida) {
    const { data: l } = await db.from("wa_pedidos").update({ pix_status: "expirada", pix_erro: null, atualizado_em: new Date().toISOString() }).eq("id", pedidoId).eq("pix_status", "ativa").select("id");
    if (l?.length) await enviarTextoWa(db, waToken, ped.conversa_id, TEXTOS_PIX.expirou(pedidoId));
    return { situacao: "expirada" };
  }
  // Faltando 5 min ou menos para vencer (e ainda não vencido): avisa uma vez só.
  if (!ped.pix_aviso_expirando_em && ped.pix_expira_em) {
    const faltam = Date.parse(ped.pix_expira_em) - Date.now();
    if (faltam > 0 && faltam <= 5 * 60 * 1000) {
      const { data: l } = await db.from("wa_pedidos").update({ pix_aviso_expirando_em: new Date().toISOString() }).eq("id", pedidoId).eq("pix_status", "ativa").is("pix_aviso_expirando_em", null).select("id");
      if (l?.length) await enviarTextoWa(db, waToken, ped.conversa_id, TEXTOS_PIX.avisoExpirando(pedidoId));
    }
  }
  await db.from("wa_pedidos").update({ pix_erro: null }).eq("id", pedidoId).eq("pix_status", "ativa").not("pix_erro", "is", null);
  return { situacao: "ativa" };
}

/** Cancela a cobrança aberta. "paga" = o cliente pagou antes (o pedido é liberado, não dá para cancelar); "erro" = o Sicoob não respondeu. */
export async function cancelarPixDoPedido(db: any, ped: any, waToken: string): Promise<"cancelada" | "paga" | "erro" | "nada"> {
  if (ped.pix_status !== "ativa" || !ped.pix_txid) return "nada";
  try {
    const s = await consultarCobranca(ped.pix_txid, Number(ped.pix_valor));
    if (s.situacao === "paga") { await marcarPaga(db, waToken, ped, s.pago ?? Number(ped.pix_valor), s.e2e ?? null); return "paga"; }
    if (s.situacao === "ativa") await cancelarCobranca(ped.pix_txid);
  } catch (e) { console.error("pix: cancelar falhou", ped.id, String((e as Error)?.message ?? e)); return "erro"; }
  const { data: l } = await db.from("wa_pedidos").update({ pix_status: "cancelada", pix_erro: null, atualizado_em: new Date().toISOString() }).eq("id", ped.id).eq("pix_status", "ativa").select("id");
  return l?.length ? "cancelada" : "nada";
}

/** Rotina de cada minuto: confere todas as cobranças abertas. */
export async function confirmarPix(db: any, waToken: string): Promise<{ conferidas: number; pagas: number; expiradas: number }> {
  const { data: abertas } = await db.from("wa_pedidos").select("id").eq("pix_status", "ativa").order("id").limit(30);
  let pagas = 0, expiradas = 0;
  for (const p of abertas ?? []) {
    const r = await verificarPedidoPix(db, p.id, waToken);
    if (r.situacao === "paga") pagas++; else if (r.situacao === "expirada") expiradas++;
  }
  return { conferidas: abertas?.length ?? 0, pagas, expiradas };
}
