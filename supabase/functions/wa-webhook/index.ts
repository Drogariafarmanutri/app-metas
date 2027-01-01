// Webhook do WhatsApp Cloud API (Meta). Recebe mensagens/status e grava no Supabase.
// Segredos: WA_VERIFY_TOKEN (você inventa, usa na tela da Meta), WA_APP_SECRET (chave secreta do app).
import "../_shared/simulacao.ts";
import { conviteEnviado, conviteFalhou, prepararConvite, voltarAoWhatsApp } from "../_shared/pagina.ts";
import { receberAvisoMeta } from "../_shared/saude.ts";
import { registrarNota } from "./avaliacao.ts";
import { transcrever } from "./transcricao.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const VERIFY_TOKEN = Deno.env.get("WA_VERIFY_TOKEN") ?? "";
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? "";
const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// ---------- Triagem (bot) ----------
// Textos ficam na tabela wa_textos (editáveis sem novo deploy); estes são só reserva.
const TEXTOS_PADRAO: Record<string, string> = {
  habituais_texto: "Enquanto chamamos um atendente, olha só o que você costuma levar com a gente. 😉 Se estiver precisando repor algo, toque no item e eu já coloco no seu pedido. 💚",
  pedido_formulario: "Para agilizar, preencha o formulário rápido com a forma de entrega e o pagamento. É só tocar no botão abaixo. 💚",
  pedido_longo: "Não consegui identificar um produto nessa mensagem, então vou chamar um atendente para te ajudar. 💚",
  audio_entendi: "🎤 Entendi: “{texto}”",
  vip_link: "Que ótimo! 🎉 Aqui está o link do nosso *Grupo VIP de ofertas*:\n{link}\nTe esperamos lá! 💚",
  vip_nao: "Tudo bem! Se mudar de ideia, é só pedir o link do *Grupo VIP* por aqui. 💚",
  avaliacao_obrigado: "Obrigado pela sua avaliação! 💚 Ficamos felizes em atender você.",
  avaliacao_google: "Se puder, conte para outras pessoas como foi, nos avaliando no Google: {link}",
  avaliacao_baixa: "Sentimos muito que a experiência não tenha sido boa. 😔 Já chamei uma pessoa da nossa equipe para falar com você e resolver. Se quiser, pode contar o que aconteceu por aqui.",
  abre: "08:00", fecha: "21:30",
  saudacao: "Olá {nome}! Aqui é a Farmanutri. Como posso te ajudar hoje?",
  menu: "Digite o número da opção:\n1 Consultar preço com Robô (digite ou mande um áudio com o nome do produto)\n2 Falar com um atendente",
  prazo_entrega: "Nosso prazo de entrega é de 50 a 60 minutos. Para a taxa do seu endereço, digite 5.",
  lojas: "Atendemos das {abre} às {fecha}.",
  transfere: "Estou te transferindo para a equipe responsável.",
  pagina_convite: "Você pode esperar por aqui mesmo. 💚 Se preferir, toque no botão abaixo para conversar com a mesma equipe pela página da Farmanutri.",
  fora_horario: "Estamos fora do horário ({abre} às {fecha}). Respondemos assim que abrirmos.",
  invalida: "Não entendi. Digite 1 para consultar preço ou 2 para falar com um atendente.",
  preco_pergunta: "Qual produto você procura?\nDigite ou mande um *áudio* com o *nome* (ex.: dipirona 1g), ou digite o *código de barras*.\n\nPara voltar ao início digite *menu*; para falar com uma pessoa, *atendente*.",
  preco_nao_achou: "Não encontrei esse produto. Confira o nome ou digite o código de barras.\n\nPara falar com uma pessoa digite *atendente*; para voltar ao início, *menu*.",
  preco_rodape: "Para ver a *foto*, digite o *código* do produto (ex.: 54166). Para pôr no carrinho: *add código* (ex.: add 54166). Veja seus itens com *carrinho*. Outro produto? É só digitar o nome. *menu* volta ao início.",
  preco_rodape_unico: "Para pôr no carrinho digite *add* (ou *add 2* para 2 unidades). *carrinho* mostra seus itens e *finalizar* envia o pedido ao atendente. Outro produto? É só digitar o nome. *menu* volta ao início.",
  carrinho_vazio: "Seu carrinho está vazio. Digite o nome de um produto para começar. 🛒",
  carrinho_rodape: "Digite o nome de outro produto para continuar, *remover 1* para tirar o item 1, *limpar* para esvaziar ou *finalizar* para enviar o pedido ao atendente.",
  carrinho_finalizado: "Pedido enviado! 🛒 Um atendente vai confirmar a disponibilidade, o endereço e a forma de pagamento. Os valores são os do nosso catálogo e podem ser ajustados na confirmação.",
  carrinho_ajuda: "Para pôr um produto no carrinho, primeiro consulte o produto e depois digite *add* (ou *add código*, ex.: add 54166; *add 54166 2* para 2 unidades).",
  menu_corpo: "Como posso te ajudar? Toque em uma opção abaixo. 💚",
  invalida_btn: "Não entendi. 🤔 Toque em uma das opções abaixo.",
  preco_pergunta_btn: "Qual produto você procura? Digite ou mande um *áudio* com o *nome* (ex.: dipirona 1g), ou digite o *código de barras*.",
  preco_nao_achou_btn: "Não encontrei esse produto. 🤔 Confira o nome ou digite o *código de barras*, ou escolha uma opção abaixo.",
  preco_unico_rodape_btn: "Outro produto? É só digitar o nome.",
  preco_lista_rodape: "Toque em *Ver produtos* para ver a foto e adicionar ao carrinho. Outro produto? É só digitar o nome.",
  carrinho_rodape_btn: "Para continuar, digite o nome de outro produto. Para tirar um item, digite *remover 1* (número do item).",
  pedido_tipo: "Para fechar o pedido: como você prefere receber? 🛵 *Entrega* ou 🏪 *Retirada* na loja. O valor do frete é informado pelo atendente conforme o seu bairro.",
  pedido_tipo_txt: "Digite *entrega* ou *retirada*.",
  pedido_endereco: "Digite o seu *endereço completo*: rua, número, bairro e um ponto de referência (e o CEP, se souber). Pode mandar tudo numa mensagem só.",
  pedido_endereco_anterior: "Entrego no mesmo endereço da última vez?\n📍 {endereco}",
  pedido_endereco_anterior_txt: "Responda *sim* para usar esse endereço ou *outro* para informar um novo.",
  pedido_cpf: "Quer o *CPF na nota*? É opcional e fica no seu cadastro, assim da próxima vez já saímos direto.",
  pedido_cpf_txt: "Responda *sim* para informar o CPF ou *não* para seguir sem.",
  pedido_cpf_digite: "Digite o seu *CPF* (só os números). Se preferir sem CPF, responda *não*.",
  pedido_cpf_invalido: "Esse CPF não parece válido. Confira os 11 números ou responda *não* para seguir sem CPF.",
  pedido_endereco_curto: "Esse endereço ficou curto. Escreva rua, número e bairro, por favor.",
  pedido_pagamento: "Como você vai pagar? Toque em uma opção.",
  pedido_pagamento_txt: "Como você vai pagar? Digite *pix*, *cartão* ou *dinheiro*.",
  pedido_troco: "Vai precisar de troco? Digite o valor da nota (ex.: 100) ou toque em *Não preciso*.",
  pedido_troco_baixo: "O valor da nota precisa ser maior que o total dos produtos ({total}). Digite de novo ou toque em *Não preciso*.",
  info_botoes: "O que deseja fazer agora?",
  preco_erro: "Não consegui consultar agora. Digite *atendente* para falar com uma pessoa.",
};

async function carregarTextos(): Promise<Record<string, string>> {
  const { data } = await db.from("wa_textos").select("chave, texto");
  return { ...TEXTOS_PADRAO, ...Object.fromEntries((data ?? []).map((t: any) => [t.chave, t.texto])) };
}

function preencher(texto: string, vars: Record<string, string>): string {
  return texto.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

// Horário de Brasília (America/Sao_Paulo), todos os dias.
function dentroDoHorario(abre: string, fecha: string): boolean {
  const hm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  return hm >= abre && hm < fecha;
}

// Brasil: o WhatsApp entrega o número do cliente sem o 9º dígito (55 + DDD + 8 dígitos), mas a Meta
// só aceita enviar para o formato com 9 (55 + DDD + 9 + 8 dígitos). Celulares começam com 6 a 9.
function numeroParaEnvio(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return /^55\d{2}[6-9]\d{7}$/.test(d) ? d.slice(0, 4) + "9" + d.slice(4) : d;
}

async function enviarTexto(conversaId: number, numeroId: string, para: string, texto: string) {
  if (!WA_TOKEN) { console.error("WA_TOKEN ausente: bot não respondeu"); return; }
  const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(para), type: "text", text: { body: texto } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("envio falhou", r.status, JSON.stringify(j)); return; }
  const waId = j.messages?.[0]?.id;
  const agora = new Date().toISOString();
  await db.from("wa_mensagens").insert({
    conversa_id: conversaId, wa_id: waId ?? null, direcao: "saida", origem: "bot", tipo: "text", texto, status_envio: "sent",
  });
  await db.from("wa_conversas").update({ ultima_msg_em: agora }).eq("id", conversaId);
}

// <preco-puro> (sem APIs do Deno: testado à parte)
const brl = (v: number) => "R$ " + v.toFixed(2).replace(".", ",");
function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
const PARADAS = new Set(["quanto", "custa", "custam", "preco", "precos", "valor", "qual", "quais", "tem", "tens", "voce", "vc", "teria", "temos", "existe", "algum", "alguma", "disponivel", "ha", "hoje", "produto", "produtos", "de", "do", "da", "dos", "das",
  "o", "a", "os", "as", "um", "uma", "voces", "vcs", "por", "favor", "gostaria", "saber", "queria", "quero", "preciso", "consulta", "consultar",
  "e", "pra", "para", "me", "na", "no", "ai", "oi", "ola", "bom", "dia", "boa", "tarde", "noite", "esta", "est", "sai", "saber", "ver"]);
// Tira pontuação e palavras de ligação ("quanto custa a dipirona?" -> "dipirona").
function consultaDoTexto(t: string): string {
  const n = normalizar(t).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return n.split(" ").filter((w) => w && !PARADAS.has(w)).join(" ");
}
// Marca conhecida -> princípio ativo (tabela wa_sinonimos, editável na configuração). Só entra em ação quando o nome pedido não acha nada.
async function buscarComSinonimo(q: string): Promise<{ prods: Produto[] | null; usou?: string }> {
  const r = await buscarProdutos(q);
  if (!r || r.length) return { prods: r };
  const palavras = q.split(" ").filter(Boolean);
  const { data: sin } = await db.from("wa_sinonimos").select("marca,ativo").in("marca", palavras);
  const achou = (sin ?? [])[0] as { marca: string; ativo: string } | undefined;
  if (!achou) return { prods: r };
  const nova = palavras.map((w) => (w === achou.marca ? achou.ativo : w)).join(" "); // "viagra 50mg" -> "sildenafila 50mg"
  let r2 = await buscarProdutos(nova);
  if (r2 && !r2.length && nova !== achou.ativo) r2 = await buscarProdutos(achou.ativo); // sem a dosagem pedida, mostra as outras do mesmo ativo
  return r2?.length ? { prods: r2, usou: achou.ativo } : { prods: r };
}
// Vários produtos numa mesma frase ("dipirona e paracetamol", "ibuprofeno, soro e fralda"): separa em consultas individuais.
export function dividirConsulta(bruto: string): string[] {
  const n = normalizar(bruto).replace(/[?!.]+/g, " ");
  const partes = n.split(/\s*(?:,|;|\be\b|\bmais\b|\btambem\b|\balem de\b|\bou\b)\s*/).map((x) => consultaDoTexto(x)).filter((x) => x.length >= 3);
  return [...new Set(partes)].slice(0, 4);
}
type Linha = { product_id: number; shop_id: number; titulo: string; preco: number | null; preco_promo: number | null; estoque: number | null; receita: boolean };
type Produto = { id: number; titulo: string; preco: number | null; promo: number | null; estoque: number; receita: boolean; lojas: number[] };
function agrupar(linhas: Linha[]): Produto[] {
  const m = new Map<number, Linha[]>();
  for (const l of linhas) { const a = m.get(l.product_id); if (a) a.push(l); else m.set(l.product_id, [l]); }
  const out: Produto[] = [];
  for (const [id, ls] of m) {
    const ref = ls.find((l) => l.shop_id === 1) ?? ls[0];
    const promo = ref.preco_promo != null && ref.preco != null && ref.preco_promo > 0 && ref.preco_promo < ref.preco ? Number(ref.preco_promo) : null;
    out.push({ id, titulo: ref.titulo, preco: ref.preco != null ? Number(ref.preco) : null, promo,
      estoque: ls.reduce((a, l) => a + Math.max(0, Number(l.estoque) || 0), 0), receita: !!ref.receita,
      lojas: ls.filter((l) => Number(l.estoque) > 0).map((l) => l.shop_id).sort((a, b) => a - b) });
  }
  // com estoque primeiro (maior estoque total), depois os sem estoque
  return out.sort((a, b) => Number(b.estoque > 0) - Number(a.estoque > 0) || b.estoque - a.estoque || a.titulo.localeCompare(b.titulo, "pt-BR"));
}
function itemTexto(p: Produto): string {
  // Com desconto, mostra o valor cheio e o com desconto, e no final quanto o cliente economiza nessa compra.
  const preco = p.preco == null || p.preco <= 0 ? "valor: consulte um atendente"
    : p.promo != null ? `de ${brl(p.preco)} por *${brl(p.promo)}* (economia de ${brl(p.preco - p.promo)})` : `*${brl(p.preco)}*`;
  const disp = p.estoque > 0 ? "✅ disponível" : "⛔ sem estoque no momento";
  return `*${p.titulo}* (cód. ${p.id})\n${preco} · ${disp}${p.receita ? "\n⚠️ Venda mediante apresentação de receita." : ""}`;
}
// Em quais lojas há o produto (só quando é um produto único): "📍 Temos na Matriz e no Maracanã." Os nomes podem ser editados em wa_textos (loja_1, loja_3...).
const NOMES_LOJAS: Record<number, string> = { 1: "Matriz", 3: "Maracanã", 4: "Interlagos", 6: "UPA (São Geraldo)" };
function lojasLinha(p: Produto, t: Record<string, string>): string {
  if (t.estoque_lojas_ativo === "nao" || p.estoque <= 0 || !p.lojas.length) return "";
  const nomes = p.lojas.map((id) => (t[`loja_${id}`] || NOMES_LOJAS[id] || `Loja ${id}`).trim());
  const lista = nomes.length > 1 ? nomes.slice(0, -1).join(", ") + " e " + nomes[nomes.length - 1] : nomes[0];
  return "\n" + (t.estoque_lojas || "📍 Disponível em: {lojas}").replace(/\{lojas\}/g, lista);
}
function montarRespostaPreco(prods: Produto[], t: Record<string, string>): { texto: string; fotoId: number | null } {
  if (!prods.length) return { texto: t.preco_nao_achou, fotoId: null };
  if (prods.length === 1) return { texto: itemTexto(prods[0]) + lojasLinha(prods[0], t) + "\n\n" + t.preco_rodape_unico, fotoId: prods[0].id };
  const lista = prods.slice(0, 5).map(itemTexto).join("\n\n");
  const mais = prods.length > 5 ? "\n\nHá mais produtos parecidos: digite mais detalhes (marca ou dosagem) para refinar." : "";
  const cab = prods.length > 5 ? "Encontrei vários produtos, estes são os principais:" : `Encontrei ${prods.length} produtos:`;
  return { texto: `${cab}\n\n${lista}${mais}\n\n${t.preco_rodape}`, fotoId: null };
}

// ----- carrinho -----
type ItemCarrinho = { id: number; t: string; p: number; q: number; r?: boolean; pt?: number };
type Comando = { cmd: "add"; codigo: number | null; qtd: number; erro?: boolean } | { cmd: "carrinho" | "limpar" | "finalizar" | "kits" } | { cmd: "remover"; n: number };
// Só reconhece a mensagem inteira como comando, para nome de produto ("limpar pele") não virar comando.
function comandoDoTexto(texto: string): Comando | null {
  const n = normalizar(texto).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(ver |meu )?carrinho$/.test(n)) return { cmd: "carrinho" };
  if (/^(limpar|esvaziar)( carrinho)?$/.test(n)) return { cmd: "limpar" };
  if (/^kits?$|^combos?$/.test(n)) return { cmd: "kits" };
  if (/^(finalizar|fechar|concluir|encerrar)( pedido| compra| carrinho)?$/.test(n)) return { cmd: "finalizar" };
  const rm = n.match(/^(remover|tirar|excluir|retirar) (\d{1,2})$/);
  if (rm) return { cmd: "remover", n: Number(rm[2]) };
  const ad = n.match(/^(add|adicionar|adiciona|incluir|colocar)((?: \d+){0,2})$/);
  if (ad) {
    const nums = ad[2].trim() ? ad[2].trim().split(" ").map(Number) : [];
    let codigo: number | null = null, qtd = 1;
    if (nums.length && nums[0] >= 100) { codigo = nums[0]; if (nums.length > 1) qtd = nums[1]; }
    else if (nums.length === 1) qtd = nums[0];
    else if (nums.length > 1) return { cmd: "add", codigo: null, qtd: 1, erro: true };
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 99) return { cmd: "add", codigo, qtd: 1, erro: true };
    return { cmd: "add", codigo, qtd };
  }
  if (/^(add|adicionar|adiciona|incluir|colocar) /.test(n)) return { cmd: "add", codigo: null, qtd: 1, erro: true };
  return null;
}
const centavos = (v: number) => Math.round(v * 100);
function totalCarrinho(c: ItemCarrinho[]): number { return c.reduce((a, i) => a + centavos(i.p) * i.q, 0) / 100; }
function adicionarAoCarrinho(c: ItemCarrinho[], novo: ItemCarrinho): ItemCarrinho[] | null {
  const out = c.map((i) => ({ ...i }));
  const ex = out.find((i) => i.id === novo.id);
  if (ex) ex.q = Math.min(99, ex.q + novo.q);
  else { if (out.length >= 30) return null; out.push({ ...novo }); }
  return out;
}
function linhasCarrinho(c: ItemCarrinho[]): string {
  return c.map((i, k) => `${k + 1}) ${i.q}x ${i.t} (cód. ${i.id}) — ${brl(i.p)} = ${brl(centavos(i.p) * i.q / 100)}${i.r ? " ⚠️ exige receita" : ""}`).join("\n");
}
function textoCarrinho(c: ItemCarrinho[]): string {
  return `🛒 *Seu carrinho*\n${linhasCarrinho(c)}\n\n*Total: ${brl(totalCarrinho(c))}*`;
}
function textoPedido(c: ItemCarrinho[]): string {
  return `🛒 *Pedido do cliente*\n${linhasCarrinho(c)}\n\n*Total: ${brl(totalCarrinho(c))}*\n(valores do catálogo no momento da escolha; confirmar disponibilidade e preço)`;
}
function precoDoCarrinho(p: Produto): number | null {
  const v = p.promo ?? p.preco;
  return v != null && v > 0 ? v : null;
}

// ----- botões e listas (mensagens interativas do WhatsApp) -----
// Limites da Meta: até 3 botões (título ≤20), lista com até 10 linhas (título ≤24, descrição ≤72), texto ≤1024.
type Botao = { id: string; title: string };
type LinhaLista = { id: string; title: string; description?: string };
type Interativo = { corpo: string; botoes?: Botao[]; lista?: { botao: string; linhas: LinhaLista[] } };
const LIMITE_CORPO = 1024;
const corte = (s: string, n: number) => { const a = [...s]; return a.length <= n ? s : a.slice(0, n - 1).join("").trimEnd() + "…"; };
const B = {
  menu: { id: "menu", title: "Menu inicial" },
  atendente: { id: "m5", title: "Falar c/ atendente" },
  carrinho: { id: "cart", title: "Ver carrinho" },
  catalogo: { id: "cat", title: "📒 Ver catálogo" },
  finalizar: { id: "fin", title: "✅ Finalizar pedido" },
  esvaziar: { id: "lim", title: "🗑 Esvaziar" },
  preco: { id: "m1", title: "Consultar preço" },
};
// A saudação ("... Como posso te ajudar hoje?") e o corpo do menu ("Como posso te ajudar? Toque...") perguntavam a mesma coisa duas vezes:
// quando os dois trazem a pergunta, ela fica só no corpo do menu.
const PERGUNTA_AJUDA = /\s*como posso (?:te |lhe |você )?ajudar[^?!.]*[?!.]?/i;
function semPerguntaRepetida(saudacao: string, corpoMenu: string): string {
  if (!PERGUNTA_AJUDA.test(corpoMenu) || !PERGUNTA_AJUDA.test(saudacao)) return saudacao;
  return saudacao.replace(PERGUNTA_AJUDA, "").trim();
}
function interativoMenu(corpo: string): Interativo {
  return { corpo, botoes: [{ id: "m1", title: "Consultar preço" }, B.catalogo, { id: "m5", title: "Falar c/ atendente" }] };
}
function precoLinha(p: Produto): string {
  const preco = p.preco == null || p.preco <= 0 ? "consulte" : brl(p.promo ?? p.preco);
  return `${preco}${p.estoque > 0 ? "" : " · sem estoque"} · cód. ${p.id}`;
}
function interativoPreco(prods: Produto[], t: Record<string, string>): Interativo {
  if (!prods.length) return { corpo: t.preco_nao_achou_btn, botoes: [B.menu, B.atendente] };
  if (prods.length === 1) {
    const p = prods[0];
    const pode = p.estoque > 0 && precoDoCarrinho(p) != null;
    return { corpo: itemTexto(p) + lojasLinha(p, t) + "\n\n" + t.preco_unico_rodape_btn,
      botoes: pode ? [{ id: `add:${p.id}`, title: "🛒 Adicionar" }, B.carrinho, B.menu] : [B.carrinho, B.menu, B.atendente] };
  }
  const cab = prods.length > 10 ? "Encontrei vários produtos, estes são os principais:" : `Encontrei ${prods.length} produtos:`;
  const rod = (prods.length > 10 ? "\n\nHá mais produtos parecidos: digite marca ou dosagem para refinar." : "") + "\n\n" + t.preco_lista_rodape;
  let itens = "";
  for (const p of prods.slice(0, 5)) {
    const x = (itens ? "\n\n" : "") + itemTexto(p);
    if ((cab + "\n\n" + itens + x + rod).length > 1000) break;
    itens += x;
  }
  return { corpo: itens ? `${cab}\n\n${itens}${rod}` : `${cab}${rod}`,
    lista: { botao: "Ver produtos", linhas: prods.slice(0, 10).map((p) => ({ id: `prod:${p.id}`, title: p.titulo, description: precoLinha(p) })) } };
}
// Resposta de um toque: vira o mesmo texto que o cliente digitaria, ou uma ação com código de produto.
const IDS_TEXTO: Record<string, string> = { m1: "1", m5: "5", menu: "menu", cart: "carrinho", fin: "finalizar", lim: "limpar" };
function idDoInterativo(m: any): string | null {
  return m?.type === "interactive" ? (m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? null) : null;
}
function acaoDoId(id: string | null): { texto?: string; add?: number; precoFinal?: number; prod?: number; pedido?: string } | null {
  if (!id) return null;
  if (/^(ped:[er]|end:[sn]|cpf:[sn]|pag:(PIX|CARTAO|DINHEIRO)|troco:nao)$/.test(id)) return { pedido: id };
  if (Object.prototype.hasOwnProperty.call(IDS_TEXTO, id)) return { texto: IDS_TEXTO[id] };
  // "add:<id>" (preço de catálogo) ou "add:<id>:<centavos>" (preço que o atendente ajustou na mensagem, só pra cima).
  const a = id.match(/^add:(\d{1,9})(?::(\d{1,9}))?$/); if (a) return { add: Number(a[1]), precoFinal: a[2] != null ? Number(a[2]) / 100 : undefined };
  const p = id.match(/^prod:(\d{1,9})$/); if (p) return { prod: Number(p[1]) };
  return null;
}
function payloadInterativo(i: Interativo, fotoLink?: string | null): Record<string, unknown> {
  const body = { text: corte(i.corpo, LIMITE_CORPO) };
  if (i.lista) {
    return { type: "list", body, action: { button: corte(i.lista.botao, 20), sections: [{ title: "Opções", rows: i.lista.linhas.slice(0, 10).map((l) => ({
      id: l.id.slice(0, 200), title: corte(l.title, 24), ...(l.description ? { description: corte(l.description, 72) } : {}) })) }] } };
  }
  return { type: "button", ...(fotoLink ? { header: { type: "image", image: { link: fotoLink } } } : {}), body,
    action: { buttons: (i.botoes ?? []).slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: corte(b.title, 20) } })) } };
}
function resumoInterativo(i: Interativo): string { // aparece no histórico para o atendente saber o que o cliente viu
  return i.lista ? `\n\n▫ Lista "${i.lista.botao}": ${i.lista.linhas.map((l) => l.title).join(" · ")}`
    : `\n\n▫ Botões: ${(i.botoes ?? []).map((b) => b.title).join(" · ")}`;
}

// ----- pedido: entrega/retirada, endereço e pagamento -----
type Pagamento = "PIX" | "CARTAO" | "DINHEIRO";
type EnderecoAnterior = { texto: string; rua?: string | null; numero?: string | null; bairro?: string | null; cep?: string | null; complemento?: string | null; referencia?: string | null; cpf?: string | null; nome?: string | null };
type PedidoRascunho = { passo: "flow" | "tipo" | "endereco_antigo" | "endereco" | "pagto" | "troco" | "cpf" | "cpf_digitar"; entrega?: boolean; endereco?: string; pagamento?: Pagamento; troco?: number | null; anterior?: EnderecoAnterior; usou?: boolean; cpf?: string | null };
const NOME_PAGAMENTO: Record<Pagamento, string> = { PIX: "PIX", CARTAO: "Cartão", DINHEIRO: "Dinheiro" };
function pagamentoDoTexto(texto: string): Pagamento | null {
  const n = normalizar(texto);
  if (/\bpix\b/.test(n)) return "PIX";
  if (/\b(cartao|credito|debito|maquininha)\b/.test(n)) return "CARTAO";
  if (/\b(dinheiro|especie)\b/.test(n)) return "DINHEIRO";
  return null;
}
function tipoDoTexto(texto: string): boolean | null { // true = entrega, false = retirada
  const n = normalizar(texto);
  if (/\b(entrega|entregar|delivery|domicilio)\b/.test(n)) return true;
  if (/\b(retirada|retirar|buscar|busco|vou ai|na loja)\b/.test(n)) return false;
  return null;
}
function simDoTexto(texto: string): boolean { return /^(sim|s|isso|esse|mesmo|o mesmo|esse mesmo|pode|ok|certo|claro|isso mesmo)\b/.test(normalizar(texto)); }
function outroDoTexto(texto: string): boolean { return /^(outro|outra|nao|n|novo|nova|diferente|mudou|mudei)\b/.test(normalizar(texto)); }
function cpfValido(texto: string): string | null {
  const d = texto.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return null;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[n])) return null;
  }
  return d;
}
function semTroco(texto: string): boolean { return /^(nao|n|sem troco|nao preciso|nao precisa|nenhum)\b/.test(normalizar(texto)); }
function valorDoTexto(texto: string): number | null {
  const m = texto.replace(/\./g, "").replace(",", ".").match(/(\d+(?:\.\d{1,2})?)/);
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > 0 && v <= 5000 ? v : null;
}
function resumoEntrega(p: PedidoRascunho): string {
  const forma = p.pagamento ? `Pagamento: ${NOME_PAGAMENTO[p.pagamento]}${p.troco ? ` (troco para ${brl(p.troco)})` : ""}` : "";
  const onde = p.entrega ? `🛵 *Entrega*${p.endereco ? `\nEndereço: ${p.endereco}` : ""}` : "🏪 *Retirada na loja*";
  return [onde, forma].filter(Boolean).join("\n");
}
// </preco-puro>

// Endereço (e dados) da última entrega deste telefone: o cliente que volta só confirma, não digita de novo.
async function enderecoAnterior(telefone: string): Promise<EnderecoAnterior | null> {
  const { data } = await db.from("wa_pedidos").select("endereco_texto,rua,numero,bairro,cep,complemento,referencia,cpf,nome")
    .eq("telefone", telefone).eq("entrega", true).neq("status", "cancelado").order("id", { ascending: false }).limit(5);
  const p = ((data ?? []) as any[]).find((x) => x.rua || (x.endereco_texto && x.endereco_texto.length >= 8));
  if (!p) return null;
  const texto = p.rua ? [p.rua + (p.numero ? `, ${p.numero}` : ""), p.bairro].filter(Boolean).join(" - ") : p.endereco_texto;
  return { texto: String(texto).slice(0, 300), rua: p.rua, numero: p.numero, bairro: p.bairro, cep: p.cep, complemento: p.complemento, referencia: p.referencia, cpf: p.cpf, nome: p.nome };
}

// CPF na nota: só pergunta a quem ainda não é cliente cadastrado e nunca informou CPF. Quem já informou antes não é perguntado de novo.
async function cpfDoCliente(telefone: string): Promise<{ perguntar: boolean; cpf: string | null }> {
  const { data: c } = await db.from("wa_clientes").select("automatiza_codigo").eq("telefone", telefone).maybeSingle();
  if (c?.automatiza_codigo > 1) return { perguntar: false, cpf: null };
  const { data } = await db.from("wa_pedidos").select("cpf").eq("telefone", telefone).not("cpf", "is", null).order("id", { ascending: false }).limit(1);
  const cpf = (data as any[] | null)?.[0]?.cpf ?? null;
  return { perguntar: !cpf, cpf };
}

async function urlFoto(produtoId: number): Promise<string | null> {
  const { data: f } = await db.from("wa_produto_fotos").select("hash").eq("product_id", produtoId).maybeSingle();
  return f ? `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/wa-produtos/${produtoId}.jpg?v=${String(f.hash).slice(0, 8)}` : null;
}

// Envia botões ou lista. Se a Meta recusar (ou o WhatsApp do cliente for muito antigo), usa o envio por texto (fallback).
async function enviarInterativo(conversaId: number, numeroId: string, para: string, i: Interativo, fallback: () => Promise<unknown>, fotoId?: number | null) {
  if (!WA_TOKEN) { console.error("WA_TOKEN ausente: bot não respondeu"); return; }
  if (i.corpo.length > LIMITE_CORPO) { // texto longo: vai como texto normal e os botões vêm logo depois
    await enviarTexto(conversaId, numeroId, para, i.corpo);
    i = { ...i, corpo: "O que deseja fazer agora?" };
    fallback = async () => {};
  }
  const link = fotoId != null && !i.lista ? await urlFoto(fotoId) : null;
  for (const foto of link ? [link, null] : [null]) {
    const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(para), type: "interactive", interactive: payloadInterativo(i, foto) }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("interativo falhou", r.status, JSON.stringify(j)); continue; }
    await db.from("wa_mensagens").insert({
      conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", status_envio: "sent",
      texto: corte(i.corpo, LIMITE_CORPO) + resumoInterativo(i),
      ...(foto ? { tipo: "image", midia_path: `produto/${fotoId}.jpg`, midia_mime: "image/jpeg" } : { tipo: "text" }),
    });
    await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
    return;
  }
  await fallback();
}

// Manda o catálogo nativo do WhatsApp (o que o cliente abre tocando "📒 Ver catálogo" no menu). Usa o catálogo padrão
// já conectado a este número no Commerce Manager/WhatsApp Manager — não precisa dizer qual catálogo é aqui. Só traz
// o que foi sincronizado por wa-sync-produtos (perfumaria/suplementos/higiene; nenhum medicamento, por causa da
// restrição da Meta para venda de medicamento no catálogo).
async function enviarCatalogo(conversaId: number, numeroId: string, telefone: string, texto: string): Promise<boolean> {
  if (!WA_TOKEN) return false;
  const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), type: "interactive", interactive: { type: "catalog_message", body: { text: texto.slice(0, 1024) }, action: { name: "catalog_message" } } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("catálogo recusado pela Meta", r.status, JSON.stringify(j).slice(0, 300)); return false; }
  await db.from("wa_mensagens").insert({ conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "interactive", texto, status_envio: "sent" });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
  return true;
}

async function enviarFoto(conversaId: number, numeroId: string, para: string, produtoId: number, legenda: string): Promise<boolean> {
  if (!WA_TOKEN) return false;
  const link = await urlFoto(produtoId);
  if (!link) return false;
  const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(para), type: "image", image: { link, caption: legenda.slice(0, 1000) } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("foto falhou", r.status, JSON.stringify(j)); return false; }
  await db.from("wa_mensagens").insert({
    conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "image", texto: legenda,
    midia_path: `produto/${produtoId}.jpg`, midia_mime: "image/jpeg", status_envio: "sent",
  });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
  return true;
}

// Consulta o catálogo (wa_produtos, copiado do Automatiza pelo robô) e responde preço, disponibilidade e foto.
const COLS = "product_id,shop_id,titulo,preco,preco_promo,estoque,receita";
async function buscarProdutos(consulta: string): Promise<Produto[] | null> {
  let q = db.from("wa_produtos").select(COLS);
  if (/^\d{8,14}$/.test(consulta)) q = q.eq("ean", consulta);
  else if (/^\d{3,7}$/.test(consulta)) {
    // código do produto (o mesmo do Automatiza); se não existir, cai para a busca por nome
    const { data: porCodigo } = await db.from("wa_produtos").select(COLS).eq("product_id", Number(consulta));
    // Sem estoque em loja nenhuma: não mostra pro cliente (evita oferecer o que não dá pra vender).
    if (porCodigo?.length) return agrupar(porCodigo as Linha[]).filter((p) => p.estoque > 0);
    for (const w of consulta.split(" ")) q = q.ilike("busca", `%${w}%`);
  } else for (const w of consulta.split(" ")) q = q.ilike("busca", `%${w.replace(/[%_\\]/g, "\\$&")}%`);
  const { data, error } = await q.order("titulo").limit(480);
  if (error) { console.error("consulta de preço", error.message); return null; }
  return agrupar((data ?? []) as Linha[]).filter((p) => p.estoque > 0);
}

type Contexto = { atual?: number | null; carrinho?: ItemCarrinho[]; pedido?: PedidoRascunho };
const gravarContexto = (conversaId: number, ctx: Contexto) => db.from("wa_conversas").update({ contexto: ctx }).eq("id", conversaId);

async function mostrarProdutos(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, prods: Produto[], ctx: Contexto) {
  const r = montarRespostaPreco(prods, textos);
  await gravarContexto(conversaId, { ...ctx, atual: prods.length === 1 ? prods[0].id : null }); // "add" sem código usa o último produto único mostrado
  await enviarInterativo(conversaId, numeroId, telefone, interativoPreco(prods, textos), async () => {
    if (r.fotoId != null && await enviarFoto(conversaId, numeroId, telefone, r.fotoId, r.texto)) return;
    await enviarTexto(conversaId, numeroId, telefone, r.texto);
  }, r.fotoId);
}

async function responderPreco(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, consulta: string, ctx: Contexto, bruto?: string, semResultado?: () => Promise<void>) {
  await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversaId);
  const { prods: p0, usou } = await buscarComSinonimo(consulta);
  let prods = p0;
  const antes: string[] = [], notas: string[] = []; // antes = aviso de genérico/similar (vai antes da lista); notas = "não encontrei" (vai por último)
  if (prods === null) { await enviarTexto(conversaId, numeroId, telefone, textos.preco_erro); return; }
  if (usou) antes.push(`Não temos “${consulta}” com esse nome, mas temos genérico/similar com o mesmo princípio ativo (*${usou}*):`);
  if (!prods.length && bruto) { // nada com a frase inteira: talvez o cliente pediu mais de um produto
    const partes = dividirConsulta(bruto);
    if (partes.length >= 2) {
      const juntos: Produto[] = [], faltou: string[] = [];
      for (const q of partes) {
        const { prods: r, usou: u } = await buscarComSinonimo(q);
        if (r === null) { await enviarTexto(conversaId, numeroId, telefone, textos.preco_erro); return; }
        if (!r.length) { faltou.push(q); continue; }
        if (u) antes.push(`Não temos “${q}” com esse nome, mas temos genérico/similar com o mesmo princípio ativo (*${u}*):`);
        for (const p of r.slice(0, 3)) if (!juntos.some((x) => x.id === p.id)) juntos.push(p);
      }
      if (juntos.length) {
        if (faltou.length) notas.push(`⚠️ *Não encontrei:* ${faltou.join(", ")}. Confira o nome ou digite o código de barras.`);
        prods = juntos.slice(0, 10);
      }
    }
  }
  if (!prods.length && semResultado && (bruto ?? "").length >= 90) { // frase longa (conversa solta/áudio) e nada de produto: chama uma pessoa
    await enviarTexto(conversaId, numeroId, telefone, textos.pedido_longo); await semResultado(); return;
  }
  for (const a of antes) await enviarTexto(conversaId, numeroId, telefone, a);
  await mostrarProdutos(conversaId, numeroId, telefone, textos, prods, ctx);
  for (const nota of notas) await enviarTexto(conversaId, numeroId, telefone, nota); // avisos por último, para o cliente não perder
}

// Cliente tocou num produto da lista.
async function responderProdutoPorId(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, id: number, ctx: Contexto) {
  await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversaId);
  const { data } = await db.from("wa_produtos").select(COLS).eq("product_id", id);
  await mostrarProdutos(conversaId, numeroId, telefone, textos, agrupar((data ?? []) as Linha[]).filter((x) => x.id === id), ctx);
}

async function tratarComando(c: Comando, conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, ctx: Contexto, finalizar: () => Promise<void>) {
  const carrinho = ctx.carrinho ?? [];
  const dizer = (x: string) => enviarTexto(conversaId, numeroId, telefone, x);
  const comBotoes = (i: Interativo, fb: string) => enviarInterativo(conversaId, numeroId, telefone, i, () => enviarTexto(conversaId, numeroId, telefone, fb));
  const verCarrinho = (lista: ItemCarrinho[], prefixo = "") => lista.length
    ? comBotoes({ corpo: prefixo + textoCarrinho(lista) + "\n\n" + textos.carrinho_rodape_btn, botoes: [B.finalizar, B.esvaziar, B.menu] },
      prefixo + textoCarrinho(lista) + "\n\n" + textos.carrinho_rodape)
    : dizer(textos.carrinho_vazio);
  const mostrar = () => verCarrinho(carrinho);
  switch (c.cmd) {
    case "carrinho": await mostrar(); return;
    case "kits": await enviarKits(conversaId, numeroId, telefone); return;
    case "limpar": await gravarContexto(conversaId, { ...ctx, carrinho: [] }); await dizer(textos.carrinho_vazio); return;
    case "finalizar":
      if (!carrinho.length) { await dizer(textos.carrinho_vazio); return; }
      await finalizar(); return;
    case "remover": {
      if (c.n < 1 || c.n > carrinho.length) { await dizer("Não achei esse item. Digite *carrinho* para ver os números."); return; }
      const novo = carrinho.filter((_, k) => k !== c.n - 1);
      await gravarContexto(conversaId, { ...ctx, carrinho: novo });
      await verCarrinho(novo);
      return;
    }
    case "add": {
      const id = c.codigo ?? ctx.atual ?? null;
      if (c.erro || id == null) { await dizer(textos.carrinho_ajuda); return; }
      const { data: linhas } = await db.from("wa_produtos").select(COLS).eq("product_id", id);
      const p = agrupar((linhas ?? []) as Linha[]).find((x) => x.id === id);
      if (!p) { await dizer("Não achei o produto de código " + id + ". Confira o código ou digite o nome do produto."); return; }
      const preco = precoDoCarrinho(p);
      if (preco == null) { await dizer("Esse produto está sem valor no catálogo. Digite *atendente* para consultar com uma pessoa."); return; }
      if (p.estoque <= 0) { await dizer(`⛔ *${p.titulo}* está sem estoque no momento, por isso não entrou no carrinho. Digite outro produto ou *atendente*.`); return; }
      const novo = adicionarAoCarrinho(carrinho, { id: p.id, t: p.titulo, p: preco, q: c.qtd, r: p.receita, pt: p.preco ?? preco });
      if (!novo) { await dizer("Seu carrinho chegou ao limite de itens. Digite *finalizar* para enviar o pedido."); return; }
      await gravarContexto(conversaId, { ...ctx, atual: p.id, carrinho: novo });
      const topo = `✅ Adicionado: ${c.qtd}x *${p.titulo}* — ${brl(preco)} cada.\n\n` + textoCarrinho(novo);
      await comBotoes({ corpo: topo + "\n\n" + textos.carrinho_rodape_btn, botoes: [B.finalizar, { id: `add:${p.id}`, title: "➕ Mais 1 unidade" }, B.esvaziar] },
        topo + "\n\n" + textos.carrinho_rodape);
      return;
    }
  }
}

// Cliente montou o carrinho pelo catálogo nativo do WhatsApp (botão "Ver catálogo") e mandou o pedido: m.order.product_items
// traz um retailer_id por item (o "p<product_id>" que a sincronização do catálogo usa) e a quantidade. Mesma validação do
// comando "add" de sempre (preço e estoque na hora, nunca confia no preço que veio do catálogo), só que tudo de uma vez,
// numa mensagem só no final — em vez de uma confirmação por item, que ficaria repetitivo com vários produtos.
async function tratarPedidoCatalogo(itensPedido: { product_retailer_id?: string; quantity?: number }[], conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, ctx: Contexto) {
  let carrinho = ctx.carrinho ?? [];
  const adicionados: string[] = [];
  const faltaram: string[] = [];
  let cheio = false;
  for (const it of (itensPedido ?? []).slice(0, 30)) {
    const id = Number(String(it.product_retailer_id ?? "").replace(/\D/g, ""));
    const qtd = Math.min(99, Math.max(1, Math.trunc(Number(it.quantity) || 1)));
    if (!Number.isInteger(id) || id < 1) continue;
    const { data: linhas } = await db.from("wa_produtos").select(COLS).eq("product_id", id);
    const p = agrupar((linhas ?? []) as Linha[]).find((x) => x.id === id);
    if (!p) { faltaram.push(`código ${id}`); continue; }
    const preco = precoDoCarrinho(p);
    if (preco == null || p.estoque <= 0) { faltaram.push(p.titulo); continue; }
    const novo = adicionarAoCarrinho(carrinho, { id: p.id, t: p.titulo, p: preco, q: qtd, r: p.receita, pt: p.preco ?? preco });
    if (!novo) { cheio = true; break; }
    carrinho = novo;
    adicionados.push(`${qtd}x ${p.titulo}`);
  }
  await gravarContexto(conversaId, { ...ctx, carrinho });
  await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversaId);
  const comBotoes = (i: Interativo, fb: string) => enviarInterativo(conversaId, numeroId, telefone, i, () => enviarTexto(conversaId, numeroId, telefone, fb));
  if (!adicionados.length && !faltaram.length) { await enviarTexto(conversaId, numeroId, telefone, "Não consegui reconhecer os produtos do catálogo. Digite o nome do produto ou *atendente*."); return; }
  let topo = adicionados.length ? `✅ Do catálogo: ${adicionados.join(", ")}.\n\n` : "";
  if (faltaram.length) topo += `⚠️ Não entrou no carrinho: ${faltaram.join(", ")} (sem estoque ou sem preço no momento).\n\n`;
  if (cheio) topo += "⚠️ Seu carrinho chegou ao limite de itens; o restante do pedido do catálogo não entrou.\n\n";
  topo += textoCarrinho(carrinho);
  await comBotoes({ corpo: topo + "\n\n" + textos.carrinho_rodape_btn, botoes: [B.finalizar, B.esvaziar, B.menu] }, topo + "\n\n" + textos.carrinho_rodape);
}

// Kits prontos (#6): o cliente digita "kits" e vê a lista (até 10) com o que tem em cada um e o preço total,
// já calculado na hora pelo preço atual (nunca o preço salvo no cadastro do kit). Tocar num kit adiciona tudo
// de uma vez ao carrinho, igual ao pedido montado pelo catálogo nativo (mesma validação de preço/estoque).
async function kitsAtivos(): Promise<{ id: number; nome: string; itens: { product_id: number; qtd: number }[] }[]> {
  const { data } = await db.from("wa_kits").select("id,nome,itens").eq("ativo", true).order("ordem").order("id").limit(10);
  return (data ?? []) as any[];
}
async function enviarKits(conversaId: number, numeroId: string, telefone: string) {
  const dizer = (x: string) => enviarTexto(conversaId, numeroId, telefone, x);
  const kits = await kitsAtivos();
  if (!kits.length) { await dizer("No momento não temos nenhum kit pronto. Digite o nome do produto que você procura. 🔎"); return; }
  const idsProduto = [...new Set(kits.flatMap((k) => k.itens.map((i) => i.product_id)))];
  const { data: linhas } = await db.from("wa_produtos").select(COLS).in("product_id", idsProduto);
  const prods = new Map(agrupar((linhas ?? []) as Linha[]).map((p) => [p.id, p]));
  const lista: LinhaLista[] = [];
  for (const k of kits) {
    let total = 0, faltou = false;
    for (const it of k.itens) {
      const p = prods.get(it.product_id);
      const preco = p ? precoDoCarrinho(p) : null;
      if (!p || preco == null || p.estoque <= 0) { faltou = true; break; }
      total += preco * Math.max(1, it.qtd || 1);
    }
    if (faltou) continue; // kit com item em falta não aparece (evita frustrar o cliente)
    lista.push({ id: `kit:${k.id}`, title: k.nome.slice(0, 24), description: `${k.itens.length} item(ns) · ${brl(total)}` });
  }
  if (!lista.length) { await dizer("Os kits estão temporariamente indisponíveis (sem estoque). Digite o nome do produto que você procura. 🔎"); return; }
  const corpo = "🧺 *Kits prontos* — toque num kit para colocar tudo no seu carrinho de uma vez:";
  await enviarInterativo(conversaId, numeroId, telefone, { corpo, lista: { botao: "Ver kits", linhas: lista } },
    () => enviarTexto(conversaId, numeroId, telefone, corpo + "\n\n" + lista.map((l) => `• ${l.title} — ${l.description}`).join("\n")));
}
async function tratarKit(kitId: number, conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, ctx: Contexto) {
  const { data: k } = await db.from("wa_kits").select("id,nome,itens").eq("id", kitId).eq("ativo", true).maybeSingle();
  const comBotoes = (i: Interativo, fb: string) => enviarInterativo(conversaId, numeroId, telefone, i, () => enviarTexto(conversaId, numeroId, telefone, fb));
  if (!k) { await enviarTexto(conversaId, numeroId, telefone, "Esse kit não está mais disponível. Digite *kits* para ver os atuais."); return; }
  let carrinho = ctx.carrinho ?? [];
  const adicionados: string[] = [];
  const faltaram: string[] = [];
  let cheio = false;
  const itens = (k.itens ?? []) as { product_id: number; qtd: number }[];
  for (const it of itens.slice(0, 30)) {
    const qtd = Math.min(99, Math.max(1, Math.trunc(Number(it.qtd) || 1)));
    const { data: linhas } = await db.from("wa_produtos").select(COLS).eq("product_id", it.product_id);
    const p = agrupar((linhas ?? []) as Linha[]).find((x) => x.id === it.product_id);
    if (!p) { faltaram.push(`código ${it.product_id}`); continue; }
    const preco = precoDoCarrinho(p);
    if (preco == null || p.estoque <= 0) { faltaram.push(p.titulo); continue; }
    const novo = adicionarAoCarrinho(carrinho, { id: p.id, t: p.titulo, p: preco, q: qtd, r: p.receita, pt: p.preco ?? preco });
    if (!novo) { cheio = true; break; }
    carrinho = novo;
    adicionados.push(`${qtd}x ${p.titulo}`);
  }
  await gravarContexto(conversaId, { ...ctx, carrinho });
  await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversaId);
  let topo = adicionados.length ? `✅ Do *${k.nome}*: ${adicionados.join(", ")}.\n\n` : `⚠️ O *${k.nome}* ficou indisponível agora.\n\n`;
  if (faltaram.length) topo += `⚠️ Não entrou no carrinho: ${faltaram.join(", ")} (sem estoque ou sem preço no momento).\n\n`;
  if (cheio) topo += "⚠️ Seu carrinho chegou ao limite de itens; o restante do kit não entrou.\n\n";
  topo += textoCarrinho(carrinho);
  await comBotoes({ corpo: topo + "\n\n" + textos.carrinho_rodape_btn, botoes: [B.finalizar, B.esvaziar, B.menu] }, topo + "\n\n" + textos.carrinho_rodape);
}

function opcaoDoMenu(texto: string | null): string | null {
  const t = (texto ?? "").trim().toLowerCase();
  if (/^1\b/.test(t)) return "1";
  if (/^[25]\b/.test(t)) return "5";
  if (/\b(atendente|humano|vendedor|pessoa)\b/.test(t)) return "5";
  // Entrega/taxa, horário e exames: quem responde é uma pessoa.
  if (/\b(entrega|taxa|frete|hor[aá]rio|abre|aberto|endere[cç]o|loja|exame|teste|covid|servi[cç]o|beta)\b/.test(t)) return "5";
  if (/\b(pre[cç]o|valor|quanto|produto|tem )/.test(t)) return "1";
  return null;
}

// Um único envio: o aviso de sempre + botão "Abrir atendimento". Devolve false se este cliente não recebe o convite ou se a Meta recusar.
async function convidarParaPagina(conversaId: number, numeroId: string, telefone: string, aviso: string, convite: string): Promise<boolean> {
  if (!WA_TOKEN) return false;
  const para = numeroParaEnvio(telefone), texto = `${aviso}\n\n${convite}`;
  const c = await prepararConvite({ conversaId, numeroId, telefone, para, texto });
  if (!c) return false;
  const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "interactive", interactive: c.interactive }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("convite da página recusado", r.status, JSON.stringify(j).slice(0, 300)); await conviteFalhou(c.sessaoId); return false; }
  await db.from("wa_mensagens").insert({ conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: texto + "\n\n▫ Botão: Abrir atendimento (página da Farmanutri)", status_envio: "sent" });
  await conviteEnviado(c.sessaoId);
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
  return true;
}

async function encaminhar(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, vars: Record<string, string>) {
  await db.from("wa_conversas").update({ status: "fila", setor: "televendas", etapa: "encaminhada" }).eq("id", conversaId);
  let msg = preencher(textos.transfere, vars);
  const aberto = dentroDoHorario(textos.abre, textos.fecha);
  if (!aberto) msg += "\n\n" + preencher(textos.fora_horario, vars);
  // Com o atendimento pela página ligado para este número, o mesmo aviso leva o convite (opcional). Fora do horário não convida.
  let convidou = false;
  if (aberto) { try { convidou = await convidarParaPagina(conversaId, numeroId, telefone, msg, preencher(textos.pagina_convite, vars)); } catch (e) { console.error("pagina: convite", String(e)); } }
  if (!convidou) await enviarTexto(conversaId, numeroId, telefone, msg);
  try { await enviarHabituais(conversaId, numeroId, telefone, textos); } catch (e) { console.error("habituais", String(e)); }
}

// Enquanto o vendedor é chamado: lista com o que o cliente costuma comprar (histórico do Automatiza, enviado pelo robô de habituais).
// Só uma vez por conversa; fora receita/controlados e itens sem estoque; tocar num item inclui no pedido (mesmo fluxo de "add:").
async function enviarHabituais(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>) {
  const { data: on } = await db.from("wa_config").select("valor").eq("chave", "habituais_ativo").maybeSingle();
  if (String(on?.valor ?? "sim") === "nao") return;
  const { data: h } = await db.from("wa_habituais").select("itens").eq("telefone", telefone).maybeSingle();
  const itens: any[] = Array.isArray(h?.itens) ? h.itens : [];
  if (!itens.length) return;
  const { data: marca } = await db.from("wa_conversas").update({ enviou_habituais_em: new Date().toISOString() }).eq("id", conversaId).is("enviou_habituais_em", null).select("id");
  if (!marca?.length) return; // já enviou nesta conversa
  const { data: linhas } = await db.from("wa_produtos").select(COLS).in("product_id", itens.map((i) => i.product_id));
  const prods = new Map(agrupar((linhas ?? []) as Linha[]).map((p) => [p.id, p]));
  const lista: { id: string; title: string; description: string }[] = [];
  for (const i of itens) {
    const p = prods.get(i.product_id);
    if (!p || p.receita || p.estoque <= 0 || precoDoCarrinho(p) == null) continue;
    lista.push({ id: `add:${p.id}`, title: p.titulo, description: `${brl(precoDoCarrinho(p)!)} · você já levou ${i.compras}x` });
    if (lista.length >= 6) break;
  }
  if (!lista.length) return;
  const corpo = textos.habituais_texto;
  await enviarInterativo(conversaId, numeroId, telefone, { corpo, lista: { botao: "Ver produtos", linhas: lista } },
    () => enviarTexto(conversaId, numeroId, telefone, corpo + "\n\n" + lista.map((l) => `• ${l.title}`).join("\n")));
}

// ----- formulário (WhatsApp Flow) -----
// Envia o formulário de pedido se houver Flow cadastrado (wa_config flow_pedido_id). Falhou ou não configurado: devolve false e o bot usa as perguntas.
async function enviarFormulario(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>): Promise<boolean> {
  if (!WA_TOKEN) return false;
  const { data: cfg } = await db.from("wa_config").select("chave,valor").in("chave", ["flow_pedido_id", "flow_pedido_rascunho"]);
  const c: Record<string, string> = Object.fromEntries((cfg ?? []).map((x: any) => [x.chave, String(x.valor ?? "")]));
  if (!/^\d{5,25}$/.test(c.flow_pedido_id ?? "")) return false;
  const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(telefone), type: "interactive", interactive: { type: "flow", body: { text: corte(textos.pedido_formulario, 1000) },
      action: { name: "flow", parameters: { flow_message_version: "3", flow_token: `pedido-${conversaId}`, flow_id: c.flow_pedido_id, flow_cta: "Preencher pedido", flow_action: "navigate",
        flow_action_payload: { screen: "PEDIDO" }, ...(c.flow_pedido_rascunho === "sim" ? { mode: "draft" } : {}) } } } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("formulário recusado", r.status, JSON.stringify(j).slice(0, 300)); return false; }
  await db.from("wa_mensagens").insert({ conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: textos.pedido_formulario + "\n\n▫ Formulário: Preencher pedido", status_envio: "sent" });
  await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
  return true;
}
// Lê as respostas do formulário (response_json). Devolve null se faltar o essencial (entrega/retirada e pagamento válidos).
// bairro vem do Dropdown dinâmico (bairro_opcoes, vindo do wa-flow-endereco): o "id" escolhido é o código do bairro no
// Automatiza (wa_bairros.codigo), não o nome — por isso pedidoBairroNome() resolve o nome certinho (ou usa
// bairro_manual, pra quem não achou o bairro na lista e digitou à mão).
export function lerFormulario(bruto: unknown): { entrega: boolean; pagamento: Pagamento; troco: number | null; rua: string | null; numero: string | null; bairroCodigoOuTexto: string | null; bairroManual: string | null; cep: string | null; complemento: string | null; referencia: string | null } | null {
  let j: any; try { j = typeof bruto === "string" ? JSON.parse(bruto) : bruto; } catch { return null; }
  if (!j || typeof j !== "object") return null;
  const limpa = (v: unknown, n: number) => { const x = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n); return x || null; };
  const tipo = String(j.tipo ?? "").toLowerCase(), pag = String(j.pagamento ?? "").toUpperCase();
  if (tipo !== "entrega" && tipo !== "retirada") return null;
  if (pag !== "PIX" && pag !== "CARTAO" && pag !== "DINHEIRO") return null;
  const rua = limpa(j.rua, 120), numero = limpa(j.numero, 20), bairroCodigoOuTexto = limpa(j.bairro, 80), bairroManual = limpa(j.bairro_manual, 80),
    complemento = limpa(j.complemento, 80), referencia = limpa(j.referencia, 120);
  const cepD = String(j.cep ?? "").replace(/\D/g, ""), cep = cepD.length === 8 ? cepD : null;
  const troco = pag === "DINHEIRO" && j.troco ? valorDoTexto(String(j.troco)) : null;
  return { entrega: tipo === "entrega", pagamento: pag as Pagamento, troco, rua, numero, bairroCodigoOuTexto, bairroManual, cep, complemento, referencia };
}
// Resolve o bairro escolhido no Dropdown (código do wa_bairros) para o nome certinho; sem escolha, usa o que a
// pessoa digitou à mão (bairro_manual) — pode ser null se não preencheu nenhum dos dois.
async function pedidoBairroNome(codigoOuTexto: string | null, manual: string | null): Promise<string | null> {
  if (codigoOuTexto && /^\d+$/.test(codigoOuTexto)) {
    const { data } = await db.from("wa_bairros").select("nome").eq("codigo", Number(codigoOuTexto)).maybeSingle();
    if (data?.nome) return data.nome;
  }
  return codigoOuTexto || manual || null;
}
function textoEndereco(rua: string | null, numero: string | null, bairro: string | null, complemento: string | null, referencia: string | null, cep: string | null): string {
  return [rua && numero ? `${rua}, ${numero}` : rua ?? numero, bairro, complemento, referencia ? `ref.: ${referencia}` : null, cep ? `CEP ${cep}` : null].filter(Boolean).join(" - ");
}

// Cliente em atendimento (fila ou com vendedor) tocou em "Quero este"/lista de produtos: o item entra no pedido em revisão do atendente
// (mesmas regras de preço do atendente: promoção quando houver, estoque somado das lojas) e o cliente recebe a confirmação.
async function incluirNoPedidoDoAtendente(conversaId: number, numeroId: string, telefone: string, nome: string | null, produtoId: number, precoFinal?: number) {
  const dizer = (x: string) => enviarTexto(conversaId, numeroId, telefone, x);
  const { data: linhas } = await db.from("wa_produtos").select(COLS).eq("product_id", produtoId);
  const p = agrupar((linhas ?? []) as Linha[]).find((x) => x.id === produtoId);
  if (!p) { await dizer("Não achei esse produto agora. Um atendente vai te ajudar. 💚"); return; }
  let preco = precoDoCarrinho(p);
  if (preco == null) { await dizer(`*${p.titulo}* está sem valor no catálogo. O atendente confirma com você. 💚`); return; }
  // Preço que o atendente ajustou (só pra cima) na mensagem que trouxe este botão — veja o id "add:<id>:<centavos>".
  if (precoFinal != null && Number.isFinite(precoFinal) && precoFinal > preco) preco = Math.round(precoFinal * 100) / 100;
  if (p.estoque <= 0) { await dizer(`⛔ *${p.titulo}* está sem estoque no momento. O atendente pode sugerir outra opção.`); return; }
  const novo = { id: p.id, t: p.titulo, p: preco, q: 1, r: p.receita, pt: p.preco ?? preco };
  const soma = (itens: any[], frete: number | null) => (itens.reduce((a, i) => a + Math.round(i.p * 100) * i.q, 0) + Math.round((frete ?? 0) * 100)) / 100;
  const { data: aberto } = await db.from("wa_pedidos").select("id,itens,frete").eq("conversa_id", conversaId).in("status", ["aguardando", "erro"]).order("id", { ascending: false }).limit(1);
  const ped = aberto?.[0];
  const agora = new Date().toISOString();
  let itens: any[];
  if (!ped) {
    const { data: h } = await db.from("wa_pedidos").select("nome,cpf,rua,numero,bairro,cep,cidade,uf,complemento,referencia,endereco_texto").eq("telefone", telefone).eq("entrega", true).neq("status", "cancelado").order("id", { ascending: false }).limit(5);
    const ant: any = (h ?? []).find((x: any) => x.rua || x.endereco_texto) ?? null;
    const herdado = ant ? { rua: ant.rua, numero: ant.numero, bairro: ant.bairro, cep: ant.cep, cidade: ant.cidade, uf: ant.uf, complemento: ant.complemento, referencia: ant.referencia, endereco_texto: ant.endereco_texto, cpf: ant.cpf } : {};
    itens = [novo];
    const { error } = await db.from("wa_pedidos").insert({ conversa_id: conversaId, entrega: true, ...herdado, nome: ant?.nome ?? nome ?? null, telefone, itens, total: soma(itens, null) });
    if (error) { console.error("pedido do cliente", error.message); await dizer("Não consegui incluir agora. O atendente já vai te ajudar. 💚"); return; }
  } else {
    itens = ((ped.itens ?? []) as any[]).map((i) => ({ ...i }));
    const ex = itens.find((i) => i.id === p.id);
    if (ex) ex.q = Math.min(99, ex.q + 1);
    else { if (itens.length >= 30) { await dizer("Seu pedido já está grande. O atendente continua daqui. 💚"); return; } itens.push(novo); }
    const { data: l } = await db.from("wa_pedidos").update({ itens, total: soma(itens, ped.frete != null ? Number(ped.frete) : null), atualizado_em: agora }).eq("id", ped.id).in("status", ["aguardando", "erro"]).select("id");
    if (!l?.length) { await dizer("Seu pedido já foi enviado. O atendente confirma os próximos itens com você. 💚"); return; }
  }
  const total = itens.reduce((a, i) => a + i.p * i.q, 0);
  const linhasPedido = itens.map((i) => `• ${i.q}x ${i.t} — ${brl(i.p * i.q)}`).join("\n");
  await dizer(`✅ Incluí *${p.titulo}* no seu pedido.\n\n🛒 *Seu pedido até agora*\n${linhasPedido}\n\n*Total parcial: ${brl(total)}* (o frete, se houver, o atendente informa)\n\nO atendente já vê e continua com você. Pode escolher mais itens ou me dizer o que falta. 💚`);
}

// Resultado do jogo: vídeo curto (hospedado no GitHub Pages, pasta jogo/) com o texto como legenda; se o vídeo falhar, vai só o texto.
const VIDEO_JOGO = "https://drogariafarmanutri.github.io/app-metas/jogo/";
async function enviarVideoJogo(conversaId: number, numeroId: string, para: string, arquivo: string, legenda: string) {
  try {
    const r = await fetch(`https://graph.facebook.com/v21.0/${numeroId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: numeroParaEnvio(para), type: "video", video: { link: `${VIDEO_JOGO}${arquivo}.mp4`, caption: legenda.slice(0, 1000) } }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      await db.from("wa_mensagens").insert({ conversa_id: conversaId, wa_id: j.messages?.[0]?.id ?? null, direcao: "saida", origem: "bot", tipo: "text", texto: "🎬 [animação da caixa]\n" + legenda, status_envio: "sent" });
      await db.from("wa_conversas").update({ ultima_msg_em: new Date().toISOString() }).eq("id", conversaId);
      return;
    }
    console.error("video do jogo falhou", r.status, JSON.stringify(j));
  } catch (e) { console.error("video do jogo", String(e)); }
  await enviarTexto(conversaId, numeroId, para, legenda);
}

// ----- jogo das caixas: o cliente toca numa caixa (id "jogo:<jogada>:<caixa>") e o banco sorteia -----
function dataBr(iso: string): string { return iso.split("-").reverse().join("/"); }
async function jogarCaixa(conversaId: number, numeroId: string, telefone: string, id: string) {
  const mt = id.match(/^jogo:(\d{1,12}):([123])$/); if (!mt) return;
  const dizer = (x: string) => enviarTexto(conversaId, numeroId, telefone, x);
  const { data: j } = await db.from("wa_jogadas").select("id,telefone,status,ganhou,origem").eq("id", Number(mt[1])).maybeSingle();
  if (!j || j.telefone !== telefone) return;
  const novo = j.origem === "novo_cliente";
  if (j.status === "jogado") { await dizer(novo ? "Você já abriu a sua caixa. 😉 Se ganhou, o cupom vale na sua compra por aqui!" : "Você já abriu a sua caixa dessa vez. 😉 Na próxima compra você ganha outra chance!"); return; }
  const { data: r, error } = await db.rpc("wa_jogo_jogar", { p_jogada: j.id, p_caixa: Number(mt[2]) });
  if (error || !r || r.erro) { console.error("jogo", error?.message ?? r?.erro); await dizer("Não consegui abrir a caixa agora. Tente de novo em instantes. 💚"); return; }
  const ret = { novo };
  if (r.ganhou) {
    const pct = String(Number(r.pct)).replace(".", ",");
    await enviarVideoJogo(conversaId, numeroId, telefone, Number.isInteger(Number(r.pct)) && Number(r.pct) >= 1 && Number(r.pct) <= 30 && ![21,22,23,24,26,27,28,29].includes(Number(r.pct)) ? `ganhou-${Number(r.pct)}` : "ganhou", `🎉 *PARABÉNS!* A caixa ${mt[2]} tinha um prêmio: *${pct}% de desconto* ${novo ? "na sua primeira compra aqui pelo WhatsApp" : "na sua próxima compra aqui pelo WhatsApp"}!\n\n✅ Válido até ${dataBr(r.validade)}\n🛒 Compras a partir de ${brl(Number(r.venda_minima))} (fraldas e leites não entram)\n\n${novo ? "Já pode fazer o seu pedido agora mesmo: o desconto é aplicado quando o atendente fechar o pedido. 💚" : "O desconto é aplicado automaticamente quando o atendente fechar o seu pedido. 💚"}`);
  } else {
    if (r.encerrado) await dizer("Essa promoção já foi encerrada. 💚 Obrigado por participar!");
    else await enviarVideoJogo(conversaId, numeroId, telefone, "vazia", `😅 A caixa ${mt[2]} estava vazia desta vez... Mas toda compra dá uma nova chance. Até a próxima! 💚`);
  }
  return ret;
}

// Menu inicial (usado depois do jogo do cliente novo, para ele já poder comprar).
async function menuInicial(conversaId: number, numeroId: string, telefone: string) {
  const textos = await carregarTextos();
  await enviarInterativo(conversaId, numeroId, telefone, interativoMenu(textos.menu_corpo), () => enviarTexto(conversaId, numeroId, telefone, textos.menu));
  await db.from("wa_conversas").update({ etapa: "menu" }).eq("id", conversaId);
}

// Campanha de cliente novo: a 1ª mensagem (vinda do QR code) abre o jogo das caixas. Devolve true se tratou a mensagem.
async function campanhaNovoCliente(conversaId: number, numeroId: string, telefone: string, nome: string | null, texto: string | null, soComChave = false): Promise<boolean> {
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const { data: jogo } = await db.from("wa_jogos").select("id,premios,premios_dados,palavra_chave,validade_dias").eq("tipo", "novo_cliente").eq("ativo", true).lte("inicio", hoje).gte("fim", hoje).maybeSingle();
  if (!jogo || jogo.premios_dados >= jogo.premios) return false;
  const chave = normalizar(jogo.palavra_chave ?? "");
  if (soComChave && !chave) return false; // conversa já em andamento: só abre com a palavra do QR
  if (chave && !normalizar(texto ?? "").includes(chave)) return false;
  const [{ data: cli }, { data: ped }, { data: jog }] = await Promise.all([
    db.from("wa_clientes").select("automatiza_codigo").eq("telefone", telefone).maybeSingle(),
    db.from("wa_pedidos").select("id").eq("telefone", telefone).neq("status", "cancelado").limit(1),
    db.from("wa_jogadas").select("id").eq("jogo_id", jogo.id).eq("telefone", telefone).eq("origem", "novo_cliente").limit(1),
  ]);
  if ((cli?.automatiza_codigo ?? 0) > 1 || ped?.length || jog?.length) return false; // já é cliente (ou já jogou): segue o atendimento normal
  const { data: jj, error } = await db.from("wa_jogadas").insert({ jogo_id: jogo.id, telefone, conversa_id: conversaId, origem: "novo_cliente" }).select("id").single();
  if (error || !jj) { console.error("campanhaNovoCliente: falha ao gravar jogada", error?.message); return false; }
  const corpo = `Olá${nome ? ", " + nome.split(/\s+/)[0] : ""}! Seja bem-vindo(a) à Farmanutri! 💚\n🎁 Você ganhou uma jogada na *Caixa Surpresa*: escolha uma das 3 caixas e pode levar um desconto na sua primeira compra!`;
  await enviarInterativo(conversaId, numeroId, telefone, { corpo, botoes: [1, 2, 3].map((n) => ({ id: `jogo:${jj.id}:${n}`, title: `📦 Caixa ${n}` })) }, () => enviarTexto(conversaId, numeroId, telefone, corpo + "\n\n(Se os botões não aparecerem, um atendente já vai te ajudar.)"));
  await db.from("wa_conversas").update({ etapa: "menu" }).eq("id", conversaId);
  return true;
}

async function triagem(conversa: { id: number; status: string; etapa: string; contexto?: Contexto | null }, numeroId: string, telefone: string, nome: string | null, m: any) {
  const idJogo = idDoInterativo(m);
  if (idJogo && idJogo.startsWith("jogo:")) {
    const r = await jogarCaixa(conversa.id, numeroId, telefone, idJogo);
    if (r?.novo && conversa.status === "bot") { // cliente novo: depois da caixa aparece o menu para comprar
      await new Promise((ok) => setTimeout(ok, 7000)); // o vídeo (≈5 s) é baixado pelo WhatsApp depois do texto: espera acabar para o menu não chegar antes
      await menuInicial(conversa.id, numeroId, telefone);
    }
    return;
  }
  // Cliente novo vindo do QR: abre o jogo mesmo que já exista conversa aberta (só com a palavra-chave se a conversa não for nova)
  if (m.type === "text" && await campanhaNovoCliente(conversa.id, numeroId, telefone, nome, textoDa(m), conversa.etapa !== "novo")) return;
  if (idJogo === "vip:sim" || idJogo === "vip:nao") { // resposta ao convite do Grupo VIP de ofertas
    const tx = await carregarTextos();
    const { data: ct } = await db.from("wa_contatos").select("id,grupo_vip_recusas").eq("telefone", telefone).maybeSingle();
    if (idJogo === "vip:sim") {
      const { data: l } = await db.from("wa_config").select("valor").eq("chave", "grupo_vip_link").maybeSingle();
      const link = String(l?.valor ?? "");
      if (!/^https:\/\/\S+$/.test(link)) return;
      await enviarTexto(conversa.id, numeroId, telefone, preencher(tx.vip_link, { link }));
      if (ct) await db.from("wa_contatos").update({ grupo_vip_entrou_em: new Date().toISOString() }).eq("id", ct.id);
    } else {
      await enviarTexto(conversa.id, numeroId, telefone, tx.vip_nao);
      if (ct) await db.from("wa_contatos").update({ grupo_vip_recusas: (ct.grupo_vip_recusas ?? 0) + 1 }).eq("id", ct.id);
    }
    return;
  }
  if (idJogo && idJogo.startsWith("nota:")) { // resposta da avaliação do pedido
    const [, ped, n] = idJogo.split(":");
    const r = await registrarNota(db, Number(ped), Number(n), telefone);
    if (r.resultado === "invalida") return;
    const tx = await carregarTextos();
    if (r.resultado === "ok" && r.baixa) {
      await enviarTexto(conversa.id, numeroId, telefone, tx.avaliacao_baixa);
      if (conversa.status === "bot") await db.from("wa_conversas").update({ status: "fila", setor: "televendas", etapa: "encaminhada", ultima_msg_em: new Date().toISOString() }).eq("id", conversa.id);
      return;
    }
    await enviarTexto(conversa.id, numeroId, telefone, tx.avaliacao_obrigado);
    if (r.google) await enviarTexto(conversa.id, numeroId, telefone, preencher(tx.avaliacao_google, { link: r.google }));
    return;
  }
  if (conversa.status !== "bot") { // já está na fila ou com vendedor: o bot só trata o toque em "Quero este"/lista de produtos
    const a = acaoDoId(idDoInterativo(m));
    if (a?.add != null) await incluirNoPedidoDoAtendente(conversa.id, numeroId, telefone, nome, a.add, a.precoFinal);
    return;
  }
  const textos = await carregarTextos();
  const { data: cli } = await db.from("wa_clientes").select("nome").eq("telefone", telefone).maybeSingle();
  const nomeConhecido: string | null = cli?.nome ?? null; // cliente já cadastrado no Automatiza: cumprimenta pelo nome
  const vars = { nome: nomeConhecido ?? nome ?? "", abre: textos.abre, fecha: textos.fecha };
  const acao = acaoDoId(idDoInterativo(m)); // toque em botão/lista
  const t = acao?.texto ?? textoDa(m);
  const comBotoes = (i: Interativo, fb: string) => enviarInterativo(conversa.id, numeroId, telefone, i, () => enviarTexto(conversa.id, numeroId, telefone, fb));
  const cumprimento = preencher(textos.saudacao, vars).replace(/\s+!/, "!");

  const ctx: Contexto = conversa.contexto ?? {};
  // Ao passar para uma pessoa, leva o carrinho junto (aparece como mensagem do robô no histórico).
  const passarParaPessoa = async () => {
    const carrinho = ctx.carrinho ?? [];
    if (carrinho.length) {
      await enviarTexto(conversa.id, numeroId, telefone, textoPedido(carrinho));
      await gravarContexto(conversa.id, { ...ctx, carrinho: [] });
    }
    await encaminhar(conversa.id, numeroId, telefone, textos, vars);
  };
  // "finalizar": em vez de enviar já, pergunta entrega/retirada, endereço e pagamento (passos em ctx.pedido).
  const botoesPagamento = [{ id: "pag:PIX", title: "PIX" }, { id: "pag:CARTAO", title: "Cartão" }, { id: "pag:DINHEIRO", title: "Dinheiro" }];
  const salvarPedido = (ped: PedidoRascunho) => { ctx.pedido = ped; return gravarContexto(conversa.id, { ...ctx, pedido: ped }); };
  const perguntarTipo = () => comBotoes({ corpo: textos.pedido_tipo, botoes: [{ id: "ped:e", title: "🛵 Entrega" }, { id: "ped:r", title: "🏪 Retirada" }, B.carrinho] }, textos.pedido_tipo + " " + textos.pedido_tipo_txt);
  const perguntarPagamento = () => comBotoes({ corpo: textos.pedido_pagamento, botoes: botoesPagamento }, textos.pedido_pagamento_txt);
  const perguntarTroco = () => comBotoes({ corpo: textos.pedido_troco, botoes: [{ id: "troco:nao", title: "Não preciso" }] }, textos.pedido_troco);
  const finalizarPedido = async () => {
    await db.from("wa_conversas").update({ etapa: "pedido" }).eq("id", conversa.id);
    // Formulário (WhatsApp Flow): só para quem ainda não tem endereço salvo; quem já pediu antes só confirma o endereço, que é mais rápido.
    if (!(await enderecoAnterior(telefone)) && await enviarFormulario(conversa.id, numeroId, telefone, textos)) { await salvarPedido({ passo: "flow" }); return; }
    await salvarPedido({ passo: "tipo" });
    await perguntarTipo();
  };
  // Antes de enviar: pergunta o CPF na nota só a quem nunca informou e ainda não é cliente; quem já informou segue direto.
  const fechar = async (ped: PedidoRascunho) => {
    if (ped.cpf !== undefined) { await concluirPedido(ped); return; }
    const c = await cpfDoCliente(telefone);
    if (!c.perguntar) { await concluirPedido({ ...ped, cpf: c.cpf }); return; }
    await salvarPedido({ ...ped, passo: "cpf" });
    await perguntarCpf();
  };
  const perguntarCpf = () => comBotoes({ corpo: textos.pedido_cpf, botoes: [{ id: "cpf:s", title: "Informar CPF" }, { id: "cpf:n", title: "Sem CPF" }] }, textos.pedido_cpf + "\n" + textos.pedido_cpf_txt);
  const concluirPedido = async (ped: PedidoRascunho) => {
    const carrinho = ctx.carrinho ?? [];
    const total = totalCarrinho(carrinho);
    const ant = ped.usou ? ped.anterior : undefined; // endereço reaproveitado: leva também rua, número, bairro, CEP e CPF já conferidos antes
    await db.from("wa_pedidos").insert({
      conversa_id: conversa.id, nome: ant?.nome ?? nome ?? null, telefone, entrega: !!ped.entrega,
      ...(ant ? { rua: ant.rua ?? null, numero: ant.numero ?? null, bairro: ant.bairro ?? null, cep: ant.cep ?? null, complemento: ant.complemento ?? null, referencia: ant.referencia ?? null } : {}), cpf: ped.cpf ?? ant?.cpf ?? null, endereco_texto: ped.entrega ? (ped.endereco ?? null) : null,
      pagamento: ped.pagamento ?? null, troco_para: ped.troco ?? null, itens: carrinho, total, frete: ped.entrega ? null : 0,
    });
    const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const { data: cup } = await db.from("wa_cupons").select("pct,venda_minima").eq("telefone", telefone).eq("status", "disponivel").gte("validade", hoje).order("validade").limit(1);
    const avisoCupom = cup?.length ? `\n\n🎟 Você tem um *cupom de ${String(Number(cup[0].pct)).replace(".", ",")}%*! O atendente aplica no fechamento (compras a partir de ${brl(Number(cup[0].venda_minima))}, exceto fraldas e leites).` : "";
    await enviarTexto(conversa.id, numeroId, telefone, textoPedido(carrinho) + "\n\n" + resumoEntrega(ped) + "\n\n" + textos.carrinho_finalizado + avisoCupom);
    delete ctx.pedido; ctx.carrinho = [];
    await gravarContexto(conversa.id, { ...ctx, carrinho: [], pedido: undefined });
    await encaminhar(conversa.id, numeroId, telefone, textos, vars);
  };
  const passoPedido = async (ped: PedidoRascunho) => {
    const id = acao?.pedido ?? "";
    const txt = t ?? "";
    if (ped.passo === "flow") { await salvarPedido({ passo: "tipo" }); await perguntarTipo(); return; } // não usou o formulário: segue pelas perguntas

    if (ped.passo === "tipo") {
      const entrega = id === "ped:e" ? true : id === "ped:r" ? false : tipoDoTexto(txt);
      if (entrega === null) { await perguntarTipo(); return; }
      if (entrega) {
        const ant = await enderecoAnterior(telefone);
        if (ant) {
          await salvarPedido({ passo: "endereco_antigo", entrega: true, anterior: ant });
          const corpo = preencher(textos.pedido_endereco_anterior, { endereco: ant.texto });
          await comBotoes({ corpo, botoes: [{ id: "end:s", title: "✅ Sim, esse" }, { id: "end:n", title: "Outro endereço" }] }, corpo + "\n" + textos.pedido_endereco_anterior_txt);
        } else { await salvarPedido({ passo: "endereco", entrega: true }); await enviarTexto(conversa.id, numeroId, telefone, textos.pedido_endereco); }
      }
      else { await salvarPedido({ passo: "pagto", entrega: false }); await perguntarPagamento(); }
      return;
    }
    if (ped.passo === "endereco_antigo") {
      const ant = ped.anterior;
      if (ant && (id === "end:s" || (!id && simDoTexto(txt)))) { await salvarPedido({ ...ped, passo: "pagto", endereco: ant.texto, usou: true }); await perguntarPagamento(); return; }
      if (!ant || id === "end:n" || (!id && outroDoTexto(txt))) { await salvarPedido({ passo: "endereco", entrega: true }); await enviarTexto(conversa.id, numeroId, telefone, textos.pedido_endereco); return; }
      if (!id && m.type === "text" && txt.trim().length >= 12) { await salvarPedido({ passo: "pagto", entrega: true, endereco: txt.trim().slice(0, 300) }); await perguntarPagamento(); return; } // escreveu um endereço novo direto
      const corpo = preencher(textos.pedido_endereco_anterior, { endereco: ant.texto });
      await comBotoes({ corpo, botoes: [{ id: "end:s", title: "✅ Sim, esse" }, { id: "end:n", title: "Outro endereço" }] }, corpo + "\n" + textos.pedido_endereco_anterior_txt);
      return;
    }
    if (ped.passo === "endereco") {
      if (id || txt.trim().length < 8 || m.type !== "text") { await enviarTexto(conversa.id, numeroId, telefone, id || txt.trim().length ? textos.pedido_endereco_curto : textos.pedido_endereco); return; }
      await salvarPedido({ ...ped, passo: "pagto", endereco: txt.trim().slice(0, 300) });
      await perguntarPagamento();
      return;
    }
    if (ped.passo === "pagto") {
      const forma = id.startsWith("pag:") ? id.slice(4) as Pagamento : pagamentoDoTexto(txt);
      if (!forma) { await perguntarPagamento(); return; }
      if (forma === "DINHEIRO") { await salvarPedido({ ...ped, passo: "troco", pagamento: forma }); await perguntarTroco(); return; }
      await fechar({ ...ped, pagamento: forma, troco: null });
      return;
    }
    if (ped.passo === "cpf") {
      if (id === "cpf:n" || (!id && outroDoTexto(txt))) { await fechar({ ...ped, cpf: null }); return; }
      if (id === "cpf:s" || (!id && simDoTexto(txt))) { await salvarPedido({ ...ped, passo: "cpf_digitar" }); await enviarTexto(conversa.id, numeroId, telefone, textos.pedido_cpf_digite); return; }
      const direto = !id && m.type === "text" ? cpfValido(txt) : null; // já mandou o número
      if (direto) { await fechar({ ...ped, cpf: direto }); return; }
      await perguntarCpf();
      return;
    }
    if (ped.passo === "cpf_digitar") {
      if (!id && outroDoTexto(txt)) { await fechar({ ...ped, cpf: null }); return; }
      const c = !id && m.type === "text" ? cpfValido(txt) : null;
      if (!c) { await enviarTexto(conversa.id, numeroId, telefone, textos.pedido_cpf_invalido); return; }
      await fechar({ ...ped, cpf: c });
      return;
    }
    // troco
    if (id === "troco:nao" || semTroco(txt)) { await fechar({ ...ped, troco: null }); return; }
    const v = valorDoTexto(txt);
    const total = totalCarrinho(ctx.carrinho ?? []);
    if (v == null) { await perguntarTroco(); return; }
    if (v < total) { await enviarTexto(conversa.id, numeroId, telefone, preencher(textos.pedido_troco_baixo, { total: brl(total) })); return; }
    await fechar({ ...ped, troco: v > total ? v : null });
  };

  const mostrarMenu = async (comSaudacao: boolean) => {
    const topo = comSaudacao ? semPerguntaRepetida(cumprimento, textos.menu_corpo) + "\n\n" : "";
    await comBotoes(interativoMenu(topo + textos.menu_corpo), topo + textos.menu);
    await db.from("wa_conversas").update({ etapa: "menu" }).eq("id", conversa.id);
  };

  // Toque em "📒 Ver catálogo": manda o catálogo nativo da Meta; se recusar (ex.: catálogo ainda não sincronizado/conectado), cai no menu de busca por texto de sempre.
  if (idDoInterativo(m) === "cat") {
    if (!(await enviarCatalogo(conversa.id, numeroId, telefone, "Toque em um produto pra ver o preço e adicionar ao carrinho. Se não achar o que precisa, é só digitar o nome aqui que eu busco. 🔎"))) {
      await enviarTexto(conversa.id, numeroId, telefone, "O catálogo não está disponível agora. Digite o nome do produto que você procura, que eu busco pra você. 🔎");
    }
    return;
  }
  // Toque num kit pronto ("🧺 Kits prontos", veja comando "kits"): adiciona tudo do kit ao carrinho de uma vez.
  if (idDoInterativo(m)?.startsWith("kit:")) {
    const kitId = Number(idDoInterativo(m)!.slice(4));
    if (Number.isInteger(kitId)) await tratarKit(kitId, conversa.id, numeroId, telefone, textos, ctx);
    return;
  }

  if (conversa.etapa === "novo") {
    if (!dentroDoHorario(textos.abre, textos.fecha)) {
      const aviso = semPerguntaRepetida(cumprimento, textos.menu_corpo) + "\n\n" + preencher(textos.fora_horario, vars) + "\n\n";
      await comBotoes(interativoMenu(aviso + textos.menu_corpo), aviso + textos.menu);
      await db.from("wa_conversas").update({ etapa: "menu" }).eq("id", conversa.id);
    } else {
      await mostrarMenu(true);
    }
    return;
  }

  // Pedido montado no catálogo nativo do WhatsApp (botão "Ver catálogo"): entra no carrinho de sempre, não vai pra pessoa.
  if (m.type === "order" && Array.isArray(m.order?.product_items)) {
    await tratarPedidoCatalogo(m.order.product_items, conversa.id, numeroId, telefone, textos, ctx);
    return;
  }
  // Foto, áudio, receita etc.: vai direto para uma pessoa.
  if (m.type !== "text" && m.type !== "interactive" && m.type !== "button") {
    await passarParaPessoa();
    return;
  }
  if (/^\s*(menu|0|in[ií]cio)\s*$/i.test(t ?? "")) { await mostrarMenu(false); return; }

  // Formulário (WhatsApp Flow) preenchido: monta o pedido com as respostas e segue para o CPF/conclusão.
  if (m.type === "interactive" && m.interactive?.nfm_reply) {
    if (conversa.etapa !== "pedido" || !ctx.pedido || !(ctx.carrinho ?? []).length) return;
    const f = lerFormulario(m.interactive.nfm_reply.response_json);
    if (!f) { await salvarPedido({ passo: "tipo" }); await perguntarTipo(); return; }
    const bairro = f.entrega ? await pedidoBairroNome(f.bairroCodigoOuTexto, f.bairroManual) : null;
    if (f.entrega && (!f.rua || !f.numero || !bairro)) { await salvarPedido({ passo: "endereco", entrega: true }); await enviarTexto(conversa.id, numeroId, telefone, textos.pedido_endereco); return; }
    const texto = textoEndereco(f.rua, f.numero, bairro, f.complemento, f.referencia, f.cep);
    const base: PedidoRascunho = { passo: "pagto", entrega: f.entrega, pagamento: f.pagamento };
    if (f.entrega) { base.endereco = texto; base.usou = true; base.anterior = { texto, rua: f.rua, numero: f.numero, bairro, cep: f.cep, complemento: f.complemento, referencia: f.referencia, cpf: null, nome: null }; }
    if (f.pagamento === "DINHEIRO" && f.troco != null) {
      const total = totalCarrinho(ctx.carrinho ?? []);
      if (f.troco < total) { await salvarPedido({ ...base, passo: "troco" }); await enviarTexto(conversa.id, numeroId, telefone, preencher(textos.pedido_troco_baixo, { total: brl(total) })); return; }
      base.troco = f.troco > total ? f.troco : null;
    } else base.troco = null;
    await fechar(base);
    return;
  }

  // Toques em botões que levam um código de produto.
  if (acao?.add != null) { await tratarComando({ cmd: "add", codigo: acao.add, qtd: 1 }, conversa.id, numeroId, telefone, textos, ctx, finalizarPedido); return; }
  if (acao?.prod != null) { await responderProdutoPorId(conversa.id, numeroId, telefone, textos, acao.prod, ctx); return; }

  // Comandos do carrinho (add, carrinho, remover, limpar, finalizar) valem no menu e na consulta de preço.
  const cmd = comandoDoTexto(t ?? "");
  // Mexer no carrinho durante as perguntas do pedido cancela as perguntas (o carrinho fica).
  if (cmd && cmd.cmd !== "finalizar" && conversa.etapa === "pedido") {
    await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversa.id);
    delete ctx.pedido; await gravarContexto(conversa.id, { ...ctx, pedido: undefined });
  }
  if (cmd) { await tratarComando(cmd, conversa.id, numeroId, telefone, textos, ctx, finalizarPedido); return; }

  // Respondendo as perguntas do pedido (entrega/retirada, endereço, pagamento).
  if (conversa.etapa === "pedido" && ctx.pedido && !/\b(atendente|humano|vendedor|pessoa)\b/i.test(t ?? "")) { await passoPedido(ctx.pedido); return; }

  // Já consultando preço: tudo que não for número do menu ou pedido de atendente é nome de produto.
  if (conversa.etapa === "preco" && !/^\s*[1-5]\s*$/.test(t ?? "") && !/\b(atendente|humano|vendedor|pessoa)\b/i.test(t ?? "")) {
    const q = consultaDoTexto(t ?? "");
    if (q.length < 2) await comBotoes({ corpo: textos.preco_pergunta_btn, botoes: [B.menu, B.atendente] }, textos.preco_pergunta);
    else await responderPreco(conversa.id, numeroId, telefone, textos, q, ctx, t ?? "", passarParaPessoa);
    return;
  }

  switch (opcaoDoMenu(t)) {
    case "1": {
      // Se o cliente já escreveu o produto junto ("1 dipirona", "quanto custa dipirona"), responde direto.
      const q = consultaDoTexto((t ?? "").replace(/^\s*1\b/, ""));
      if (q.length >= 3) await responderPreco(conversa.id, numeroId, telefone, textos, q, ctx, (t ?? "").replace(/^\s*1\b/, ""), passarParaPessoa);
      else {
        await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversa.id);
        await comBotoes({ corpo: textos.preco_pergunta_btn, botoes: [B.menu, B.atendente] }, textos.preco_pergunta);
      }
      break;
    }
    case "5":
      await passarParaPessoa(); break;
    default: {
      // Texto solto no menu que parece nome de produto ("Pregabalina"): já consulta o preço, sem exigir o toque em "Consultar preço".
      const solto = m.type === "text" && !acao ? consultaDoTexto(t ?? "") : "";
      if (solto.length >= 3 && !/^\d+$/.test(solto)) {
        await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversa.id);
        await responderPreco(conversa.id, numeroId, telefone, textos, solto, ctx, t ?? "", passarParaPessoa);
        break;
      }
      await comBotoes(interativoMenu(textos.invalida_btn), textos.invalida + "\n\n" + textos.menu);
    }
  }
}

async function assinaturaValida(corpo: string, cabecalho: string | null): Promise<boolean> {
  if (!APP_SECRET || !cabecalho?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corpo)));
  const esperado = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const recebido = cabecalho.slice(7);
  if (esperado.length !== recebido.length) return false;
  let diff = 0;
  for (let i = 0; i < esperado.length; i++) diff |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i);
  return diff === 0;
}

function textoDa(m: any): string | null {
  switch (m.type) {
    case "text": return m.text?.body ?? null;
    case "button": return m.button?.text ?? null;
    case "interactive": return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null;
    case "image": case "video": case "document": return m[m.type]?.caption ?? null;
    case "audio": return m.transcricao ?? null; // preenchido por baixarMidia (Whisper)
    default: return null;
  }
}

// Baixa a mídia da Meta (foto, áudio, documento...) e guarda no bucket privado wa-midia.
// Devolve os campos a gravar na mensagem; em caso de falha devolve {} (a tela mostra o marcador).
const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "audio/ogg": "ogg", "audio/mpeg": "mp3",
  "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr", "video/mp4": "mp4", "application/pdf": "pdf",
};
async function baixarMidia(m: any): Promise<Record<string, string | null>> {
  const info = m[m.type];
  if (String(m.id).startsWith("web.") && info?.pagina_path) return { midia_path: info.pagina_path, midia_mime: info.mime_type, midia_nome: null }; // foto mandada pela página: já está guardada
  if (!info?.id || !WA_TOKEN) { console.error("midia sem id/token", m.type); return {}; }
  try {
    const meta = await fetch(`https://graph.facebook.com/v21.0/${info.id}`, { headers: { Authorization: `Bearer ${WA_TOKEN}` } });
    if (!meta.ok) { console.error("midia meta", meta.status, await meta.text()); return {}; }
    const { url, mime_type } = await meta.json();
    const arq = await fetch(url, { headers: { Authorization: `Bearer ${WA_TOKEN}` } });
    if (!arq.ok) { console.error("midia download", arq.status); return {}; }
    const mime = String(mime_type ?? info.mime_type ?? "application/octet-stream").split(";")[0];
    const bytes = new Uint8Array(await arq.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024) { console.error("midia grande demais", m.type, bytes.length); return {}; }
    const ext = EXT[mime] ?? (info.filename?.split(".").pop() ?? "bin");
    const path = `${String(m.from).replace(/\D/g, "")}/${m.id.replace(/[^\w.-]/g, "_")}.${ext}`;
    if (m.type === "audio") { const tr = await transcrever(bytes, mime, Deno.env.get("GROQ_API_KEY") ?? ""); if (tr) m.transcricao = tr; }
    const { error } = await db.storage.from("wa-midia").upload(path, bytes, { contentType: mime, upsert: true });
    if (error) { console.error("midia upload", error.message); return {}; }
    return { midia_path: path, midia_mime: mime, midia_nome: info.filename ?? null };
  } catch (e) {
    console.error("midia erro", e);
    return {};
  }
}

// DDD + 8 últimos dígitos: o mesmo número com ou sem o 9 (a Meta às vezes entrega sem) dá a mesma chave. Igual a wa_chave_bloqueio no banco.
export function chaveBloqueio(tel: string): string | null {
  let d = String(tel ?? "").replace(/\D/g, "");
  if (/^55\d{10,11}$/.test(d)) d = d.slice(2);
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : null;
}
async function guardarMensagem(numeroId: string, nome: string | null, m: any) {
  const telefone = String(m.from).replace(/\D/g, "");
  // Número bloqueado pelo gerente: ignora (não responde, não guarda, não cria conversa). Só conta a tentativa.
  const chave = chaveBloqueio(telefone);
  if (chave) {
    const { data: bl } = await db.from("wa_bloqueios").select("tentativas").eq("chave", chave).maybeSingle();
    if (bl) { await db.from("wa_bloqueios").update({ tentativas: (bl.tentativas ?? 0) + 1, ultima_tentativa: new Date().toISOString() }).eq("chave", chave); return; }
  }
  const { data: contato, error: errContato } = await db.from("wa_contatos")
    .upsert({ telefone, ...(nome ? { nome } : {}) }, { onConflict: "telefone" }).select("id").single();
  if (!contato) { console.error("guardarMensagem: contato não gravado", JSON.stringify(errContato ?? null)); return; }

  let { data: conversa } = await db.from("wa_conversas").select("id, status, etapa, contexto")
    .eq("contato_id", contato.id).eq("numero_id", numeroId).neq("status", "fechada").maybeSingle();
  if (!conversa) {
    ({ data: conversa } = await db.from("wa_conversas")
      .insert({ contato_id: contato.id, numero_id: numeroId }).select("id, status, etapa, contexto").single());
  }
  if (!conversa) { console.error("guardarMensagem: conversa não criada", numeroId); return; }

  const agora = new Date().toISOString();
  const { data: nova } = await db.from("wa_mensagens").upsert({
    conversa_id: conversa.id, wa_id: m.id, direcao: "entrada", origem: "cliente", tipo: m.type,
    midia_id: m[m.type]?.id ?? null,
    ...(["image", "audio", "video", "document", "sticker", "voice"].includes(m.type) ? await baixarMidia(m) : {}),
    texto: m.type === "audio" ? (m.transcricao ? `🎤 ${m.transcricao}` : null) : textoDa(m),
    criado_em: new Date(Number(m.timestamp) * 1000).toISOString(),
  }, { onConflict: "wa_id", ignoreDuplicates: true }).select("id");

  // Reentrega da Meta (mensagem repetida): não responde de novo. Também não atualiza ultima_msg_em/ultima_msg_cliente_em
  // aqui — senão uma reentrega de uma mensagem antiga "ressuscitava" a conversa como se o cliente tivesse acabado de
  // falar de novo, mesmo que o atendente já tivesse respondido depois da mensagem original (bug do redirecionamento
  // automático: a conversa era remanejada mesmo com o atendente tendo respondido por último).
  if (!nova?.length) return;
  await db.from("wa_conversas").update({ ultima_msg_em: agora, ultima_msg_cliente_em: agora }).eq("id", conversa.id);
  // Escreveu pelo WhatsApp (e não pela página): a conversa segue por lá.
  if (!String(m.id).startsWith("web.")) { try { await voltarAoWhatsApp(conversa.id); } catch (e) { console.error("pagina: voltar", String(e)); } }
  try {
    // Áudio já transcrito: o robô trata como se o cliente tivesse digitado (a mensagem guardada continua sendo o áudio).
    const mt = m.type === "audio" && m.transcricao ? { ...m, type: "text", text: { body: m.transcricao } } : m;
    if (mt !== m && conversa.status === "bot" && conversa.etapa !== "novo") { // mostra o que foi entendido, para o cliente conferir
      const tx = await carregarTextos();
      await enviarTexto(conversa.id, numeroId, telefone, preencher(tx.audio_entendi, { texto: String(m.transcricao).slice(0, 300) }));
    }
    await triagem(conversa, numeroId, telefone, nome, mt);
  } catch (e) {
    console.error("triagem erro", e);
  }
}

// MODO ESPELHO: números listados em wa_config "numeros_espelho" (ids de número da Meta, separados por vírgula) só são CONTADOS.
// Nada é gravado do cliente, nenhuma conversa é criada e o robô não responde. Serve para provar que as mensagens de um número
// que ainda é atendido por outro sistema (BotVendas) chegam aqui, sem atender ninguém em duplicidade.
async function numerosEspelho(): Promise<Set<string>> {
  const { data } = await db.from("wa_config").select("valor").eq("chave", "numeros_espelho").maybeSingle();
  return new Set(String(data?.valor ?? "").split(",").map((x) => x.trim()).filter(Boolean));
}
// Telefones de TESTE (wa_config "espelho_testadores", separados por vírgula): num número em modo espelho, as mensagens SÓ deles seguem o fluxo normal do robô
// (o robô responde); as de todos os outros clientes continuam só contadas. Comparação por DDD + 8 últimos dígitos (com ou sem o 9).
async function testadoresEspelho(): Promise<Set<string>> {
  const { data } = await db.from("wa_config").select("valor").eq("chave", "espelho_testadores").maybeSingle();
  return new Set(String(data?.valor ?? "").split(",").map((x) => chaveBloqueio(x.trim())).filter((x): x is string => !!x));
}
async function registrarEspelho(numeroId: string, v: any) {
  const n = (v.messages ?? []).length;
  if (!n) return;
  const tipos = (v.messages ?? []).map((m: any) => String(m.type ?? "?")).join(",");
  const { data: t } = await db.from("wa_config").select("valor").eq("chave", "espelho_total").maybeSingle();
  const total = (parseInt(String(t?.valor ?? "0"), 10) || 0) + n;
  const agora = new Date().toISOString();
  await db.from("wa_config").upsert([
    { chave: "espelho_total", valor: String(total), atualizado_em: agora },
    { chave: "espelho_ultimo", valor: `${numeroId} | ${tipos} | ${agora}`, atualizado_em: agora },
  ], { onConflict: "chave" });
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // Verificação inicial feita pela Meta ao cadastrar o webhook.
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && VERIFY_TOKEN !== "" &&
      url.searchParams.get("hub.verify_token") === VERIFY_TOKEN;
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const corpo = await req.text();
  if (!(await assinaturaValida(corpo, req.headers.get("x-hub-signature-256")))) {
    return new Response("invalid signature", { status: 401 });
  }

  try {
    const payload = JSON.parse(corpo);
    const espelho = await numerosEspelho();
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        let v = change.value ?? {};
        if (await receberAvisoMeta(db, String(entry.id ?? ""), String(change.field ?? ""), v, Number(entry.time))) continue; // aviso da Meta sobre a conta (violação, restrição...)
        const numeroId = v.metadata?.phone_number_id as string | undefined;
        if (!numeroId) continue;
        if (espelho.has(numeroId)) {
          const testadores = await testadoresEspelho();
          const ehTestador = (m: any) => { const k = chaveBloqueio(String(m?.from ?? "")); return !!k && testadores.has(k); };
          const outras = (v.messages ?? []).filter((m: any) => !ehTestador(m));
          const dosTestadores = (v.messages ?? []).filter(ehTestador);
          if (outras.length) await registrarEspelho(numeroId, { ...v, messages: outras });
          if (!dosTestadores.length) continue;
          v = { ...v, messages: dosTestadores };
        }
        const nomes = new Map<string, string>((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
        for (const m of v.messages ?? []) await guardarMensagem(numeroId, nomes.get(m.from) ?? null, m);
        for (const s of v.statuses ?? []) {
          if (s.status === "failed") console.error("entrega falhou", s.recipient_id, JSON.stringify(s.errors ?? []));
          await db.from("wa_mensagens").update({ status_envio: s.status }).eq("wa_id", s.id);
        }
      }
    }
  } catch (e) {
    console.error("wa-webhook erro", e);
  }
  return new Response("ok", { status: 200 }); // sempre 200, senão a Meta reenvia sem parar
});
