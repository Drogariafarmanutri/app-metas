// Campanha de oferta com aprovação do gerente (#1): depois que o gerente aprova (tela de Configurações), esta
// rotina monta a lista de clientes do segmento escolhido e manda a mensagem aos poucos (no máx. LOTE por
// execução, a cada minuto), para não estourar limite de mensagens nem parecer disparo em massa.
// Só manda a quem falou com o bot nas últimas 24h (regra do WhatsApp para texto livre) — fora disso, só se
// houver um template de marketing aprovado pela Meta configurado (wa_config.campanha_template_nome); sem
// template, esses clientes ficam marcados "fora_da_janela" e NÃO recebem nada (evita custo/risco sem o gerente saber).
const LOTE = 20;
const JANELA_24H_MS = (24 * 60 - 5) * 60 * 1000;

function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}

// Mesma regra de wa_segmento_membros (SQL), mas calculada aqui porque a rotina usa a chave de serviço
// (não tem auth.uid(), então não pode chamar a função gerente-only direto).
async function membrosDoSegmento(db: any, segmentoId: number): Promise<string[]> {
  const { data: s } = await db.from("wa_segmentos").select("*").eq("id", segmentoId).maybeSingle();
  if (!s) return [];
  const { data: peds } = await db.from("wa_pedidos").select("telefone,criado_em,total,itens").eq("status", "enviado").not("telefone", "is", null).limit(20000);
  const porTelefone = new Map<string, { ultima: number; total: number; soma: number }>();
  for (const p of (peds ?? [])) {
    if (s.produto_palavra) {
      const bate = ((p.itens ?? []) as any[]).some((i) => String(i.t ?? "").toLowerCase().includes(String(s.produto_palavra).toLowerCase()));
      if (!bate) continue;
    }
    const t = Date.parse(p.criado_em);
    const cur = porTelefone.get(p.telefone) ?? { ultima: 0, total: 0, soma: 0 };
    cur.ultima = Math.max(cur.ultima, t); cur.total += 1; cur.soma += Number(p.total) || 0;
    porTelefone.set(p.telefone, cur);
  }
  const hoje = Date.now();
  const out: string[] = [];
  for (const [tel, v] of porTelefone) {
    const dias = Math.floor((hoje - v.ultima) / 86400000);
    const media = v.soma / v.total;
    if (s.dias_sem_comprar_min != null && dias < s.dias_sem_comprar_min) continue;
    if (s.dias_sem_comprar_max != null && dias > s.dias_sem_comprar_max) continue;
    if (s.ticket_min != null && media < Number(s.ticket_min)) continue;
    if (s.ticket_max != null && media > Number(s.ticket_max)) continue;
    out.push(tel);
  }
  return out;
}

export async function enviarCampanhasAprovadas(db: any, waToken: string, chamar: typeof fetch = fetch, agora = Date.now()): Promise<{ processada?: number; enviados: number; falhas: number; fora_da_janela: number; motivo?: string }> {
  const { data: camp } = await db.from("wa_campanhas").select("*").in("status", ["aprovada", "enviando"]).order("decidida_em", { ascending: true }).limit(1).maybeSingle();
  if (!camp) return { enviados: 0, falhas: 0, fora_da_janela: 0, motivo: "nada_aprovado" };

  if (camp.status === "aprovada") {
    const membros = camp.segmento_id ? await membrosDoSegmento(db, camp.segmento_id) : [];
    if (!membros.length) {
      await db.from("wa_campanhas").update({ status: "concluida", total: 0 }).eq("id", camp.id);
      return { processada: camp.id, enviados: 0, falhas: 0, fora_da_janela: 0, motivo: "sem_destinatarios" };
    }
    await db.from("wa_campanha_envios").upsert(membros.map((telefone) => ({ campanha_id: camp.id, telefone, status: "pendente" })), { onConflict: "campanha_id,telefone", ignoreDuplicates: true });
    await db.from("wa_campanhas").update({ status: "enviando", total: membros.length }).eq("id", camp.id);
  }

  const { data: cfg } = await db.from("wa_config").select("valor").eq("chave", "campanha_template_nome").maybeSingle();
  const templateNome = String(cfg?.valor ?? "").trim();

  const { data: pendentes } = await db.from("wa_campanha_envios").select("telefone").eq("campanha_id", camp.id).eq("status", "pendente").limit(LOTE);
  const telefones = (pendentes ?? []).map((e: any) => e.telefone as string);
  const { data: contatos } = telefones.length ? await db.from("wa_contatos").select("id,telefone").in("telefone", telefones) : { data: [] };
  const idPorTelefone = new Map((contatos ?? []).map((c: any) => [c.telefone, c.id]));
  let enviados = 0, falhas = 0, foraJanela = 0;
  for (const tel of telefones) {
    const contatoId = idPorTelefone.get(tel);
    const { data: conv } = contatoId
      ? await db.from("wa_conversas").select("numero_id,ultima_msg_cliente_em").eq("contato_id", contatoId).order("ultima_msg_em", { ascending: false }).limit(1).maybeSingle()
      : { data: null };
    const numeroId = conv?.numero_id;
    const dentroDaJanela = conv?.ultima_msg_cliente_em && agora - Date.parse(conv.ultima_msg_cliente_em) < JANELA_24H_MS;
    if (!numeroId || (!dentroDaJanela && !templateNome)) {
      await db.from("wa_campanha_envios").update({ status: "fora_da_janela" }).eq("campanha_id", camp.id).eq("telefone", tel);
      foraJanela++; continue;
    }
    if (!waToken) { await db.from("wa_campanha_envios").update({ status: "falha", erro: "sem_token" }).eq("campanha_id", camp.id).eq("telefone", tel); falhas++; continue; }
    const payload = dentroDaJanela
      ? (camp.imagem_url
          ? { messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "image", image: { link: camp.imagem_url, caption: String(camp.mensagem).slice(0, 1024) } }
          : { messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "text", text: { body: String(camp.mensagem).slice(0, 4096) } })
      : { messaging_product: "whatsapp", to: numeroParaEnvio(tel), type: "template", template: { name: templateNome, language: { code: "pt_BR" } } };
    try {
      const r = await chamar(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { await db.from("wa_campanha_envios").update({ status: "falha", erro: JSON.stringify(j).slice(0, 300) }).eq("campanha_id", camp.id).eq("telefone", tel); falhas++; continue; }
      await db.from("wa_campanha_envios").update({ status: "enviado", enviado_em: new Date(agora).toISOString() }).eq("campanha_id", camp.id).eq("telefone", tel);
      enviados++;
    } catch (e) {
      await db.from("wa_campanha_envios").update({ status: "falha", erro: String((e as Error)?.message ?? e).slice(0, 300) }).eq("campanha_id", camp.id).eq("telefone", tel);
      falhas++;
    }
  }
  const { count: restam } = await db.from("wa_campanha_envios").select("telefone", { count: "exact", head: true }).eq("campanha_id", camp.id).eq("status", "pendente");
  const { data: somas } = await db.from("wa_campanha_envios").select("status").eq("campanha_id", camp.id);
  const totais = { enviado: 0, falha: 0, fora_da_janela: 0 };
  for (const s of (somas ?? [])) if (s.status in totais) (totais as any)[s.status]++;
  await db.from("wa_campanhas").update({ enviados: totais.enviado, falhas: totais.falha, fora_da_janela: totais.fora_da_janela, ...(!restam ? { status: "concluida" } : {}) }).eq("id", camp.id);
  return { processada: camp.id, enviados, falhas, fora_da_janela: foraJanela };
}
