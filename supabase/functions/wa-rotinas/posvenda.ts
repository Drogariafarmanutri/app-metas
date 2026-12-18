// Pós-venda: todo dia, avisa (recado interno, não WhatsApp) o vendedor responsável sobre quem está na data de ligar
// de novo (3º dia: produto resolveu? · 5º dia: segunda checagem se ainda precisava). Um recado por registro por
// data (lembrete_enviado evita repetir a cada minuto); se o vendedor não responder nada, o registro fica
// "atrasado" na lista (o painel mostra) até ele marcar o resultado da ligação.
export async function lembrarPosvenda(db: any) {
  const hoje = new Date().toISOString().slice(0, 10);
  let avisosD3 = 0, avisosD5 = 0;

  const { data: pendD3 } = await db.from("wa_posvenda")
    .select("id,nome,telefone,produto,vendedor_id")
    .eq("status", "aguardando_d3").eq("d3_lembrete_enviado", false).lte("d3_data", hoje)
    .limit(200);
  for (const p of pendD3 || []) {
    const quem = p.nome || p.telefone;
    const texto = `📋 Pós-venda: ligar para ${quem} (${p.telefone}) — indicou "${p.produto}" há 3 dias. Pergunte se resolveu. (Aba Pós-venda)`;
    const { error } = await db.from("wa_recados").insert({ de: p.vendedor_id, para: p.vendedor_id, texto });
    if (!error) { await db.from("wa_posvenda").update({ d3_lembrete_enviado: true }).eq("id", p.id); avisosD3++; }
  }

  const { data: pendD5 } = await db.from("wa_posvenda")
    .select("id,nome,telefone,produto,vendedor_id")
    .eq("status", "aguardando_d5").eq("d5_lembrete_enviado", false).lte("d5_data", hoje)
    .limit(200);
  for (const p of pendD5 || []) {
    const quem = p.nome || p.telefone;
    const texto = `📋 Pós-venda: 2ª ligação para ${quem} (${p.telefone}) — "${p.produto}", pra confirmar se já resolveu de vez. (Aba Pós-venda)`;
    const { error } = await db.from("wa_recados").insert({ de: p.vendedor_id, para: p.vendedor_id, texto });
    if (!error) { await db.from("wa_posvenda").update({ d5_lembrete_enviado: true }).eq("id", p.id); avisosD5++; }
  }

  return { avisos_d3: avisosD3, avisos_d5: avisosD5 };
}
