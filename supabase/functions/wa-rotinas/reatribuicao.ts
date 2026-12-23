// Redirecionamento automático de conversa parada: se o atendente que assumiu demorar demais pra responder o
// cliente, avisa ele (recado interno, só dentro do painel — não é mensagem de WhatsApp) 1 min antes do prazo
// e, se ninguém responder até o prazo, passa a conversa pra outro atendente que estiver com o painel aberto
// (online) na hora. Desligada por padrão.
// Config em wa_config: reatribuicao_ativa ("sim"/"nao") e reatribuicao_minutos (padrão 10, de 2 a 120).
const ONLINE_JANELA_MS = 3 * 60 * 1000; // até 3 min sem bater presença ainda conta como online (tolera rede/aba em 2º plano)

export async function redirecionarConversasParadas(db: any, agora = Date.now()): Promise<{ avisadas: number; redirecionadas: number; puladas: number; motivo?: string }> {
  const { data: cfg } = await db.from("wa_config").select("chave,valor").in("chave", ["reatribuicao_ativa", "reatribuicao_minutos"]);
  const c = Object.fromEntries((cfg ?? []).map((x: any) => [x.chave, String(x.valor ?? "")]));
  if (c.reatribuicao_ativa !== "sim") return { avisadas: 0, redirecionadas: 0, puladas: 0, motivo: "desligada" };
  const limiteMin = Math.min(120, Math.max(2, parseInt(c.reatribuicao_minutos, 10) || 10));
  const avisoMin = limiteMin - 1;

  // Candidatas: em atendimento, com dono, e o cliente já esperando há pelo menos o tempo do aviso.
  const { data: convs } = await db.from("wa_conversas")
    .select("id,vendedor_id,ultima_msg_em,ultima_msg_cliente_em,aviso_demora_em,reatribuida_em,wa_contatos(nome,telefone)")
    .eq("status", "atendendo").not("vendedor_id", "is", null).not("ultima_msg_cliente_em", "is", null)
    .lte("ultima_msg_cliente_em", new Date(agora - avisoMin * 60000).toISOString())
    .limit(100);

  let avisadas = 0, redirecionadas = 0, puladas = 0;
  for (const conv of (convs ?? [])) {
    // Só conta como "parada" se o cliente falou por último (o atendente ainda não respondeu depois disso).
    if (Date.parse(conv.ultima_msg_em) > Date.parse(conv.ultima_msg_cliente_em) + 2000) continue;
    // A âncora do prazo é a última mensagem do cliente, ou a última redireção automática (o que for mais recente) —
    // assim o novo atendente ganha o prazo cheio de novo, em vez de já cair redirecionada no minuto seguinte.
    const ancora = Math.max(Date.parse(conv.ultima_msg_cliente_em), conv.reatribuida_em ? Date.parse(conv.reatribuida_em) : 0);
    const minutosParado = (agora - ancora) / 60000;
    const nomeCliente = conv.wa_contatos?.nome || `cliente …${String(conv.wa_contatos?.telefone || "").slice(-4)}`;

    if (minutosParado >= limiteMin) {
      // Só redireciona pra outro vendedor, nunca pro gerente (gestor = true): se precisar, o gerente já consegue
      // assumir o cliente direto, sem precisar ser escolhido aqui pela rotina automática.
      const { data: todos } = await db.from("vendedores").select("user_id,ativo,bloqueado,gestor,visto_em").not("user_id", "is", null);
      const candidatos = (todos ?? [])
        .filter((v: any) => v.ativo !== false && !v.bloqueado && !v.gestor && v.user_id !== conv.vendedor_id && v.visto_em && agora - Date.parse(v.visto_em) <= ONLINE_JANELA_MS)
        .map((v: any) => v.user_id as string);
      if (!candidatos.length) { puladas++; continue; } // ninguém online pra assumir agora; tenta de novo no próximo minuto
      const { data: cargas } = await db.from("wa_conversas").select("vendedor_id").eq("status", "atendendo").in("vendedor_id", candidatos);
      const porCarga = new Map(candidatos.map((id: string) => [id, 0]));
      for (const row of (cargas ?? [])) porCarga.set(row.vendedor_id, (porCarga.get(row.vendedor_id) ?? 0) + 1);
      const novo = [...porCarga.entries()].sort((a: any, b: any) => a[1] - b[1])[0][0] as string;

      const { error } = await db.from("wa_conversas").update({ vendedor_id: novo, reatribuida_em: new Date(agora).toISOString(), aviso_demora_em: null }).eq("id", conv.id);
      if (error) { console.error("reatribuicao", conv.id, String(error)); continue; }
      await db.from("wa_recados").insert([
        { de: novo, para: novo, texto: `🔁 A conversa com ${nomeCliente} foi redirecionada pra você: o atendente anterior não respondeu em ${limiteMin} min.` },
        { de: conv.vendedor_id, para: conv.vendedor_id, texto: `A conversa com ${nomeCliente} foi redirecionada pra outro atendente por demora na resposta.` },
      ]);
      redirecionadas++;
      continue;
    }

    // Ainda não chegou no prazo: manda o aviso prévio (1x só, até a âncora mudar de novo).
    if (conv.aviso_demora_em && Date.parse(conv.aviso_demora_em) >= ancora) continue;
    const { error } = await db.from("wa_conversas").update({ aviso_demora_em: new Date(agora).toISOString() }).eq("id", conv.id);
    if (error) { console.error("reatribuicao_aviso", conv.id, String(error)); continue; }
    const faltam = Math.max(1, Math.round(limiteMin - minutosParado));
    await db.from("wa_recados").insert({ de: conv.vendedor_id, para: conv.vendedor_id, texto: `⏰ ${nomeCliente} está esperando resposta há ${Math.round(minutosParado)} min. Em ${faltam} min essa conversa vai pra outro atendente se ninguém responder.` });
    avisadas++;
  }
  return { avisadas, redirecionadas, puladas };
}
