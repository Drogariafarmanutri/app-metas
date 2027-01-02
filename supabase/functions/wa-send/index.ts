// Ações do atendente sobre as conversas do WhatsApp. Só vendedores logados no Supabase podem chamar.
// Segredo: WA_TOKEN (token permanente da Meta).
// Corpo: { conversa_id, acao: "assumir" | "assumir_robo" | "devolver" | "finalizar" }  ou  { conversa_id, texto } (envia; exige ser o atendente)
//   Atalho de encarte (só gerente): { acao: "atalho_imagem", atalho, base64, mime, ordem } | "atalho_salvar" (atalho, texto, imagens[], setores[], valida_ate) | "atalho_apagar" (atalho).
//   Enviar atalho com imagens: { conversa_id, texto, imagens: ["pasta/arquivo.jpg", ...], produtos: [códigos] (lista "Escolher produtos" para o cliente pôr no pedido) }
//   IA: { conversa_id, acao: "ia_sugerir" } devolve { texto } com uma resposta sugerida (exige ser o atendente da conversa)
//   IA (foto): { conversa_id, acao: "ia_receita", mensagem_id } lê uma foto que o cliente mandou (receita, caixa de remédio) e devolve { texto } com nome + princípio ativo identificados (exige ser o atendente da conversa)
//   Transferir: { conversa_id, acao: "transferir", para: <auth user id do atendente>, obs? } (o atendente da conversa ou o gerente) · Cancelar: { conversa_id, acao: "cancelar", motivo, obs? } (idem; a conversa fecha com o motivo)
//   Reabrir (só gerente): { conversa_id, acao: "reabrir", para: <auth user id do atendente>, obs? } — conversa finalizada/cancelada volta a ficar ativa, já com o atendente escolhido.
//   Figurinha animada: { conversa_id, acao: "figurinha", nome: "obrigado" } (o atendente da conversa; janela de 24 h)
//   Foto avulsa (do celular/computador do atendente) pro cliente: { conversa_id, acao: "anexo_enviar", mime, base64, texto? (legenda) } (o atendente da conversa; janela de 24 h; máx. 5 MB, jpeg/png/webp)
//   Foto de produto (qualquer atendente, sem precisar de conversa aberta): { acao: "produto_foto_upload", produto_id, mime: "image/jpeg", base64 } — vira a foto oficial do produto no bucket wa-produtos.
//   Lista de atendentes (nomes e quem pode receber transferência): { acao: "atendentes" }
//   Presença (batimento, pra saber quem está online): { acao: "presenca" }
//   Recado interno (só gerente; não é WhatsApp): { acao: "recado_enviar", texto, para: <auth user id> | null (null = todos),
//     conversa_id: <uuid> | null (opcional, prende o recado a um atendimento específico) }
//   Pedido: { conversa_id, pedido_id, acao: "pedido_salvar" | "pedido_liberar" | "pedido_pix" (cobra por Pix o valor final) | "pedido_pix_verificar" | "pedido_pix_cancelar" | "pedido_reabrir" | "pedido_adicionar" (produto_id, qtd, loja: loja que fatura o item; preco_final: o atendente pode subir o preço de tabela antes de enviar ao cliente, nunca descer; põe o produto no pedido em revisão ou abre um novo) | "pedido_cancelar", dados: {...} } (exige ser o atendente da conversa)
//   Item de outra loja: { acao: "transferencia_resolver", id, como: "faturada" (já está no cupom) | "cancelada" (não vai mais) }
//   Entrega concluída (painel de logística; cargo entregador ou gerente, não precisa ser o atendente): { acao: "pedido_entregar", pedido_id }
import "../_shared/simulacao.ts";
import "../_shared/pagina.ts"; // com a página do cliente aberta, o envio vai para ela
import { createClient } from "npm:@supabase/supabase-js@2";
import { aplicarCupomNoPedido, devolverCupom, type Item } from "./cupom.ts";
import { sugerirResposta, analisarReceita } from "./ia.ts";

const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
// O painel do Farmanutri TV (rede local da loja) também cria atalhos de encarte e precisa passar pelo CORS.
const PAINEL_TV = "http://192.168.10.25:8080";
const ALLOWED = [...new Set([...(Deno.env.get("ALLOWED_ORIGINS") ?? "https://drogariafarmanutri.github.io").split(",").map((s) => s.trim()), PAINEL_TV])];
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Brasil: o WhatsApp entrega o número do cliente sem o 9º dígito (55 + DDD + 8 dígitos), mas a Meta
// só aceita enviar para o formato com 9 (55 + DDD + 9 + 8 dígitos). Celulares começam com 6 a 9.
function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}


// Mensagem de boas-vindas quando o atendente assume: apresenta o vendedor pelo nome. Só dentro da janela de 24 h, uma vez por atendente em cada conversa,
// e não na fila de SEPARAÇÃO (o cliente já fez o pedido). Uma falha aqui nunca impede de assumir.
async function boasVindas(conversaId: string, conv: any, telefone: string, eu: string) {
  if (!WA_TOKEN || !telefone) return;
  const ult = conv.ultima_msg_cliente_em ? new Date(conv.ultima_msg_cliente_em).getTime() : 0;
  if (Date.now() - ult > 24 * 3600 * 1000) return;
  const { data: c2 } = await db.from("wa_conversas").select("setor").eq("id", conversaId).maybeSingle();
  if (c2?.setor === "separacao") return;
  const { data: v } = await db.from("vendedores").select("nome").eq("user_id", eu).maybeSingle();
  const nome = String(v?.nome ?? "").trim().split(/\s+/)[0];
  if (!nome) return;
  const bonito = nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase();
  const texto = `Olá! Aqui é o(a) ${bonito}, da Farmanutri. 😊 Vou te atender a partir de agora. Como posso ajudar?`;
  const { data: jaFoi } = await db.from("wa_mensagens").select("id").eq("conversa_id", conversaId).eq("vendedor_id", eu).eq("texto", texto).limit(1);
  if (jaFoi?.length) return;
  const r = await fetch(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${WA_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), type: "text", text: { body: texto } }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("boas-vindas falhou", r.status, JSON.stringify(j)); return; }
  await db.from("wa_mensagens").insert({ conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: eu, tipo: "text", texto, status_envio: "sent" });
}

// ---- gerente, lista de atendentes, transferência e cancelamento
async function ehGerente(eu: string): Promise<boolean> {
  const { data: g } = await db.from("vendedores").select("gestor, bloqueado").eq("user_id", eu).maybeSingle();
  return g?.gestor === true && !g.bloqueado;
}
// Cargo ENTREGADOR (atividade 1 do Automatiza, enviada pelo sincronizador do app de metas): só usa o painel de logística.
// Se a coluna ainda não existir no banco, a consulta volta vazia e ninguém é tratado como entregador.
async function soEntregador(eu: string): Promise<boolean> {
  const { data: v } = await db.from("vendedores").select("gestor, entregador").eq("user_id", eu).maybeSingle();
  return v?.entregador === true && v?.gestor !== true;
}
const ONLINE_JANELA_MS = 3 * 60 * 1000; // mesma janela de "online" usada na reatribuição automática
async function listaAtendentes(): Promise<{ user_id: string; codigo: number | null; nome: string; online: boolean }[]> {
  const { data } = await db.from("vendedores").select("user_id, codigo, nome, ativo, bloqueado, visto_em").not("user_id", "is", null).limit(500);
  const { data: ent } = await db.from("vendedores").select("user_id, gestor").eq("entregador", true).not("user_id", "is", null); // entregador não atende
  const entregadores = new Set((ent ?? []).filter((v: any) => v.gestor !== true).map((v: any) => v.user_id));
  const agora = Date.now();
  return (data ?? []).filter((v: any) => v.ativo !== false && !v.bloqueado && v.user_id && !entregadores.has(v.user_id))
    .map((v: any) => ({ user_id: v.user_id, codigo: v.codigo ?? null, nome: String(v.nome ?? ""), online: !!v.visto_em && agora - Date.parse(v.visto_em) <= ONLINE_JANELA_MS }))
    .sort((a, b) => (Number(b.online) - Number(a.online)) || a.nome.localeCompare(b.nome, "pt-BR"));
}
const ABERTAS = ["bot", "fila", "atendendo"];
async function acaoTransferir(conv: any, conversaId: string, eu: string, para: string, obs: string): Promise<{ status: number; corpo: unknown }> {
  const dono = conv.status === "atendendo" && conv.vendedor_id === eu;
  if (!dono && !(await ehGerente(eu))) return { status: 403, corpo: { error: "nao_e_sua" } };
  if (!ABERTAS.includes(conv.status)) return { status: 409, corpo: { error: "conversa_encerrada" } };
  if (!para || para === conv.vendedor_id) return { status: 409, corpo: { error: "mesmo_atendente" } };
  if (!(await listaAtendentes()).some((a) => a.user_id === para)) return { status: 400, corpo: { error: "atendente_invalido" } };
  const agora = new Date().toISOString();
  // A conversa passa direto para o outro atendente. Se ainda estava com o robô, segue a regra do "assumir do robô" (Televendas).
  const upd: Record<string, unknown> = { status: "atendendo", vendedor_id: para, ultima_msg_em: agora, ...(conv.status === "bot" ? { setor: "televendas", etapa: "encaminhada" } : {}) };
  let q = db.from("wa_conversas").update(upd).eq("id", conversaId).eq("status", conv.status);   // o filtro evita transferir duas vezes ao mesmo tempo
  q = conv.vendedor_id ? q.eq("vendedor_id", conv.vendedor_id) : q.is("vendedor_id", null);
  const { data: l } = await q.select("id");
  if (!l?.length) return { status: 409, corpo: { error: "conversa_mudou" } };
  await db.from("wa_transferencias").insert({ conversa_id: conversaId, de_vendedor: conv.vendedor_id ?? null, para_vendedor: para, por: eu, obs: obs || null });
  return { status: 200, corpo: { ok: true } };
}
// Reabrir (só gerente): conversa finalizada ou cancelada volta a ficar ativa, já direto com o atendente escolhido.
async function acaoReabrir(conv: any, conversaId: string, eu: string, para: string, obs: string): Promise<{ status: number; corpo: unknown }> {
  if (!(await ehGerente(eu))) return { status: 403, corpo: { error: "so_gerente" } };
  if (conv.status !== "fechada") return { status: 409, corpo: { error: "conversa_nao_esta_fechada" } };
  if (!para) return { status: 409, corpo: { error: "escolha_um_atendente" } };
  if (!(await listaAtendentes()).some((a) => a.user_id === para)) return { status: 400, corpo: { error: "atendente_invalido" } };
  const agora = new Date().toISOString();
  const upd = {
    status: "atendendo", vendedor_id: para, ultima_msg_em: agora,
    cancelada_motivo: null, cancelada_obs: null, cancelada_por: null, cancelada_em: null,
  };
  const { data: l } = await db.from("wa_conversas").update(upd).eq("id", conversaId).eq("status", "fechada").select("id");
  if (!l?.length) return { status: 409, corpo: { error: "conversa_mudou" } };
  await db.from("wa_transferencias").insert({ conversa_id: conversaId, de_vendedor: conv.vendedor_id ?? null, para_vendedor: para, por: eu, obs: `Conversa reaberta pelo gerente.${obs ? ` ${obs}` : ""}` });
  return { status: 200, corpo: { ok: true } };
}
async function acaoCancelar(conv: any, conversaId: string, eu: string, motivo: string, obs: string): Promise<{ status: number; corpo: unknown }> {
  const dono = conv.status === "atendendo" && conv.vendedor_id === eu;
  if (!dono && !(await ehGerente(eu))) return { status: 403, corpo: { error: "nao_e_sua" } };
  if (!ABERTAS.includes(conv.status)) return { status: 409, corpo: { error: "conversa_encerrada" } };
  const { data: m } = await db.from("wa_motivos_cancelamento").select("nome, requer_obs").eq("nome", motivo).eq("ativo", true).maybeSingle();
  if (!m) return { status: 400, corpo: { error: "motivo_invalido" } };
  if (m.requer_obs && obs.length < 3) return { status: 400, corpo: { error: "motivo_pede_obs" } };
  // Pedido já liberado ou gravado no Automatiza não se cancela por aqui (use Finalizar).
  const { data: andamento } = await db.from("wa_pedidos").select("id").eq("conversa_id", conversaId).in("status", ["liberado", "enviando", "enviado"]).limit(1);
  if (andamento?.length) return { status: 409, corpo: { error: "pedido_em_andamento" } };
  const agora = new Date().toISOString();
  const { data: l } = await db.from("wa_conversas").update({ status: "fechada", cancelada_motivo: m.nome, cancelada_obs: obs || null, cancelada_por: eu, cancelada_em: agora }).eq("id", conversaId).eq("status", conv.status).select("id");
  if (!l?.length) return { status: 409, corpo: { error: "conversa_mudou" } };
  const { data: rasc } = await db.from("wa_pedidos").select("id").eq("conversa_id", conversaId).in("status", ["aguardando", "erro"]);
  await db.from("wa_pedidos").update({ status: "cancelado", atualizado_em: agora }).eq("conversa_id", conversaId).in("status", ["aguardando", "erro"]);   // rascunho de pedido some junto
  await devolverCupom(db, (rasc ?? []).map((x: any) => x.id));
  return { status: 200, corpo: { ok: true } };
}

// ---- pedido (revisão do atendente antes de ir para o Automatiza)
const FORMAS = ["PIX", "CARTAO", "DINHEIRO"];
const txt = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const dig = (v: unknown, n: number) => String(v ?? "").replace(/\D/g, "").slice(0, n);
const cents = (v: number) => Math.round(v * 100);
// O atendente pôs um produto da busca no pedido: usa o pedido em revisão da conversa ou abre um novo (mesmas regras de preço do robô).
async function adicionarProduto(conversaId: string, produtoId: number, qtd: number, contato: { telefone?: string; nome?: string | null }, lojaEscolhida?: number, precoFinal?: number): Promise<{ status: number; corpo: unknown }> {
  if (!Number.isInteger(produtoId) || produtoId < 1) return { status: 400, corpo: { error: "produto_nao_encontrado" } };
  const q = Math.min(99, Math.max(1, Math.floor(Number(qtd) || 1)));
  const { data: linhas } = await db.from("wa_produtos").select("product_id,shop_id,titulo,preco,preco_promo,estoque,receita").eq("product_id", produtoId);
  if (!linhas?.length) return { status: 404, corpo: { error: "produto_nao_encontrado" } };
  const ref = linhas.find((l: any) => l.shop_id === 1) ?? linhas[0];
  const promo = ref.preco_promo != null && ref.preco != null && ref.preco_promo > 0 && ref.preco_promo < ref.preco ? Number(ref.preco_promo) : null;
  let preco = promo ?? (ref.preco != null && ref.preco > 0 ? Number(ref.preco) : null);
  if (preco == null) return { status: 409, corpo: { error: "produto_sem_preco" } };
  // O atendente pode subir o preço final antes de enviar ao cliente (nunca descer: a validação é sempre contra o preço de tabela).
  if (precoFinal != null && Number.isFinite(Number(precoFinal)) && Number(precoFinal) > preco) preco = Math.round(Number(precoFinal) * 100) / 100;
  if (linhas.reduce((a: number, l: any) => a + Math.max(0, Number(l.estoque) || 0), 0) <= 0) return { status: 409, corpo: { error: "produto_sem_estoque" } };
  // Loja que vai faturar o item: a escolhida pelo atendente (precisa ter estoque); senão a matriz, se tiver estoque; senão a de maior estoque.
  const est = (l: any) => Math.max(0, Number(l.estoque) || 0);
  const escolhida = linhas.find((l: any) => l.shop_id === lojaEscolhida && est(l) > 0);
  const faturar = escolhida ?? linhas.find((l: any) => l.shop_id === 1 && est(l) > 0) ?? [...linhas].sort((a: any, b: any) => est(b) - est(a))[0];
  const novo = { id: produtoId, t: String(ref.titulo), p: preco, pt: ref.preco != null ? Number(ref.preco) : preco, q, r: !!ref.receita, l: Number(faturar.shop_id) };
  const soma = (itens: any[], frete: number | null) => (itens.reduce((a, i) => a + cents(i.p) * i.q, 0) + cents(frete ?? 0)) / 100;

  const { data: aberto } = await db.from("wa_pedidos").select("id,itens,frete").eq("conversa_id", conversaId).in("status", ["aguardando", "erro"]).order("id", { ascending: false }).limit(1);
  const ped = aberto?.[0];
  const agora = new Date().toISOString();
  if (!ped) {
    // Cliente que volta: traz do último pedido o endereço, o CPF e o nome já conferidos (o atendente confirma com o cliente antes de liberar).
    let ant: any = null;
    if (contato.telefone) {
      const { data: h } = await db.from("wa_pedidos").select("nome,cpf,rua,numero,bairro,cep,cidade,uf,complemento,referencia,endereco_texto").eq("telefone", contato.telefone).eq("entrega", true).neq("status", "cancelado").order("id", { ascending: false }).limit(5);
      ant = (h ?? []).find((x: any) => x.rua || x.endereco_texto) ?? null;
    }
    const herdado = ant ? { rua: ant.rua, numero: ant.numero, bairro: ant.bairro, cep: ant.cep, cidade: ant.cidade, uf: ant.uf, complemento: ant.complemento, referencia: ant.referencia, endereco_texto: ant.endereco_texto, cpf: ant.cpf } : {};
    const { data: criado, error } = await db.from("wa_pedidos").insert({ conversa_id: conversaId, entrega: true, ...herdado, nome: ant?.nome ?? contato.nome ?? null, telefone: contato.telefone ?? null, itens: [novo], total: soma([novo], null) }).select("id").single();
    return error || !criado ? { status: 500, corpo: { error: "erro_interno" } } : { status: 200, corpo: { ok: true, pedido_id: criado.id } };
  }
  const itens = ((ped.itens ?? []) as any[]).map((i) => ({ ...i }));
  const ex = itens.find((i) => i.id === produtoId);
  if (ex) { ex.q = Math.min(99, ex.q + q); if (escolhida) ex.l = novo.l; }
  else { if (itens.length >= 30) return { status: 409, corpo: { error: "limite_itens" } }; itens.push(novo); }
  const { data: l } = await db.from("wa_pedidos").update({ itens, total: soma(itens, ped.frete != null ? Number(ped.frete) : null), atualizado_em: agora }).eq("id", ped.id).in("status", ["aguardando", "erro"]).select("id");
  return l?.length ? { status: 200, corpo: { ok: true, pedido_id: ped.id } } : { status: 409, corpo: { error: "pedido_ja_enviado" } };
}

async function acaoPedido(acao: string, conversaId: string, pedidoId: number, d: any, eu: string): Promise<{ status: number; corpo: unknown }> {
  const falta = (campo: string) => ({ status: 400, corpo: { error: "pedido_incompleto", detalhe: campo } });
  const { data: ped } = await db.from("wa_pedidos").select("*").eq("id", pedidoId).eq("conversa_id", conversaId).maybeSingle();
  if (!ped) return { status: 404, corpo: { error: "pedido_nao_encontrado" } };
  const agora = new Date().toISOString();

  if (acao === "pedido_pix_verificar") {
    const { verificarPedidoPix } = await import("../_shared/pixpedido.ts");
    return { status: 200, corpo: { ok: true, ...(await verificarPedidoPix(db, pedidoId, WA_TOKEN)) } };
  }
  if (acao === "pedido_pix_cancelar") {
    const { cancelarPixDoPedido } = await import("../_shared/pixpedido.ts");
    const r = await cancelarPixDoPedido(db, ped, WA_TOKEN);
    return r === "paga" ? { status: 409, corpo: { error: "pix_pago" } } : r === "erro" ? { status: 502, corpo: { error: "sicoob_recusou" } } : { status: 200, corpo: { ok: true } };
  }
  if ((acao === "pedido_cancelar" || acao === "pedido_reabrir") && ped.pix_status === "paga") return { status: 409, corpo: { error: "pix_pago" } };
  if (acao === "pedido_cancelar" && ped.pix_status === "ativa") {
    // Cobrança aberta: fecha antes (se o cliente já pagou, o pedido segue e não pode ser cancelado).
    const { cancelarPixDoPedido } = await import("../_shared/pixpedido.ts");
    const r = await cancelarPixDoPedido(db, ped, WA_TOKEN);
    if (r === "paga") return { status: 409, corpo: { error: "pix_pago" } };
    if (r === "erro") return { status: 502, corpo: { error: "sicoob_recusou" } };
  }
  if (acao === "pedido_cancelar") {
    const { data: l } = await db.from("wa_pedidos").update({ status: "cancelado", atualizado_em: agora }).eq("id", pedidoId).in("status", ["aguardando", "erro", "liberado"]).select("id");
    if (l?.length) await devolverCupom(db, [pedidoId]);
    return l?.length ? { status: 200, corpo: { ok: true } } : { status: 409, corpo: { error: "pedido_ja_enviado" } };
  }
  if (acao === "pedido_reabrir") {
    // Desfaz a liberação enquanto o robô ainda não pegou o pedido (o filtro por status decide a corrida).
    const { data: l } = await db.from("wa_pedidos").update({ status: "aguardando", liberado_por: null, atualizado_em: agora }).eq("id", pedidoId).eq("status", "liberado").select("id");
    return l?.length ? { status: 200, corpo: { ok: true } } : { status: 409, corpo: { error: "pedido_ja_enviado" } };
  }
  if (acao !== "pedido_salvar" && acao !== "pedido_liberar" && acao !== "pedido_pix") return { status: 400, corpo: { error: "acao_invalida" } };
  if (ped.status !== "aguardando" && ped.status !== "erro") return { status: 409, corpo: { error: "pedido_ja_enviado" } };
  if (ped.pix_status === "ativa") return { status: 409, corpo: { error: "pix_em_andamento" } }; // cancele a cobrança antes de mexer no pedido

  // Quantidades: o atendente só muda quantidade ou tira item; o preço continua o que o cliente viu.
  const q = new Map<number, number>((Array.isArray(d.itens) ? d.itens : []).map((i: any) => [Number(i.id), Math.max(0, Math.min(99, Math.trunc(Number(i.q) || 0)))]));
  const itens = (ped.itens as any[]).map((i) => ({ ...i, q: q.has(i.id) ? q.get(i.id)! : i.q })).filter((i) => i.q > 0);
  const entrega = !!d.entrega;
  const frete = entrega ? (d.frete === "" || d.frete == null ? null : Math.round(Number(d.frete) * 100) / 100) : 0;
  if (frete != null && (!Number.isFinite(frete) || frete < 0 || frete > 99)) return falta("frete");
  const pagamento = FORMAS.includes(d.pagamento) ? d.pagamento : null;
  const troco = pagamento === "DINHEIRO" && Number(d.troco_para) > 0 ? Math.round(Number(d.troco_para) * 100) / 100 : null;
  const vend = Number(d.vendedor_id);
  const campos = {
    entrega, itens, frete, pagamento, troco_para: troco, vendedor_id: Number.isInteger(vend) && vend > 0 ? vend : null,
    nome: txt(d.nome, 100), cpf: dig(d.cpf, 14), cep: dig(d.cep, 8), rua: txt(d.rua, 200), numero: txt(d.numero, 20), bairro: txt(d.bairro, 100),
    cidade: txt(d.cidade, 100) || "Montes Claros", uf: (txt(d.uf, 2) || "MG").toUpperCase(), complemento: txt(d.complemento, 100), referencia: txt(d.referencia, 200),
    total: itens.reduce((a, i) => a + cents(i.p) * i.q, 0) / 100 + (frete ?? 0),
    atualizado_em: agora,
  };
  if (acao === "pedido_liberar" || acao === "pedido_pix") {
    if (!itens.length) return falta("itens");
    if (!pagamento) return falta("pagamento");
    if (!campos.vendedor_id) return falta("vendedor");
    const { data: v } = await db.from("wa_vendedores").select("id").eq("id", campos.vendedor_id).maybeSingle();
    if (!v) return falta("vendedor");
    if (entrega) {
      if (!campos.rua) return falta("rua"); if (!campos.numero) return falta("numero"); if (!campos.bairro) return falta("bairro");
      if (frete == null) return falta("frete");
    }
  }
  // Pix: confere antes de gastar qualquer coisa (Sicoob configurado, janela de 24 h aberta para mandar o código).
  const pixMod = acao === "pedido_pix" ? await import("../_shared/sicoob.ts") : null;
  if (acao === "pedido_pix") {
    if (pagamento !== "PIX") return { status: 400, corpo: { error: "pix_forma" } };
    if (!pixMod!.sicoobConfigurado()) return { status: 503, corpo: { error: "pix_nao_configurado" } };
    const { data: cv } = await db.from("wa_conversas").select("ultima_msg_cliente_em").eq("id", conversaId).maybeSingle();
    if (!WA_TOKEN || !cv?.ultima_msg_cliente_em || Date.now() - Date.parse(cv.ultima_msg_cliente_em) > (24 * 60 - 5) * 60 * 1000) return { status: 409, corpo: { error: "janela_24h" } };
  }
  // Cupom do jogo: aplica depois das validações (assim um erro nunca deixa o cupom preso); liberar marca como usado.
  const rc = await aplicarCupomNoPedido(db, ped.telefone ?? null, pedidoId, campos.itens as Item[], acao === "pedido_liberar");
  campos.itens = rc.itens as typeof campos.itens;
  campos.total = rc.itens.reduce((a, i) => a + cents(i.p) * i.q, 0) / 100 + (frete ?? 0);
  let pix: { txid: string; copia: string; expira: string } | null = null;
  if (acao === "pedido_pix") {
    if (!(campos.total >= 0.01)) return falta("itens");
    const { novoTxid } = await import("../_shared/pix.ts");
    const txid = novoTxid(pedidoId), exp = 900;
    try {
      const c = await pixMod!.criarCobranca({ txid, valor: campos.total, expiracaoSeg: exp, descricao: `Pedido Farmanutri #${pedidoId}` });
      pix = { txid, copia: c.copiaCola, expira: new Date(Date.now() + exp * 1000).toISOString() };
    } catch (e) { console.error("pix: criar cobrança falhou", pedidoId, (e as any)?.codigo, (e as any)?.detalhe); return { status: 502, corpo: { error: "sicoob_recusou" } }; }
  }
  const upd: Record<string, unknown> = { ...(pix ? { pix_txid: pix.txid, pix_status: "ativa", pix_valor: campos.total, pix_copia_cola: pix.copia, pix_expira_em: pix.expira, pix_pago_em: null, pix_e2e: null, pix_erro: null, pix_cobrado_por: eu, pix_aviso_expirando_em: null } : {}), ...campos, cupom_id: rc.aplicado ? rc.cupom?.id ?? null : null, cupom_desconto: rc.aplicado ? rc.desconto : null, ...(acao === "pedido_liberar" ? { status: "liberado", liberado_por: eu, erro: null } : {}) };
  const { data: l } = await db.from("wa_pedidos").update(upd).eq("id", pedidoId).in("status", ["aguardando", "erro"]).select("id");
  if (pix) {
    const fechar = async (motivo: string) => {
      try { await pixMod!.cancelarCobranca(pix!.txid); } catch (e) { console.error("pix: desfazer cobrança", String((e as Error)?.message ?? e)); }
      await db.from("wa_pedidos").update({ pix_status: "cancelada" }).eq("id", pedidoId).eq("pix_txid", pix!.txid);
      return { status: 502, corpo: { error: motivo } };
    };
    if (!l?.length) { try { await pixMod!.cancelarCobranca(pix.txid); } catch { /* a cobrança vence sozinha */ } return { status: 409, corpo: { error: "pedido_ja_enviado" } }; }
    const { enviarTextoWa, enviarPixBotao } = await import("../_shared/pixpedido.ts");
    const { TEXTOS_PIX } = await import("../_shared/pix.ts");
    // Tenta primeiro o botão nativo "Copy Pix code" (uma mensagem só, sem "toque e segure"); se não estiver configurado
    // ou a Meta recusar, cai no Pix de sempre (duas mensagens de texto).
    if (!(await enviarPixBotao(db, WA_TOKEN, conversaId, { pedido: pedidoId, total: Number(campos.total), copia: pix.copia, ate: pix.expira }, eu))) {
      if (!(await enviarTextoWa(db, WA_TOKEN, conversaId, TEXTOS_PIX.cobranca({ pedido: pedidoId, total: Number(campos.total), ate: pix.expira }), eu))) return await fechar("meta_recusou");
      if (!(await enviarTextoWa(db, WA_TOKEN, conversaId, pix.copia, eu))) return await fechar("meta_recusou");
    }
    return { status: 200, corpo: { ok: true, pix: { expira_em: pix.expira } } };
  }
  return l?.length ? { status: 200, corpo: { ok: true, cupom: rc.cupom ? { pct: Number(rc.cupom.pct), aplicado: rc.aplicado, desconto: rc.desconto, falta: rc.minimoFaltando } : null } } : { status: 409, corpo: { error: "pedido_ja_enviado" } };
}

// ---- carrinho pelo WhatsApp: botão/lista que o cliente toca para pôr o produto no pedido (o webhook trata o id "add:<código>")
const brl = (v: number) => "R$ " + v.toFixed(2).replace(".", ",");
const corte = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…");
async function linhasDeProdutos(ids: number[]): Promise<{ id: string; title: string; description: string }[]> {
  const { data } = await db.from("wa_produtos").select("product_id,titulo,preco,preco_promo,estoque").in("product_id", ids);
  const por = new Map<number, any>();
  for (const l of data ?? []) {
    const x = por.get(l.product_id) ?? { titulo: l.titulo, preco: l.preco, promo: l.preco_promo, estoque: 0 };
    x.estoque += Math.max(0, Number(l.estoque) || 0); por.set(l.product_id, x);
  }
  return ids.filter((i) => por.has(i) && por.get(i).estoque > 0 && Number(por.get(i).preco) > 0).map((i) => {
    const x = por.get(i), promo = x.promo != null && Number(x.promo) > 0 && Number(x.promo) < Number(x.preco);
    return { id: `add:${i}`, title: corte(String(x.titulo), 24), description: promo ? `${brl(Number(x.promo))} (de ${brl(Number(x.preco))})` : brl(Number(x.preco)) };
  });
}

// ---- atalhos de encarte (só gerente): imagens no bucket wa-atalhos + resposta rápida com imagens
const BUCKET_ATALHOS = "wa-atalhos";
const CAMINHO_ATALHO = /^[a-z0-9_-]{1,40}\/[A-Za-z0-9._-]{1,80}$/;
const BUCKET_ANEXOS = "wa-anexos";
const pastaDe = (nome: string) => nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "atalho";
async function acaoAtalho(c: any, eu: string): Promise<{ status: number; corpo: unknown }> {
  if (!(await ehGerente(eu))) return { status: 403, corpo: { error: "so_gerente" } };
  const atalho = txt(c.atalho, 60);
  if (!atalho) return { status: 400, corpo: { error: "atalho_invalido" } };
  const arquivos = db.storage.from(BUCKET_ATALHOS);

  if (c.acao === "atalho_imagem") {
    const mime = c.mime === "image/png" ? "image/png" : c.mime === "image/jpeg" ? "image/jpeg" : "";
    if (!mime || typeof c.base64 !== "string") return { status: 400, corpo: { error: "imagem_invalida" } };
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(c.base64), (ch) => ch.charCodeAt(0)); } catch { return { status: 400, corpo: { error: "imagem_invalida" } }; }
    if (!bytes.length || bytes.length > 1_900_000) return { status: 413, corpo: { error: "imagem_grande_demais" } };
    const caminho = `${pastaDe(atalho)}/${Date.now()}-${Math.min(99, Math.max(1, Number(c.ordem) || 1))}.${mime === "image/png" ? "png" : "jpg"}`;
    const { error } = await arquivos.upload(caminho, bytes, { contentType: mime, upsert: true });
    if (error) return { status: 502, corpo: { error: "falha_no_upload", detalhe: error.message } };
    return { status: 200, corpo: { ok: true, caminho } };
  }

  const { data: atual } = await db.from("wa_respostas_rapidas").select("imagens").eq("atalho", atalho).maybeSingle();
  const antigas: string[] = atual?.imagens ?? [];
  if (c.acao === "atalho_apagar") {
    await db.from("wa_respostas_rapidas").delete().eq("atalho", atalho);
    if (antigas.length) await arquivos.remove(antigas);
    return { status: 200, corpo: { ok: true } };
  }
  if (c.acao !== "atalho_salvar") return { status: 400, corpo: { error: "acao_invalida" } };
  const texto = txt(c.texto, 3800);
  const produtos: number[] = [...new Set((Array.isArray(c.produtos) ? c.produtos : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0 && n < 1e9))].slice(0, 10);
  const imagens: string[] = Array.isArray(c.imagens) ? c.imagens.filter((p: unknown) => typeof p === "string" && CAMINHO_ATALHO.test(p)).slice(0, 10) : [];
  if (!texto && !imagens.length) return { status: 400, corpo: { error: "atalho_vazio" } };
  const setores = (Array.isArray(c.setores) ? c.setores : []).filter((x: unknown) => x === "televendas" || x === "iqnus");
  const valida = typeof c.valida_ate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.valida_ate) ? c.valida_ate : null;
  const { error } = await db.from("wa_respostas_rapidas").upsert({ atalho, texto: texto || atalho, setores, imagens, produtos, valida_ate: valida }, { onConflict: "atalho" });
  if (error) return { status: 500, corpo: { error: "falha_ao_salvar", detalhe: error.message } };
  const sobras = antigas.filter((p) => !imagens.includes(p));
  if (sobras.length) await arquivos.remove(sobras);
  return { status: 200, corpo: { ok: true, imagens: imagens.length } };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : ALLOWED[0],
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  };
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return json(401, { error: "login_necessario" });

  const corpo = await req.json().catch(() => ({}));
  // O entregador só pode concluir entrega; todo o resto do atendimento é recusado aqui, não só escondido na tela.
  if (corpo.acao !== "pedido_entregar" && await soEntregador(u.user.id)) return json(403, { error: "sem_permissao" });
  if (typeof corpo.acao === "string" && corpo.acao.startsWith("atalho_")) {
    const r = await acaoAtalho(corpo, u.user.id);
    return json(r.status, r.corpo);
  }
  if (corpo.acao === "atendentes") return json(200, { atendentes: await listaAtendentes(), gerente: await ehGerente(u.user.id) });

  // "Batimento" de presença: a tela de atendimento chama isso de tempos em tempos enquanto o atendente está
  // com o painel aberto, pra saber quem está online agora (usado no redirecionamento por demora).
  if (corpo.acao === "presenca") {
    await db.from("vendedores").update({ visto_em: new Date().toISOString() }).eq("user_id", u.user.id);
    return json(200, { ok: true });
  }

  // Recado interno do gerente para um vendedor (ou para todos, com "para" vazio) — fica só dentro do painel,
  // não é mensagem de WhatsApp com cliente. "conversa_id" (opcional) prende o recado a um atendimento específico
  // (ex.: o gerente viu algo numa conversa e quer avisar o vendedor daquele caso, em privado).
  if (corpo.acao === "recado_enviar") {
    if (!(await ehGerente(u.user.id))) return json(403, { error: "so_gerente" });
    const texto = typeof corpo.texto === "string" ? corpo.texto.trim().slice(0, 1000) : "";
    if (!texto) return json(400, { error: "texto_vazio" });
    const para = corpo.para ? String(corpo.para) : null;
    if (para && !(await listaAtendentes()).some((a) => a.user_id === para)) return json(400, { error: "vendedor_invalido" });
    let conversa_id: string | null = null;
    if (corpo.conversa_id) {
      const { data: conv } = await db.from("wa_conversas").select("id").eq("id", String(corpo.conversa_id)).maybeSingle();
      if (!conv) return json(400, { error: "conversa_invalida" });
      conversa_id = conv.id;
    }
    const { data, error } = await db.from("wa_recados").insert({ de: u.user.id, para, texto, conversa_id }).select("id").single();
    if (error || !data) return json(500, { error: "erro_interno" });
    return json(200, { ok: true, id: data.id });
  }
  // Sincroniza o catálogo nativo do WhatsApp (Commerce Manager) com os produtos elegíveis: sem receita (nenhum
  // medicamento), com foto própria cadastrada e com preço. Só o gerente dispara (tela de Configurações).
  if (corpo.acao === "catalogo_sincronizar") {
    if (!(await ehGerente(u.user.id))) return json(403, { error: "so_gerente" });
    const { data: cfg } = await db.from("wa_config").select("valor").eq("chave", "meta_catalog_id").maybeSingle();
    const catalogId = String(cfg?.valor ?? "").trim();
    if (!catalogId) return json(400, { error: "catalogo_nao_configurado" });
    if (!WA_TOKEN) return json(503, { error: "token_ausente" });
    const [{ data: linhas }, { data: fotos }] = await Promise.all([
      db.from("wa_produtos").select("product_id,shop_id,titulo,preco,preco_promo,estoque,receita"),
      db.from("wa_produto_fotos").select("product_id,hash"),
    ]);
    const temFoto = new Map<number, string>((fotos ?? []).map((f: any) => [f.product_id, String(f.hash)]));
    const porProduto = new Map<number, any[]>();
    for (const l of linhas ?? []) { const a = porProduto.get(l.product_id); if (a) a.push(l); else porProduto.set(l.product_id, [l]); }
    const baseUrl = Deno.env.get("SUPABASE_URL");
    const requests: { method: string; retailer_id: string; data: Record<string, unknown> }[] = [];
    let semFoto = 0, semPreco = 0, qtdMedicamento = 0;
    for (const [id, grupo] of porProduto) {
      const ref = grupo.find((g) => g.shop_id === 1) ?? grupo[0];
      if (ref.receita) { qtdMedicamento++; continue; } // medicamento: nunca entra no catálogo (restrição da Meta)
      const promo = ref.preco_promo != null && ref.preco != null && Number(ref.preco_promo) > 0 && Number(ref.preco_promo) < Number(ref.preco) ? Number(ref.preco_promo) : null;
      const preco = promo ?? (ref.preco != null && Number(ref.preco) > 0 ? Number(ref.preco) : null);
      if (preco == null) { semPreco++; continue; }
      const hash = temFoto.get(id);
      if (!hash) { semFoto++; continue; } // o catálogo exige foto própria (não a caixinha genérica)
      const estoque = grupo.reduce((a, g) => a + Math.max(0, Number(g.estoque) || 0), 0);
      requests.push({
        method: "UPDATE",
        retailer_id: `p${id}`,
        data: {
          name: String(ref.titulo).slice(0, 150), price: Math.round(preco * 100), currency: "BRL",
          image_url: `${baseUrl}/storage/v1/object/public/wa-produtos/${id}.jpg?v=${hash.slice(0, 8)}`,
          availability: estoque > 0 ? "in stock" : "out of stock", condition: "new",
        },
      });
    }
    let enviados = 0, erro: string | null = null;
    for (let i = 0; i < requests.length && !erro; i += 300) {
      const lote = requests.slice(i, i + 300);
      const r = await fetch(`https://graph.facebook.com/v21.0/${catalogId}/items_batch`, {
        method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ item_type: "PRODUCT_ITEM", allow_upsert: true, requests: lote }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { erro = j?.error?.message ?? `status ${r.status}`; break; }
      enviados += lote.length;
    }
    return json(erro ? 502 : 200, { ok: !erro, enviados, elegiveis: requests.length, sem_foto: semFoto, sem_preco: semPreco, sao_medicamento: qtdMedicamento, erro });
  }

  // Qualquer atendente pode cadastrar a foto de um produto que ainda não tem (tela de busca de produto/preço).
  // Vira a foto oficial do produto (bucket wa-produtos, mesmo lugar do robô sincronizar_fotos.py); hash "manual:"
  // marca que foi o atendente quem mandou, para o robô nunca apagar nem sobrescrever (a não ser que o Automatiza
  // passe a ter uma foto de verdade daquele produto).
  if (corpo.acao === "produto_foto_upload") {
    const produtoId = Number(corpo.produto_id);
    if (!Number.isInteger(produtoId) || produtoId <= 0) return json(400, { error: "produto_invalido" });
    const mime = String(corpo.mime ?? "");
    if (mime !== "image/jpeg") return json(400, { error: "formato_invalido" });
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(String(corpo.base64 ?? "")), (c) => c.charCodeAt(0)); }
    catch { return json(400, { error: "imagem_invalida" }); }
    if (bytes.length < 100 || bytes.length > 1024 * 1024) return json(400, { error: "imagem_vazia_ou_grande" });
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return json(400, { error: "imagem_invalida" }); // precisa ser JPEG de verdade
    const { error: erroUpload } = await db.storage.from("wa-produtos").upload(`${produtoId}.jpg`, bytes, { upsert: true, contentType: "image/jpeg", cacheControl: "86400" });
    if (erroUpload) { console.error("produto_foto_upload", erroUpload.message); return json(500, { error: "falha_upload" }); }
    const hashBytes = await crypto.subtle.digest("SHA-256", bytes);
    const hash = "manual:" + Array.from(new Uint8Array(hashBytes)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
    const { error: erroHash } = await db.from("wa_produto_fotos").upsert({ product_id: produtoId, hash, atualizado_em: new Date().toISOString() });
    if (erroHash) { console.error("produto_foto_upload hash", erroHash.message); return json(500, { error: "falha_upload" }); }
    return json(200, { ok: true });
  }

  // Item que era de outra loja: o atendente confirma que já entrou no cupom (ou que não vai mais). O robô conclui o pedido na rodada seguinte.
  if (corpo.acao === "transferencia_resolver") {
    const id = Number(corpo.id), como = String(corpo.como ?? "");
    if (!Number.isInteger(id) || id < 1 || !["faturada", "cancelada"].includes(como)) return json(400, { error: "dados_invalidos" });
    const { data: perfil } = await db.from("vendedores").select("ativo, bloqueado").eq("user_id", u.user.id).maybeSingle();
    if (!perfil || perfil.bloqueado || perfil.ativo === false) return json(403, { error: "sem_permissao" });
    const { data: l, error } = await db.from("wa_transferencias_estoque").update({ status: como, confirmado_em: new Date().toISOString(), resolvido_por: u.user.id }).eq("id", id).in("status", ["pendente", "recebida", "sem_cupom"]).select("id");
    if (error) { console.error("transferencia_resolver", error.message); return json(500, { error: "falha" }); }
    return json(200, { ok: true, ja_resolvida: !l?.length });
  }

  // Entregador (ou gerente) marca no painel de logística que uma entrega foi concluída. Não precisa ser o
  // atendente da conversa (o entregador nem atende conversas) — só precisa ter o cargo certo.
  if (corpo.acao === "pedido_entregar") {
    const pedidoId = Number(corpo.pedido_id);
    if (!Number.isInteger(pedidoId) || pedidoId < 1) return json(400, { error: "pedido_invalido" });
    const { data: perfil } = await db.from("vendedores").select("gestor, entregador, bloqueado").eq("user_id", u.user.id).maybeSingle();
    if (perfil?.bloqueado || !(perfil?.gestor === true || perfil?.entregador === true)) return json(403, { error: "sem_permissao" });
    const { data: ped } = await db.from("wa_pedidos").select("id,status,entrega,fase").eq("id", pedidoId).maybeSingle();
    if (!ped || ped.status !== "enviado" || !ped.entrega) return json(404, { error: "pedido_nao_encontrado" });
    if (ped.fase === "entregue") return json(200, { ok: true, ja_entregue: true });
    if (ped.fase === "cancelado") return json(409, { error: "pedido_cancelado" });
    // Só depois do cupom: antes disso o robô ainda precisa marcar "faturado" (aviso de saída ao cliente e fim do atendimento).
    if (ped.fase !== "faturado") return json(409, { error: "ainda_em_separacao" });
    const { data: l } = await db.from("wa_pedidos").update({ fase: "entregue", entregue_por: u.user.id, entregue_em: new Date().toISOString() }).eq("id", pedidoId).eq("status", "enviado").eq("fase", "faturado").select("id");
    return l?.length ? json(200, { ok: true }) : json(409, { error: "pedido_mudou" });
  }

  const { conversa_id, texto, acao, produto_id, pedido_id, dados, qtd, loja } = corpo;
  const imagensAtalho: string[] = Array.isArray(corpo.imagens) ? corpo.imagens.filter((p: unknown) => typeof p === "string" && CAMINHO_ATALHO.test(p)).slice(0, 10) : [];
  const produtosAtalho: number[] = [...new Set((Array.isArray(corpo.produtos) ? corpo.produtos : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0 && n < 1e9))].slice(0, 10);
  if (!conversa_id) return json(400, { error: "dados_invalidos" });

  const { data: conv } = await db.from("wa_conversas").select("numero_id, status, vendedor_id, ultima_msg_cliente_em, wa_contatos(telefone, nome)").eq("id", conversa_id).single();
  const telefone = (conv as any)?.wa_contatos?.telefone;
  if (!conv || !telefone) return json(404, { error: "conversa_nao_encontrada" });
  const eu = u.user.id;

  if (acao === "transferir") {
    const r = await acaoTransferir(conv, conversa_id, eu, String(corpo.para ?? ""), txt(corpo.obs, 300));
    return json(r.status, r.corpo);
  }
  if (acao === "cancelar") {
    const r = await acaoCancelar(conv, conversa_id, eu, txt(corpo.motivo, 120), txt(corpo.obs, 300));
    return json(r.status, r.corpo);
  }
  if (acao === "reabrir") {
    const r = await acaoReabrir(conv, conversa_id, eu, String(corpo.para ?? ""), txt(corpo.obs, 300));
    return json(r.status, r.corpo);
  }

  if (acao === "ia_sugerir") {
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const chave = Deno.env.get("ANTHROPIC_API_KEY");
    if (!chave) return json(503, { error: "ia_nao_configurada" });
    const r = await sugerirResposta(db, conversa_id, chave, Deno.env.get("IA_MODELO") ?? "claude-haiku-5-5");
    return r.texto ? json(200, { texto: r.texto }) : json(r.erro === "conversa_vazia" ? 400 : 502, { error: r.erro });
  }

  if (acao === "ia_receita") {
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const chave = Deno.env.get("ANTHROPIC_API_KEY");
    if (!chave) return json(503, { error: "ia_nao_configurada" });
    const mensagemId = String(corpo.mensagem_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(mensagemId)) return json(400, { error: "dados_invalidos" });
    const { data: msg } = await db.from("wa_mensagens").select("midia_path,midia_mime,tipo,direcao").eq("id", mensagemId).eq("conversa_id", conversa_id).maybeSingle();
    if (!msg || msg.direcao !== "entrada" || msg.tipo !== "image" || !msg.midia_path || !(msg.midia_mime || "").startsWith("image/")) return json(404, { error: "ia_sem_imagem" });
    const { data: arq, error: erroArq } = await db.storage.from("wa-midia").download(msg.midia_path);
    if (erroArq || !arq) return json(404, { error: "ia_sem_imagem" });
    const bytes = new Uint8Array(await arq.arrayBuffer());
    let binario = ""; for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const base64 = btoa(binario);
    const r = await analisarReceita(base64, msg.midia_mime, chave, Deno.env.get("IA_MODELO") ?? "claude-haiku-5-5");
    return r.texto ? json(200, { texto: r.texto }) : json(502, { error: r.erro });
  }

  if (acao === "pedido_adicionar") {
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const r = await adicionarProduto(conversa_id, Number(produto_id), Number(qtd), { telefone: (conv as any).wa_contatos?.telefone, nome: (conv as any).wa_contatos?.nome }, Number(loja), corpo.preco_final != null ? Number(corpo.preco_final) : undefined);
    return json(r.status, r.corpo);
  }

  if (acao === "figurinha") { // o atendente manda uma figurinha animada pronta (hoje só "obrigado"); vale a janela de 24 h
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const ult = conv.ultima_msg_cliente_em ? new Date(conv.ultima_msg_cliente_em).getTime() : 0;
    if (Date.now() - ult > (24 * 60 - 5) * 60 * 1000) return json(409, { error: "janela_24h" });
    const FIGURINHAS: Record<string, { link: string; rotulo: string }> = { obrigado: { link: "https://drogariafarmanutri.github.io/app-metas/atendimento/figurinhas/obrigado.webp", rotulo: "Obrigado" } };
    const fig = FIGURINHAS[String(corpo.nome ?? "")];
    if (!fig) return json(400, { error: "figurinha_invalida" });
    const d = String(telefone).replace(/\D/g, ""), para = /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
    const r = await fetch(`https://graph.facebook.com/v21.0/${(conv as any).numero_id}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "sticker", sticker: { link: fig.link } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("figurinha", r.status, JSON.stringify(j)); return json(502, { error: "meta_recusou" }); }
    await db.from("wa_mensagens").insert({ conversa_id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: u.user.id, tipo: "sticker", texto: `🙏 [Figurinha: ${fig.rotulo}]`, status_envio: "sent" });
    return json(200, { ok: true });
  }

  if (acao === "anexo_enviar") { // o atendente manda uma foto avulsa (do celular/computador dele) pro cliente
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const ult = conv.ultima_msg_cliente_em ? new Date(conv.ultima_msg_cliente_em).getTime() : 0;
    if (Date.now() - ult > 24 * 3600 * 1000) return json(409, { error: "janela_24h_encerrada" });
    const mime = String(corpo.mime ?? "");
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) return json(400, { error: "formato_invalido" });
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(String(corpo.base64 ?? "")), (c) => c.charCodeAt(0)); }
    catch { return json(400, { error: "imagem_invalida" }); }
    if (bytes.length < 1 || bytes.length > 5 * 1024 * 1024) return json(400, { error: "imagem_vazia_ou_grande" });
    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    const caminho = `${eu}/${crypto.randomUUID()}.${ext}`;
    const { error: erroUpload } = await db.storage.from(BUCKET_ANEXOS).upload(caminho, bytes, { contentType: mime, upsert: true });
    if (erroUpload) return json(500, { error: "falha_upload" });
    const legenda = txt(texto, 1000);
    const link = `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/${BUCKET_ANEXOS}/${caminho}`;
    const d = String(telefone).replace(/\D/g, ""), para = /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
    const r = await fetch(`https://graph.facebook.com/v21.0/${(conv as any).numero_id}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "image", image: { link, ...(legenda ? { caption: legenda } : {}) } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("anexo_enviar", r.status, JSON.stringify(j)); return json(502, { error: "meta_recusou", detalhe: j?.error?.message }); }
    await db.from("wa_mensagens").insert({
      conversa_id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: eu,
      tipo: "image", texto: legenda || null, status_envio: "sent", midia_path: `anexo/${caminho}`, midia_mime: mime,
    });
    await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversa_id);
    return json(200, { ok: true });
  }

  if (acao === "jogo_convidar") { // o atendente manda o jogo das caixas para este cliente (precisa de campanha ativa; vale a janela de 24 h)
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const ult = conv.ultima_msg_cliente_em ? new Date(conv.ultima_msg_cliente_em).getTime() : 0;
    if (Date.now() - ult > (24 * 60 - 5) * 60 * 1000) return json(409, { error: "janela_24h" });
    const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const { data: jogo } = await db.from("wa_jogos").select("id,premios,premios_dados,pct").eq("tipo", "pos_pedido").eq("ativo", true).lte("inicio", hoje).gte("fim", hoje).maybeSingle();
    if (!jogo || jogo.premios_dados >= jogo.premios) return json(409, { error: "sem_campanha" });
    const d = String(telefone).replace(/\D/g, ""), para = /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
    const { data: jog, error: ej } = await db.from("wa_jogadas").insert({ jogo_id: jogo.id, telefone, conversa_id }).select("id").single();
    if (ej || !jog) return json(500, { error: "jogo_falhou" });
    const corpoMsg = "🎁 Você ganhou uma jogada na *Caixa Surpresa* da Farmanutri!\nEscolha uma das 3 caixas: pode ter um desconto na sua próxima compra! 🍀";
    const r = await fetch(`https://graph.facebook.com/v21.0/${(conv as any).numero_id}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("WA_TOKEN") ?? ""}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "interactive", interactive: { type: "button", body: { text: corpoMsg }, action: { buttons: [1, 2, 3].map((n) => ({ type: "reply", reply: { id: `jogo:${jog.id}:${n}`, title: `📦 Caixa ${n}` } })) } } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { await db.from("wa_jogadas").delete().eq("id", jog.id); console.error("jogo_convidar", r.status, JSON.stringify(j)); return json(502, { error: "meta_recusou" }); }
    await db.from("wa_mensagens").insert({ conversa_id, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: u.user.id, tipo: "interactive", texto: corpoMsg + "\n\n▫ Botões: 📦 Caixa 1 · 📦 Caixa 2 · 📦 Caixa 3", status_envio: "sent" });
    return json(200, { ok: true });
  }

  if (typeof acao === "string" && acao.startsWith("pedido_")) {
    if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
    const r = await acaoPedido(acao, conversa_id, Number(pedido_id), dados ?? {}, eu);
    return json(r.status, r.corpo);
  }

  if (acao) {
    const agora = new Date().toISOString();
    let upd: Record<string, unknown> | null = null;
    // O filtro por status evita que dois atendentes assumam a mesma conversa ao mesmo tempo.
    if (acao === "assumir") upd = { status: "atendendo", vendedor_id: eu, ultima_msg_em: agora };
    else if (acao === "assumir_robo") upd = { status: "atendendo", vendedor_id: eu, setor: "televendas", etapa: "encaminhada", ultima_msg_em: agora };
    else if (acao === "devolver") upd = { status: "fila", vendedor_id: null, ultima_msg_em: agora };
    else if (acao === "finalizar") upd = { status: "fechada" };
    else return json(400, { error: "acao_invalida" });
    const q = db.from("wa_conversas").update(upd).eq("id", conversa_id);
    const { data: linhas } = await (acao === "assumir" ? q.eq("status", "fila") : acao === "assumir_robo" ? q.eq("status", "bot") : q.eq("vendedor_id", eu).eq("status", "atendendo")).select("id");
    if (!linhas?.length) return json(409, { error: acao === "assumir" ? "ja_assumida" : acao === "assumir_robo" ? "nao_esta_com_robo" : "nao_e_sua" });
    if (acao === "assumir" || acao === "assumir_robo") { try { await boasVindas(conversa_id, conv, telefone, eu); } catch (e) { console.error("boas-vindas", String(e)); } }
    return json(200, { ok: true });
  }

  if (typeof texto !== "string" || !texto.trim()) return json(400, { error: "dados_invalidos" });
  if (conv.status !== "atendendo" || conv.vendedor_id !== eu) return json(409, { error: "assuma_a_conversa_primeiro" });
  // Fora das 24 h da última mensagem do cliente a Meta só aceita modelos aprovados, não texto livre.
  const ult = conv.ultima_msg_cliente_em ? new Date(conv.ultima_msg_cliente_em).getTime() : 0;
  if (Date.now() - ult > 24 * 3600 * 1000) return json(409, { error: "janela_24h_encerrada" });

  // Com produto_id vai o botão "Quero este" (com foto do produto quando houver; sem foto própria, mas sendo
  // medicamento, vai uma caixinha ilustrativa com a logo da Farmanutri — a mesma usada no site; sem nenhuma
  // das duas, só o botão sem imagem). O preço do botão é sempre conferido contra o catálogo aqui (nunca confia
  // no preco_final que vier do navegador): só aceita se for maior.
  const GH_PAGES = "https://drogariafarmanutri.github.io/app-metas/atendimento/assets";
  let foto: { id: number; hash: string } | null = null;
  let imagemGenerica: string | null = null;
  let produtoIdValido: number | null = null;
  let precoBotao: number | null = null;
  if (produto_id != null) {
    const pid = Number(produto_id);
    if (!Number.isInteger(pid) || pid < 1) return json(400, { error: "produto_invalido" });
    produtoIdValido = pid;
    const [{ data: f }, { data: linhasProd }] = await Promise.all([
      db.from("wa_produto_fotos").select("product_id,hash").eq("product_id", pid).maybeSingle(),
      db.from("wa_produtos").select("shop_id,preco,preco_promo,tarja,receita").eq("product_id", pid),
    ]);
    if (f && corpo.sem_foto !== true) foto = { id: f.product_id, hash: f.hash }; // sem_foto: a foto cadastrada é de outro produto (ver atendimento/vitaminas.js)
    const ref = (linhasProd ?? []).find((l: any) => l.shop_id === 1) ?? linhasProd?.[0];
    if (ref) {
      const promo = ref.preco_promo != null && ref.preco != null && ref.preco_promo > 0 && ref.preco_promo < ref.preco ? Number(ref.preco_promo) : null;
      const catalogo = promo ?? (ref.preco != null && ref.preco > 0 ? Number(ref.preco) : null);
      const pf = corpo.preco_final != null ? Number(corpo.preco_final) : null;
      if (catalogo != null && pf != null && Number.isFinite(pf) && pf > catalogo) precoBotao = Math.round(pf * 100) / 100;
      if (!foto) {
        if (ref.receita) imagemGenerica = `${GH_PAGES}/img-caixa-medicamento.jpg`;
        else if (ref.tarja) imagemGenerica = `${GH_PAGES}/img-caixa-mip.jpg`;
      }
    }
  }
  const urlAtalho = (p: string) => `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/${BUCKET_ATALHOS}/${p}`;
  const enviarMeta = (corpoMeta: unknown) => fetch(`https://graph.facebook.com/v21.0/${conv.numero_id}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${WA_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), ...(corpoMeta as object) }),
    signal: AbortSignal.timeout(20000),
  });
  // Atalho de encarte: cada imagem vai como uma mensagem (a primeira leva o texto como legenda; texto longo vai à parte).
  if (imagensAtalho.length) {
    const legenda = texto.length <= 1000 ? texto : "";
    for (let i = 0; i < imagensAtalho.length; i++) {
      const r = await enviarMeta({ type: "image", image: { link: urlAtalho(imagensAtalho[i]), ...(i === 0 && legenda ? { caption: legenda } : {}) } });
      const resp = await r.json().catch(() => ({}));
      if (!r.ok) return json(502, { error: "meta_recusou", detalhe: resp?.error?.message });
      await db.from("wa_mensagens").insert({
        conversa_id, wa_id: resp?.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: u.user.id, tipo: "image", texto: i === 0 && legenda ? legenda : null,
        status_envio: "sent", midia_path: `atalho/${imagensAtalho[i]}`, midia_mime: "image/jpeg",
      });
    }
    if (!legenda) {
      const r = await enviarMeta({ type: "text", text: { body: texto } });
      const resp = await r.json().catch(() => ({}));
      if (r.ok) await db.from("wa_mensagens").insert({ conversa_id, wa_id: resp?.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: u.user.id, tipo: "text", texto, status_envio: "sent" });
    }
    // Lista "Escolher produtos": o cliente toca e o item entra no pedido. Falha aqui não desfaz as imagens já enviadas.
    let lista = false;
    if (produtosAtalho.length) {
      const linhas = await linhasDeProdutos(produtosAtalho);
      if (linhas.length) {
        const corpoLista = "Toque em *Escolher produtos* para incluir no seu pedido 🛒";
        const r = await enviarMeta({ type: "interactive", interactive: { type: "list", body: { text: corpoLista }, action: { button: "Escolher produtos", sections: [{ title: "Produtos", rows: linhas }] } } });
        const resp = await r.json().catch(() => ({}));
        if (r.ok) {
          lista = true;
          await db.from("wa_mensagens").insert({ conversa_id, wa_id: resp?.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: u.user.id, tipo: "interactive", texto: `${corpoLista}\n\n▫ Lista: ${linhas.map((l) => l.title).join(" · ")}`, status_envio: "sent" });
        } else console.error("lista de produtos recusada", resp?.error?.message);
      }
    }
    await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversa_id);
    return json(200, { ok: true, lista });
  }
  const linkImagem = foto ? `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/wa-produtos/${foto.id}.jpg?v=${foto.hash.slice(0, 8)}` : imagemGenerica;
  const corpoMeta = linkImagem
    ? { type: "image", image: { link: linkImagem, caption: texto.slice(0, 1000) } }
    : { type: "text", text: { body: texto } };
  // Produto (com foto própria, com a caixinha genérica, ou sem nenhuma): vai com o botão "Quero este" (o cliente toca
  // e o item entra no pedido, pelo preço que o atendente mandou aqui — veja precoBotao acima). Se a Meta recusar o
  // botão, vai o texto/foto simples.
  let r: Response, resp: any;
  if (produtoIdValido != null && texto.length <= 1000) {
    const idBotao = `add:${produtoIdValido}${precoBotao != null ? `:${Math.round(precoBotao * 100)}` : ""}`;
    const botao = { type: "reply", reply: { id: idBotao, title: "🛒 Quero este" } };
    const interactive = linkImagem
      ? { type: "button", header: { type: "image", image: { link: linkImagem } }, body: { text: texto }, action: { buttons: [botao] } }
      : { type: "button", body: { text: texto }, action: { buttons: [botao] } };
    r = await enviarMeta({ type: "interactive", interactive });
    resp = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("botão do produto recusado", resp?.error?.message); r = await enviarMeta(corpoMeta); resp = await r.json().catch(() => ({})); }
  } else { r = await enviarMeta(corpoMeta); resp = await r.json().catch(() => ({})); }
  if (!r.ok) return json(502, { error: "meta_recusou", detalhe: resp?.error?.message });

  await db.from("wa_mensagens").insert({
    conversa_id, wa_id: resp?.messages?.[0]?.id ?? null, direcao: "saida", origem: "vendedor", vendedor_id: u.user.id,
    tipo: linkImagem ? "image" : (produtoIdValido != null ? "interactive" : "text"), texto, status_envio: "sent",
    ...(foto ? { midia_path: `produto/${foto.id}.jpg`, midia_mime: "image/jpeg" } : imagemGenerica ? { midia_path: imagemGenerica, midia_mime: "image/jpeg" } : {}),
  });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversa_id);
  return json(200, { ok: true });
});
