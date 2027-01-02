// Avisos automáticos ao cliente sobre o pedido (enviados pelo robô de pedidos através da função wa-sync-produtos).
// Cada aviso é "reservado" no banco antes do envio (avisou_*_em), então nunca sai duas vezes.
import { rastreiaCliente, textoRastreio } from "../_shared/rastreio.ts";
export const TEXTOS: Record<string, string> = {
  pedido_separacao: "✅ Seu pedido foi enviado para o setor de separação! Assim que o cupom for finalizado no caixa, avisamos por aqui. 💚",
  pedido_saiu_entrega: "🛵 Seu pedido já foi finalizado e está com o entregador, saindo para a entrega! Obrigado por comprar na Farmanutri. 💚",
  vip_convite: "🎟️ Quer receber as *ofertas diárias* da Farmanutri em primeira mão? Temos um *Grupo VIP* no WhatsApp só com promoções. É só tocar em *Quero entrar* que eu envio o link. 💚",
  pedido_pronto_retirada: "✅ Seu pedido foi finalizado e está pronto para retirada na loja. Obrigado por comprar na Farmanutri. 💚",
};
const JANELA_MS = (24 * 60 - 5) * 60 * 1000; // o WhatsApp só aceita texto livre até 24 h depois da última mensagem do cliente

export function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}

export async function textoDoAviso(db: any, chave: string): Promise<string> {
  const { data } = await db.from("wa_textos").select("texto").eq("chave", chave).maybeSingle();
  return (data?.texto as string | undefined) || TEXTOS[chave];
}

export async function enviarAviso(db: any, pedidoId: number, tipo: "separacao" | "saida", waToken: string, chamar: typeof fetch = fetch): Promise<{ ok: boolean; motivo?: string }> {
  const col = tipo === "separacao" ? "avisou_separacao_em" : "avisou_saida_em";
  const { data: ped } = await db.from("wa_pedidos").select("id,conversa_id,entrega").eq("id", pedidoId).maybeSingle();
  if (!ped) return { ok: false, motivo: "pedido_nao_encontrado" };
  const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)").eq("id", ped.conversa_id).maybeSingle();
  const telefone = conv?.wa_contatos?.telefone as string | undefined;
  if (!conv || !telefone) return { ok: false, motivo: "conversa_nao_encontrada" };

  const agora = new Date().toISOString();
  const { data: pegou } = await db.from("wa_pedidos").update({ [col]: agora }).eq("id", pedidoId).is(col, null).select("id");
  if (!pegou?.length) return { ok: false, motivo: "ja_avisado" };
  const falhou = async (motivo: string) => { await db.from("wa_pedidos").update({ aviso_erro: `${tipo}: ${motivo}`.slice(0, 200) }).eq("id", pedidoId); return { ok: false, motivo }; };

  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return falhou("janela_24h");
  if (!waToken) return falhou("sem_token");
  const chave = tipo === "separacao" ? "pedido_separacao" : ped.entrega ? "pedido_saiu_entrega" : "pedido_pronto_retirada";
  // Cliente com rastreio: aqui só avisa que o pedido está pronto; o "saiu" vai com o mapa, quando o entregador sai de verdade (wa-rastreio).
  const texto = chave === "pedido_saiu_entrega" && await rastreiaCliente(db, telefone) ? await textoRastreio(db, "rastreio_pronto") : await textoDoAviso(db, chave);
  const r = await chamar(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), type: "text", text: { body: texto } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("aviso falhou", r.status, JSON.stringify(j)); return falhou(`meta_${r.status}`); }
  await db.from("wa_mensagens").insert({ conversa_id: conv.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto, status_envio: "sent" });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conv.id);
  return { ok: true };
}

// O pedido foi gravado no Automatiza: a conversa vai para a fila SEPARAÇÃO (se ainda estiver aberta) e o cliente é avisado.
export async function pedidoGravado(db: any, pedidoId: number, waToken: string, chamar: typeof fetch = fetch) {
  const { data: ped } = await db.from("wa_pedidos").select("conversa_id").eq("id", pedidoId).maybeSingle();
  if (!ped) return;
  await db.from("wa_conversas").update({ status: "fila", setor: "separacao", etapa: "encaminhada", vendedor_id: null, ultima_msg_em: new Date().toISOString() })
    .eq("id", ped.conversa_id).neq("status", "fechada");
  const r = await enviarAviso(db, pedidoId, "separacao", waToken, chamar);
  // Logo depois do aviso, a figurinha animada de agradecimento (só sai junto com o aviso, então nunca repete).
  if (r?.ok) { try { await enviarFigurinhaObrigado(db, pedidoId, waToken, chamar); } catch (e) { console.error("figurinha de obrigado", String(e)); } }
  if (r?.ok) { try { await convidarJogo(db, pedidoId, waToken, chamar); } catch (e) { console.error("convite do jogo", String(e)); } }
  return r;
}

export const FIGURINHA_OBRIGADO = "https://drogariafarmanutri.github.io/app-metas/atendimento/figurinhas/obrigado.webp";

// Figurinha "Obrigado" da Farmanutri, enviada ao cliente depois que o pedido é gravado no Automatiza. Falha aqui nunca afeta o pedido.
export async function enviarFigurinhaObrigado(db: any, pedidoId: number, waToken: string, chamar: typeof fetch = fetch): Promise<{ ok: boolean; motivo?: string }> {
  if (!waToken) return { ok: false, motivo: "sem_token" };
  const { data: ped } = await db.from("wa_pedidos").select("conversa_id").eq("id", pedidoId).maybeSingle();
  if (!ped) return { ok: false, motivo: "pedido_nao_encontrado" };
  const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,wa_contatos(telefone)").eq("id", ped.conversa_id).maybeSingle();
  const telefone = conv?.wa_contatos?.telefone as string | undefined;
  if (!conv || !telefone) return { ok: false, motivo: "conversa_nao_encontrada" };
  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return { ok: false, motivo: "janela_24h" };
  const r = await chamar(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), type: "sticker", sticker: { link: FIGURINHA_OBRIGADO } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("figurinha falhou", r.status, JSON.stringify(j)); return { ok: false, motivo: `meta_${r.status}` }; }
  await db.from("wa_mensagens").insert({ conversa_id: conv.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "sticker", texto: "🙏 [Figurinha: Obrigado]", status_envio: "sent" });
  return { ok: true };
}

// O cupom foi finalizado no caixa: avisa que saiu para entrega (ou está pronto para retirada) e encerra o atendimento.
export async function pedidoFaturado(db: any, pedidoId: number, waToken: string, chamar: typeof fetch = fetch) {
  const { data: ped } = await db.from("wa_pedidos").select("conversa_id").eq("id", pedidoId).maybeSingle();
  if (!ped) return;
  const r = await enviarAviso(db, pedidoId, "saida", waToken, chamar);
  if (r?.ok) { try { await convidarGrupoVip(db, pedidoId, waToken, chamar); } catch (e) { console.error("convite do grupo vip", String(e)); } }
  await db.from("wa_conversas").update({ status: "fechada", vendedor_id: null }).eq("id", ped.conversa_id).neq("status", "fechada");
  return r;
}

// Convite do jogo das caixas: vai depois do aviso de separação, uma vez por pedido, se houver campanha ativa com prêmios e a janela de 24 h estiver aberta.
export async function convidarJogo(db: any, pedidoId: number, waToken: string, chamar: typeof fetch = fetch): Promise<{ ok: boolean; motivo?: string }> {
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: jogo } = await db.from("wa_jogos").select("id,premios,premios_dados,pct,venda_minima,inicio,fim").eq("tipo", "pos_pedido").eq("ativo", true).lte("inicio", hoje).gte("fim", hoje).maybeSingle();
  if (!jogo || jogo.premios_dados >= jogo.premios) return { ok: false, motivo: "sem_campanha" };
  const { data: ped } = await db.from("wa_pedidos").select("id,conversa_id,telefone").eq("id", pedidoId).maybeSingle();
  if (!ped) return { ok: false, motivo: "pedido_nao_encontrado" };
  const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em").eq("id", ped.conversa_id).maybeSingle();
  if (!conv || !ped.telefone) return { ok: false, motivo: "conversa_nao_encontrada" };
  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return { ok: false, motivo: "janela_24h" };
  if (!waToken) return { ok: false, motivo: "sem_token" };
  const { data: jog, error } = await db.from("wa_jogadas").insert({ jogo_id: jogo.id, telefone: ped.telefone, conversa_id: conv.id, pedido_id: pedidoId }).select("id").single();
  if (error || !jog) return { ok: false, motivo: "ja_convidado" }; // índice único: um convite por pedido
  const texto = "🎁 Obrigado pela compra! Você ganhou uma jogada na *Caixa Surpresa* da Farmanutri.\nEscolha uma das 3 caixas: pode ter um desconto na sua próxima compra! 🍀";
  const r = await chamar(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(ped.telefone), type: "interactive", interactive: { type: "button", body: { text: texto }, action: { buttons: [1, 2, 3].map((n) => ({ type: "reply", reply: { id: `jogo:${jog.id}:${n}`, title: `📦 Caixa ${n}` } })) } } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("convite do jogo falhou", r.status, JSON.stringify(j)); await db.from("wa_jogadas").delete().eq("id", jog.id); return { ok: false, motivo: `meta_${r.status}` }; }
  await db.from("wa_mensagens").insert({ conversa_id: conv.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: texto + "\n\n▫ Botões: 📦 Caixa 1 · 📦 Caixa 2 · 📦 Caixa 3", status_envio: "sent" });
  return { ok: true };
}

// Convite para o grupo VIP de ofertas: vai logo depois do aviso de saída/retirada, uma vez por pedido, só para quem ainda não entrou e recusou menos que o limite.
export async function convidarGrupoVip(db: any, pedidoId: number, waToken: string, chamar: typeof fetch = fetch): Promise<{ ok: boolean; motivo?: string }> {
  const { data: cfgs } = await db.from("wa_config").select("chave,valor").in("chave", ["grupo_vip_ativo", "grupo_vip_link", "grupo_vip_max_recusas"]);
  const cfg: Record<string, string> = Object.fromEntries((cfgs ?? []).map((c: any) => [c.chave, String(c.valor ?? "")]));
  if (cfg.grupo_vip_ativo === "nao" || !/^https:\/\/\S+$/.test(cfg.grupo_vip_link ?? "")) return { ok: false, motivo: "desligado" };
  const { data: ped } = await db.from("wa_pedidos").select("id,conversa_id").eq("id", pedidoId).maybeSingle();
  if (!ped) return { ok: false, motivo: "pedido_nao_encontrado" };
  const { data: conv } = await db.from("wa_conversas").select("id,numero_id,ultima_msg_cliente_em,contato_id,wa_contatos(id,telefone,grupo_vip_entrou_em,grupo_vip_recusas)").eq("id", ped.conversa_id).maybeSingle();
  const ct = conv?.wa_contatos;
  if (!conv || !ct?.telefone) return { ok: false, motivo: "conversa_nao_encontrada" };
  if (ct.grupo_vip_entrou_em) return { ok: false, motivo: "ja_entrou" };
  if ((ct.grupo_vip_recusas ?? 0) >= (Number(cfg.grupo_vip_max_recusas) || 3)) return { ok: false, motivo: "recusou_demais" };
  if (!conv.ultima_msg_cliente_em || Date.now() - Date.parse(conv.ultima_msg_cliente_em) > JANELA_MS) return { ok: false, motivo: "janela_24h" };
  if (!waToken) return { ok: false, motivo: "sem_token" };
  const { data: pegou } = await db.from("wa_pedidos").update({ convidou_vip_em: new Date().toISOString() }).eq("id", pedidoId).is("convidou_vip_em", null).select("id");
  if (!pegou?.length) return { ok: false, motivo: "ja_convidado" };
  const texto = await textoDoAviso(db, "vip_convite");
  const r = await chamar(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(ct.telefone), type: "interactive", interactive: { type: "button", body: { text: texto.slice(0, 1024) },
      action: { buttons: [{ type: "reply", reply: { id: "vip:sim", title: "✅ Quero entrar" } }, { type: "reply", reply: { id: "vip:nao", title: "Agora não" } }] } } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("convite vip falhou", r.status, JSON.stringify(j).slice(0, 200)); await db.from("wa_pedidos").update({ convidou_vip_em: null }).eq("id", pedidoId); return { ok: false, motivo: `meta_${r.status}` }; }
  await db.from("wa_mensagens").insert({ conversa_id: conv.id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: texto + "\n\n▫ Botões: ✅ Quero entrar · Agora não", status_envio: "sent" });
  return { ok: true };
}
