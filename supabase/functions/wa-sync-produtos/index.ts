// Recebe o catálogo do Automatiza enviado pelo robô (robos/produtos/sincronizar_produtos.py).
// Segredo: SYNC_TOKEN (o mesmo configurado no robô, enviado no cabeçalho x-sync-token).
// Bairros (robos/produtos/sincronizar_bairros.py): { rodada, bairros: [{codigo,nome,taxa_entrega}] } grava em wa_bairros
//   (lista usada pelo formulário de pedido pra sugerir bairro + CEP — ver supabase/functions/wa-flow-endereco).
// Indicações (robos/produtos/sincronizar_indicacoes.py): { rodada, indicacoes: [{product_id,indicado_id,indicado_nome}] }
//   grava em wa_indicacoes (cópia de "Produtos alternativos" do Automatiza; usada pra sugerir ao atendente o que
//   indicar com base no que está na cesta do cliente).
// Fotos: { hashes: true, apos } (lista o que já está guardado)  ou  { fotos: [{ product_id, hash, jpg }] } (grava até 20).
// TV: { tv_alerta: true } lista a fila de atendimento (só leitura).
// Pix da TV (painel da Farmanutri TV): { pix_tv: { criar: { valor } } } gera a cobrança Pix (Sicoob) e devolve o "copia e cola";
//   { pix_tv: { consultar: { txid, valor } } } devolve paga | ativa | removida e o nome de quem pagou. Não grava nada no banco.
// Pedidos (robos/pedidos): { pedidos: true } entrega os pedidos liberados pelo atendente (marca como "enviando");
//   { pedido_resultado: { id, ok, codigo, cliente, erro } } informa o resultado (e avisa o cliente: enviado para separação);
//   { acompanhar: true } lista os pedidos gravados sem desfecho; { pedido_andamento: { id, evento: faturado|entregue|cancelado } } (faturado: avisa saída p/ entrega e encerra a conversa); { vendedores: [{id, nome, atividade, filial}] } atualiza a lista.
//   { vendidos_vitaminas: { codigo: unidades } } vendas das vitaminas Good Vit e Explend em 180 dias (ordem das ofertas no atendimento; wa_config "vendidos_vitaminas").
//   { entregas: [...] } tele-entregas lançadas direto no Automatiza, para a tela de logística (robos/pedidos/entregas.py -> wa_entregas).
//   { transferencia_andamento: [{ id, status: recebida|sem_cupom|faturada }] } o que o robô viu no Automatiza sobre o item que era de outra loja.
//   { transferencia_necessaria: { pedido_id, filial_origem, filial_destino, itens: [{codigo, descricao, quantidade}] } }
//   grava em wa_transferencias_estoque (produto/pedido feito numa filial que o Automatiza não converte sozinho em
//   pré-venda: precisa de transferência confirmada pela loja antes de vender). Sem WhatsApp: o aviso aparece na
//   tela do bot (atendimento, consulta direta à tabela) e na Farmanutri TV (via tv_alerta, abaixo).
// Corpo: { rodada, itens: [...] }  (lote de produtos)   ou   { rodada, fim: true, total }  (encerra a rodada).
// No fim, apaga os produtos que não vieram nesta rodada (deixaram de existir no Automatiza) — mas só se
// chegaram pelo menos 99% do total anunciado, para uma rodada incompleta nunca esvaziar o catálogo.
import "../_shared/simulacao.ts";
import "../_shared/pagina.ts"; // com a página do cliente aberta, o envio vai para ela
import { createClient } from "npm:@supabase/supabase-js@2";
import { pedidoFaturado, pedidoGravado } from "./avisos.ts";
import { consultarPagamento, criarCobranca, ErroSicoob, sicoobConfigurado } from "../_shared/sicoob.ts";
import { valorPix } from "../_shared/pix.ts";

const TOKEN = Deno.env.get("SYNC_TOKEN") ?? "";
const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function igual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const resp = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const num = (v: unknown) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return resp(405, { erro: "metodo" });
  if (!TOKEN || !igual(req.headers.get("x-sync-token") ?? "", TOKEN)) return resp(401, { erro: "token" });

  let corpo: any;
  try { corpo = await req.json(); } catch { return resp(400, { erro: "json" }); }
  // Pix da Farmanutri TV: o vendedor digita o valor no painel, a TV mostra o QR Code e depois avisa quem pagou.
  if (corpo.pix_tv) {
    if (!sicoobConfigurado()) return resp(200, { ok: false, erro: "sicoob_nao_configurado" });
    try {
      if (corpo.pix_tv.criar) {
        const valor = Number(corpo.pix_tv.criar.valor);
        if (!Number.isFinite(valor) || valor < 0.01 || valor > 10000) return resp(200, { ok: false, erro: "valor_invalido" });
        const txid = "FARMATV" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
        const expira = 180;
        const { copiaCola } = await criarCobranca({ txid, valor, expiracaoSeg: expira, descricao: "Farmanutri - pagamento no balcao" });
        return resp(200, { ok: true, txid, valor: Number(valorPix(valor)), copia_cola: copiaCola, expira_seg: expira });
      }
      if (corpo.pix_tv.consultar) {
        const { txid, valor } = corpo.pix_tv.consultar;
        if (!/^[a-zA-Z0-9]{26,35}$/.test(String(txid ?? ""))) return resp(200, { ok: false, erro: "txid_invalido" });
        const s = await consultarPagamento(String(txid), Number(valor));
        return resp(200, { ok: true, situacao: s.situacao, pago: s.pago ?? null, pagador: s.pagador });
      }
      return resp(200, { ok: false, erro: "acao_invalida" });
    } catch (e) {
      const er = e as ErroSicoob;
      console.error("pix_tv falhou", er?.codigo, er?.detalhe);
      return resp(200, { ok: false, erro: er?.codigo ?? "erro", detalhe: er?.detalhe ?? "" });
    }
  }
  // Farmanutri TV: { tv_alerta: true } devolve a fila do BOTFARMANUTRI (só leitura): clientes aguardando atendente e
  // clientes que escreveram na separação, além das transferências de estoque pendentes entre lojas.
  // A TV (PHP no SV-MATRIZ) decide os limites e mostra o alerta.
  if (corpo.tv_alerta) {
    const { data } = await db.from("wa_conversas")
      .select("id,setor,ultima_msg_em,ultima_msg_cliente_em,wa_contatos(nome)")
      .eq("status", "fila").order("ultima_msg_em", { ascending: true }).limit(100);
    const agora = Date.now();
    const lista = (data ?? []).map((c: any) => {
      const desde = Date.parse(c.ultima_msg_cliente_em ?? c.ultima_msg_em);
      const escreveu = !!c.ultima_msg_cliente_em && c.ultima_msg_cliente_em >= c.ultima_msg_em;
      return { id: c.id, setor: c.setor ?? "televendas", nome: String(c.wa_contatos?.nome ?? "").trim().split(/\s+/)[0] ?? "",
               seg: Math.max(0, Math.round((agora - desde) / 1000)), escreveu };
    });
    const { data: transf } = await db.from("wa_transferencias_estoque")
      .select("filial_origem,filial_destino,codigo_mercadoria,descricao,quantidade,criado_em")
      .eq("status", "pendente").order("criado_em", { ascending: true }).limit(50);
    // Saúde da wa-site-fotos (envia as fotos de produto pro site drogariafarmanutri.com.br): o Vigia dos Robôs
    // decide o que é "velho demais" ou "muitas falhas seguidas" comparando com os outros robôs; aqui só devolve
    // o estado cru gravado por ela mesma (wa_config, chave site_fotos_saude).
    const { data: saudeFotos } = await db.from("wa_config").select("valor").eq("chave", "site_fotos_saude").maybeSingle();
    let fotos_site: Record<string, unknown> | null = null;
    try { fotos_site = saudeFotos?.valor ? JSON.parse(saudeFotos.valor) : null; } catch { fotos_site = null; }
    return resp(200, {
      fila: lista.filter((c: any) => c.setor !== "separacao"),
      separacao: lista.filter((c: any) => c.setor === "separacao" && c.escreveu),
      transferencias_pendentes: transf ?? [],
      fotos_site,
    });
  }
  // Produtos habituais (robos/produtos/sincronizar_habituais.py): { habituais_pendentes: true } lista telefones a atualizar;
  // { habituais: [{ telefone, itens: [{ product_id, nome, compras, ultima }] }] } grava (lista vazia = conferido, sem histórico).
  if (corpo.habituais_pendentes) {
    const desde = new Date(Date.now() - 90 * 86400000).toISOString();
    const { data: contatos } = await db.from("wa_conversas").select("wa_contatos(telefone)").gte("ultima_msg_em", desde).order("ultima_msg_em", { ascending: false }).limit(1500);
    const tels = [...new Set((contatos ?? []).map((c: any) => c.wa_contatos?.telefone as string).filter(Boolean))];
    const { data: feitos } = await db.from("wa_habituais").select("telefone,atualizado_em").in("telefone", tels.length ? tels : ["-"]);
    const recente = new Set((feitos ?? []).filter((f: any) => Date.now() - Date.parse(f.atualizado_em) < 20 * 3600000).map((f: any) => f.telefone));
    return resp(200, { telefones: tels.filter((t) => !recente.has(t)).slice(0, 300) });
  }
  if (Array.isArray(corpo.habituais)) {
    const linhas = corpo.habituais.slice(0, 300).map((h: any) => ({
      telefone: String(h.telefone ?? "").replace(/\D/g, ""),
      itens: (Array.isArray(h.itens) ? h.itens : []).slice(0, 10).map((i: any) => ({ product_id: Number(i.product_id), nome: String(i.nome ?? "").slice(0, 120), compras: Number(i.compras) || 0, ultima: String(i.ultima ?? "").slice(0, 10) })).filter((i: any) => Number.isFinite(i.product_id)),
      atualizado_em: new Date().toISOString(),
    })).filter((l: any) => l.telefone.length >= 10);
    if (linhas.length) { const { error } = await db.from("wa_habituais").upsert(linhas, { onConflict: "telefone" }); if (error) { console.error("habituais", error.message); return resp(500, { erro: "upsert" }); } }
    return resp(200, { ok: true, gravados: linhas.length });
  }
  if (corpo.pedidos) {
    // Pega no máximo 5 por vez; o filtro por status impede que duas execuções peguem o mesmo pedido (nunca duplica no Automatiza).
    const { data: lista } = await db.from("wa_pedidos").select("*").eq("status", "liberado").order("id").limit(5);
    const meus: unknown[] = [];
    for (const p of lista ?? []) {
      const { data: ok } = await db.from("wa_pedidos").update({ status: "enviando", atualizado_em: new Date().toISOString() }).eq("id", p.id).eq("status", "liberado").select("id");
      if (ok?.length) meus.push(p);
    }
    return resp(200, { itens: meus });
  }
  if (corpo.pedido_resultado) {
    const r = corpo.pedido_resultado, id = Number(r.id);
    if (!Number.isFinite(id)) return resp(400, { erro: "id" });
    const upd = r.ok
      ? { status: "enviado", automatiza_codigo: num(r.codigo), automatiza_partes: Array.isArray(r.partes) ? r.partes.slice(0, 8).map((x: any) => ({ filial: Number(x.filial), codigo: Number(x.codigo) })) : null, cliente_codigo: num(r.cliente), enviado_em: new Date().toISOString(), erro: null, atualizado_em: new Date().toISOString() }
      : { status: "erro", erro: String(r.erro ?? "erro").slice(0, 500), atualizado_em: new Date().toISOString() };
    const { data: l } = await db.from("wa_pedidos").update(upd).eq("id", id).eq("status", "enviando").select("id");
    if (!l?.length) return resp(409, { erro: "pedido_nao_esta_enviando" });
    // O pedido já está gravado: um problema no aviso ao cliente nunca pode desfazer nem travar isso.
    // Cliente cadastrado (ou já existente) no Automatiza: guarda só código e primeiro nome para reconhecer o telefone na próxima vez.
    if (r.ok && Number(r.cliente) > 1) {
      try {
        const { data: ped } = await db.from("wa_pedidos").select("telefone,nome").eq("id", id).maybeSingle();
        if (ped?.telefone) {
          const nome = String(ped.nome ?? "").trim().split(/\s+/)[0]?.slice(0, 40) || null;
          await db.from("wa_clientes").upsert({ telefone: ped.telefone, automatiza_codigo: Number(r.cliente), nome, atualizado_em: new Date().toISOString() }, { onConflict: "telefone" });
        }
      } catch (e) { console.error("cliente", String(e)); }
    }
    if (r.ok) { try { await pedidoGravado(db, id, WA_TOKEN); } catch (e) { console.error("aviso de separação", String(e)); } }
    return resp(200, { ok: true });
  }
  // Acompanhamento: o robô pergunta quais pedidos gravados ainda não tiveram desfecho e informa o que viu no Automatiza.
  if (corpo.acompanhar) {
    const desde = new Date(Date.now() - 3 * 86400000).toISOString();
    const { data } = await db.from("wa_pedidos").select("id,automatiza_codigo,automatiza_partes").eq("status", "enviado").is("fase", null).gte("enviado_em", desde).not("automatiza_codigo", "is", null).order("id").limit(100);
    // Itens que eram de outra loja: o robô confere no Automatiza se já chegaram e se entraram no cupom.
    const ids = (data ?? []).filter((d: any) => d.automatiza_partes).map((d: any) => d.id);
    const { data: tr } = ids.length ? await db.from("wa_transferencias_estoque").select("id,pedido_id,filial_origem,filial_destino,codigo_mercadoria,quantidade,status,criado_em").in("pedido_id", ids).limit(500) : { data: [] };
    // "desde": 2 h antes do pedido (a loja às vezes manda o produto assim que o vendedor pede), na hora de Montes Claros, como o Automatiza guarda.
    const desdeDe = (c: string) => new Date(Date.parse(c) - 5 * 3600000).toISOString().slice(0, 19).replace("T", " ");
    const transf = (id: number) => (tr ?? []).filter((t: any) => t.pedido_id === id).map((t: any) => ({ id: t.id, filial_origem: t.filial_origem, filial_destino: t.filial_destino, codigo: t.codigo_mercadoria, quantidade: Number(t.quantidade), status: t.status, desde: desdeDe(t.criado_em) }));
    return resp(200, { itens: (data ?? []).map((d: any) => ({ id: d.id, automatiza_codigo: d.automatiza_codigo, partes: d.automatiza_partes, transferencias: transf(d.id) })) });
  }
  if (Array.isArray(corpo.transferencia_andamento)) {
    for (const t of corpo.transferencia_andamento.slice(0, 200)) {
      const id = Number(t?.id), status = String(t?.status ?? "");
      if (!Number.isInteger(id) || !["recebida", "sem_cupom", "faturada"].includes(status)) return resp(400, { erro: "transferencia_andamento" });
      const { error } = await db.from("wa_transferencias_estoque").update({ status, ...(status === "faturada" ? { confirmado_em: new Date().toISOString() } : {}) }).eq("id", id).in("status", ["pendente", "recebida", "sem_cupom"]);
      if (error) { console.error("transferencia_andamento", error.message); return resp(500, { erro: "transferencia_andamento" }); }
    }
    return resp(200, { ok: true });
  }
  if (corpo.pedido_andamento) {
    const a = corpo.pedido_andamento, id = Number(a.id), evento = String(a.evento ?? "");
    if (!Number.isFinite(id) || !["faturado", "entregue", "cancelado"].includes(evento)) return resp(400, { erro: "andamento" });
    const upd = evento === "cancelado" ? { status: "cancelado", fase: "cancelado" } : { fase: evento };
    const { data: l } = await db.from("wa_pedidos").update({ ...upd, atualizado_em: new Date().toISOString() }).eq("id", id).eq("status", "enviado").is("fase", null).select("id");
    if (!l?.length) return resp(200, { ok: true, ignorado: true });
    await db.from("wa_transferencias_estoque").update({ status: evento === "cancelado" ? "cancelada" : "faturada", confirmado_em: new Date().toISOString() }).eq("pedido_id", id).in("status", ["pendente", "recebida", "sem_cupom"]); // pedido resolvido: o aviso não fica para trás
    if (evento === "cancelado") await db.from("wa_cupons").update({ status: "disponivel", pedido_id: null, usado_em: null }).eq("pedido_id", id).in("status", ["reservado", "usado"]); // cupom do jogo volta ao cliente
    if (evento !== "cancelado") { try { await pedidoFaturado(db, id, WA_TOKEN); } catch (e) { console.error("aviso de saída", String(e)); } }
    return resp(200, { ok: true });
  }
  if (corpo.vendidos_vitaminas && typeof corpo.vendidos_vitaminas === "object" && !Array.isArray(corpo.vendidos_vitaminas)) {
    const limpo = Object.fromEntries(Object.entries(corpo.vendidos_vitaminas).slice(0, 200).map(([k, v]) => [Number(k), Math.max(0, Math.round(Number(v) || 0))]).filter(([k]) => Number.isInteger(k) && (k as number) > 0));
    const { error } = await db.from("wa_config").upsert({ chave: "vendidos_vitaminas", valor: JSON.stringify(limpo) }, { onConflict: "chave" });
    return error ? resp(500, { erro: "vendidos" }) : resp(200, { ok: true, gravados: Object.keys(limpo).length });
  }
  if (Array.isArray(corpo.entregas)) {
    if (!corpo.entregas.length || corpo.entregas.length > 500) return resp(400, { erro: "entregas" });
    const { data, error } = await db.rpc("wa_entregas_sincronizar", { p_itens: corpo.entregas });
    if (error) { console.error("entregas", error.message); return resp(500, { erro: "entregas" }); }
    return resp(200, { ok: true, gravadas: data });
  }
  if (corpo.transferencia_necessaria) {
    const t = corpo.transferencia_necessaria;
    const pedidoId = Number(t.pedido_id), filOrigem = Number(t.filial_origem), filDestino = Number(t.filial_destino);
    const itens = Array.isArray(t.itens) ? t.itens : [];
    if (!Number.isFinite(pedidoId) || !Number.isFinite(filOrigem) || !Number.isFinite(filDestino) || !itens.length) return resp(400, { erro: "transferencia" });
    const linhas = itens.map((i: any) => ({
      pedido_id: pedidoId, filial_origem: filOrigem, filial_destino: filDestino,
      codigo_mercadoria: Number(i.codigo), descricao: String(i.descricao ?? "").slice(0, 200), quantidade: Number(i.quantidade) || 1,
    })).filter((l: any) => Number.isFinite(l.codigo_mercadoria));
    if (!linhas.length) return resp(400, { erro: "itens" });
    const { data: gravadas, error } = await db.from("wa_transferencias_estoque").insert(linhas).select("id,filial_origem,filial_destino,codigo_mercadoria,descricao,quantidade");
    if (error) { console.error("transferencia", error.message); return resp(500, { erro: "upsert" }); }
    return resp(200, { ok: true, gravadas: gravadas?.length ?? 0 });
  }
  if (Array.isArray(corpo.vendedores)) {
    const linhas = corpo.vendedores.map((v: any) => ({ id: Number(v.id), nome: String(v.nome ?? "").slice(0, 100), atividade: v.atividade ? String(v.atividade).slice(0, 30) : null, filial: num(v.filial), atualizado_em: new Date().toISOString() }))
      .filter((v: any) => Number.isFinite(v.id) && v.nome);
    if (!linhas.length || linhas.length > 500) return resp(400, { erro: "vendedores" });
    const { error } = await db.from("wa_vendedores").upsert(linhas, { onConflict: "id" });
    return error ? resp(500, { erro: "upsert" }) : resp(200, { ok: true, gravados: linhas.length });
  }
  // Fotos: { hashes: true, apos: <product_id> } lista o que já está guardado; { fotos: [{ product_id, hash, jpg }] } grava;
  // { remover: [product_id, ...] } apaga a foto (usado para tirar o ícone cinza de "sem foto").
  if (Array.isArray(corpo.remover)) {
    const ids = corpo.remover.map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
    if (!ids.length || ids.length > 500) return resp(400, { erro: "remover" });
    const rm = await db.storage.from("wa-produtos").remove(ids.map((i: number) => `${i}.jpg`));
    if (rm.error) { console.error("remover foto", rm.error.message); return resp(500, { erro: "storage" }); }
    const { error } = await db.from("wa_produto_fotos").delete().in("product_id", ids);
    return error ? resp(500, { erro: "apagar" }) : resp(200, { ok: true, removidas: ids.length });
  }
  if (corpo.hashes) {
    const { data, error } = await db.from("wa_produto_fotos").select("product_id,hash").gt("product_id", Number(corpo.apos ?? 0)).order("product_id").limit(1000);
    if (error) return resp(500, { erro: "listar" });
    return resp(200, { itens: data });
  }
  if (Array.isArray(corpo.fotos)) {
    if (!corpo.fotos.length || corpo.fotos.length > 20) return resp(400, { erro: "fotos" });
    let gravadas = 0;
    for (const f of corpo.fotos) {
      const id = Number(f.product_id), hash = String(f.hash ?? "");
      let bytes: Uint8Array;
      try { bytes = Uint8Array.from(atob(String(f.jpg ?? "")), (c) => c.charCodeAt(0)); } catch { continue; }
      if (!Number.isFinite(id) || !hash || bytes.length < 100 || bytes.length > 500000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) continue;
      const up = await db.storage.from("wa-produtos").upload(`${id}.jpg`, bytes, { upsert: true, contentType: "image/jpeg", cacheControl: "86400" });
      if (up.error) { console.error("foto", id, up.error.message); continue; }
      await db.from("wa_produto_fotos").upsert({ product_id: id, hash, atualizado_em: new Date().toISOString() });
      gravadas++;
    }
    return resp(200, { ok: true, gravadas });
  }
  // Bairros do Automatiza (robos/produtos/sincronizar_bairros.py): { rodada, bairros: [{codigo,nome,taxa_entrega}] }.
  // Lista pequena (~500): chega inteira numa chamada só; grava e já apaga os que saíram do Automatiza.
  if (Array.isArray(corpo.bairros)) {
    const rodadaB = String(corpo.rodada ?? "");
    if (isNaN(Date.parse(rodadaB))) return resp(400, { erro: "rodada" });
    const linhas = corpo.bairros.slice(0, 5000).map((b: any) => ({
      codigo: Number(b.codigo), nome: String(b.nome ?? "").slice(0, 100),
      taxa_entrega: num(b.taxa_entrega) ?? 0, atualizado_em: rodadaB,
    })).filter((l: any) => Number.isFinite(l.codigo) && l.nome);
    if (!linhas.length) return resp(400, { erro: "bairros" });
    const { error } = await db.from("wa_bairros").upsert(linhas, { onConflict: "codigo" });
    if (error) { console.error("upsert bairros", error.message); return resp(500, { erro: "upsert" }); }
    const { error: errDel, count: apagados } = await db.from("wa_bairros").delete({ count: "exact" }).lt("atualizado_em", rodadaB);
    if (errDel) console.error("apagar bairros", errDel.message);
    return resp(200, { ok: true, gravados: linhas.length, apagados: apagados ?? 0 });
  }
  // Indicações (robos/produtos/sincronizar_indicacoes.py): { rodada, indicacoes: [{product_id,indicado_id,indicado_nome}] }.
  // Lista pequena (cadastro manual no Automatiza, "Produtos alternativos"): chega inteira numa chamada só.
  if (Array.isArray(corpo.indicacoes)) {
    const rodadaI = String(corpo.rodada ?? "");
    if (isNaN(Date.parse(rodadaI))) return resp(400, { erro: "rodada" });
    const linhas = corpo.indicacoes.slice(0, 20000).map((i: any) => ({
      product_id: Number(i.product_id), indicado_id: Number(i.indicado_id),
      indicado_nome: String(i.indicado_nome ?? "").slice(0, 200), atualizado_em: rodadaI,
    })).filter((l: any) => Number.isFinite(l.product_id) && Number.isFinite(l.indicado_id) && l.indicado_nome);
    if (!linhas.length) return resp(400, { erro: "indicacoes" });
    const { error } = await db.from("wa_indicacoes").upsert(linhas, { onConflict: "product_id,indicado_id" });
    if (error) { console.error("upsert indicacoes", error.message); return resp(500, { erro: "upsert" }); }
    const { error: errDel2, count: apagados2 } = await db.from("wa_indicacoes").delete({ count: "exact" }).lt("atualizado_em", rodadaI);
    if (errDel2) console.error("apagar indicacoes", errDel2.message);
    return resp(200, { ok: true, gravados: linhas.length, apagados: apagados2 ?? 0 });
  }

  const rodada = String(corpo.rodada ?? "");
  if (isNaN(Date.parse(rodada))) return resp(400, { erro: "rodada" });

  if (corpo.fim) {
    const total = Number(corpo.total ?? 0);
    const { count } = await db.from("wa_produtos").select("product_id", { count: "exact", head: true }).eq("atualizado_em", rodada);
    if (!total || (count ?? 0) < total * 0.99) {
      console.error("rodada incompleta, nada apagado", count, total);
      return resp(409, { erro: "rodada_incompleta", recebidos: count, total });
    }
    const { error, count: apagados } = await db.from("wa_produtos").delete({ count: "exact" }).lt("atualizado_em", rodada);
    if (error) { console.error("apagar", error.message); return resp(500, { erro: "apagar" }); }
    return resp(200, { ok: true, recebidos: count, apagados });
  }

  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  if (!itens.length || itens.length > 1000) return resp(400, { erro: "itens" });
  const linhas = itens.map((i: any) => ({
    product_id: Number(i.product_id), shop_id: Number(i.shop_id), ean: i.ean ? String(i.ean) : null,
    titulo: String(i.titulo ?? "").slice(0, 300), laboratorio: i.laboratorio ? String(i.laboratorio).slice(0, 120) : null,
    preco: num(i.preco), preco_promo: num(i.preco_promo), estoque: num(i.estoque),
    tarja: i.tarja ? String(i.tarja).slice(0, 60) : null, receita: !!i.receita,
    busca: String(i.busca ?? "").slice(0, 600), atualizado_em: rodada,
  })).filter((l: any) => Number.isFinite(l.product_id) && Number.isFinite(l.shop_id) && l.titulo);
  const { error } = await db.from("wa_produtos").upsert(linhas, { onConflict: "product_id,shop_id" });
  if (error) { console.error("upsert", error.message); return resp(500, { erro: "upsert" }); }
  return resp(200, { ok: true, gravados: linhas.length });
});
