// Webhook do WhatsApp Cloud API (Meta). Recebe mensagens/status e grava no Supabase.
// Segredos: WA_VERIFY_TOKEN (você inventa, usa na tela da Meta), WA_APP_SECRET (chave secreta do app).
import { createClient } from "npm:@supabase/supabase-js@2";

const VERIFY_TOKEN = Deno.env.get("WA_VERIFY_TOKEN") ?? "";
const APP_SECRET = Deno.env.get("WA_APP_SECRET") ?? "";
const WA_TOKEN = Deno.env.get("WA_TOKEN") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// ---------- Triagem (bot) ----------
// Textos ficam na tabela wa_textos (editáveis sem novo deploy); estes são só reserva.
const TEXTOS_PADRAO: Record<string, string> = {
  abre: "08:00", fecha: "21:30",
  saudacao: "Olá {nome}! Aqui é a Farmanutri. Como posso te ajudar hoje?",
  menu: "Digite o número da opção:\n1 Consultar preço com Robô (você digita o nome do produto)\n2 Entrega: prazo e taxa\n3 Horário e lojas\n4 Exames e serviços\n5 Falar com um atendente",
  prazo_entrega: "Nosso prazo de entrega é de 50 a 60 minutos. Para a taxa do seu endereço, digite 5.",
  lojas: "Atendemos das {abre} às {fecha}.",
  transfere: "Estou te transferindo para a equipe responsável.",
  fora_horario: "Estamos fora do horário ({abre} às {fecha}). Respondemos assim que abrirmos.",
  invalida: "Não entendi. Digite um número de 1 a 5.",
  preco_pergunta: "Qual produto você procura?\nDigite o *nome* (ex.: dipirona 1g) ou o *código de barras*.\n\nPara voltar ao início digite *menu*; para falar com uma pessoa, *atendente*.",
  preco_nao_achou: "Não encontrei esse produto. Confira o nome ou digite o código de barras.\n\nPara falar com uma pessoa digite *atendente*; para voltar ao início, *menu*.",
  preco_rodape: "Para ver a *foto*, digite o *código* do produto (ex.: 54166). Para pôr no carrinho: *add código* (ex.: add 54166). Veja seus itens com *carrinho*. Outro produto? É só digitar o nome. *menu* volta ao início.",
  preco_rodape_unico: "Para pôr no carrinho digite *add* (ou *add 2* para 2 unidades). *carrinho* mostra seus itens e *finalizar* envia o pedido ao atendente. Outro produto? É só digitar o nome. *menu* volta ao início.",
  carrinho_vazio: "Seu carrinho está vazio. Digite o nome de um produto para começar. 🛒",
  carrinho_rodape: "Digite o nome de outro produto para continuar, *remover 1* para tirar o item 1, *limpar* para esvaziar ou *finalizar* para enviar o pedido ao atendente.",
  carrinho_finalizado: "Pedido enviado! 🛒 Um atendente vai confirmar a disponibilidade, o endereço e a forma de pagamento. Os valores são os do nosso catálogo e podem ser ajustados na confirmação.",
  carrinho_ajuda: "Para pôr um produto no carrinho, primeiro consulte o produto e depois digite *add* (ou *add código*, ex.: add 54166; *add 54166 2* para 2 unidades).",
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
const PARADAS = new Set(["quanto", "custa", "custam", "preco", "precos", "valor", "qual", "quais", "tem", "tens", "produto", "produtos", "de", "do", "da", "dos", "das",
  "o", "a", "os", "as", "um", "uma", "voces", "vcs", "por", "favor", "gostaria", "saber", "queria", "quero", "preciso", "consulta", "consultar",
  "e", "pra", "para", "me", "na", "no", "ai", "oi", "ola", "bom", "dia", "boa", "tarde", "noite", "esta", "est", "sai", "saber", "ver"]);
// Tira pontuação e palavras de ligação ("quanto custa a dipirona?" -> "dipirona").
function consultaDoTexto(t: string): string {
  const n = normalizar(t).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return n.split(" ").filter((w) => w && !PARADAS.has(w)).join(" ");
}
type Linha = { product_id: number; shop_id: number; titulo: string; preco: number | null; preco_promo: number | null; estoque: number | null; receita: boolean };
type Produto = { id: number; titulo: string; preco: number | null; promo: number | null; estoque: number; receita: boolean };
function agrupar(linhas: Linha[]): Produto[] {
  const m = new Map<number, Linha[]>();
  for (const l of linhas) { const a = m.get(l.product_id); if (a) a.push(l); else m.set(l.product_id, [l]); }
  const out: Produto[] = [];
  for (const [id, ls] of m) {
    const ref = ls.find((l) => l.shop_id === 1) ?? ls[0];
    const promo = ref.preco_promo != null && ref.preco != null && ref.preco_promo > 0 && ref.preco_promo < ref.preco ? Number(ref.preco_promo) : null;
    out.push({ id, titulo: ref.titulo, preco: ref.preco != null ? Number(ref.preco) : null, promo,
      estoque: ls.reduce((a, l) => a + Math.max(0, Number(l.estoque) || 0), 0), receita: !!ref.receita });
  }
  // com estoque primeiro (maior estoque total), depois os sem estoque
  return out.sort((a, b) => Number(b.estoque > 0) - Number(a.estoque > 0) || b.estoque - a.estoque || a.titulo.localeCompare(b.titulo, "pt-BR"));
}
function itemTexto(p: Produto): string {
  const preco = p.preco == null || p.preco <= 0 ? "valor: consulte um atendente"
    : p.promo != null ? `de ${brl(p.preco)} por *${brl(p.promo)}*` : `*${brl(p.preco)}*`;
  const disp = p.estoque > 0 ? "✅ disponível" : "⛔ sem estoque no momento";
  return `*${p.titulo}* (cód. ${p.id})\n${preco} · ${disp}${p.receita ? "\n⚠️ Venda mediante apresentação de receita." : ""}`;
}
function montarRespostaPreco(prods: Produto[], t: Record<string, string>): { texto: string; fotoId: number | null } {
  if (!prods.length) return { texto: t.preco_nao_achou, fotoId: null };
  if (prods.length === 1) return { texto: itemTexto(prods[0]) + "\n\n" + t.preco_rodape_unico, fotoId: prods[0].id };
  const lista = prods.slice(0, 5).map(itemTexto).join("\n\n");
  const mais = prods.length > 5 ? "\n\nHá mais produtos parecidos: digite mais detalhes (marca ou dosagem) para refinar." : "";
  const cab = prods.length > 5 ? "Encontrei vários produtos, estes são os principais:" : `Encontrei ${prods.length} produtos:`;
  return { texto: `${cab}\n\n${lista}${mais}\n\n${t.preco_rodape}`, fotoId: null };
}

// ----- carrinho -----
type ItemCarrinho = { id: number; t: string; p: number; q: number; r?: boolean };
type Comando = { cmd: "add"; codigo: number | null; qtd: number; erro?: boolean } | { cmd: "carrinho" | "limpar" | "finalizar" } | { cmd: "remover"; n: number };
// Só reconhece a mensagem inteira como comando, para nome de produto ("limpar pele") não virar comando.
function comandoDoTexto(texto: string): Comando | null {
  const n = normalizar(texto).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(ver |meu )?carrinho$/.test(n)) return { cmd: "carrinho" };
  if (/^(limpar|esvaziar)( carrinho)?$/.test(n)) return { cmd: "limpar" };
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
// </preco-puro>

async function enviarFoto(conversaId: number, numeroId: string, para: string, produtoId: number, legenda: string): Promise<boolean> {
  if (!WA_TOKEN) return false;
  const { data: f } = await db.from("wa_produto_fotos").select("hash").eq("product_id", produtoId).maybeSingle();
  if (!f) return false;
  const link = `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/wa-produtos/${produtoId}.jpg?v=${String(f.hash).slice(0, 8)}`;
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
    if (porCodigo?.length) return agrupar(porCodigo as Linha[]);
    for (const w of consulta.split(" ")) q = q.ilike("busca", `%${w}%`);
  } else for (const w of consulta.split(" ")) q = q.ilike("busca", `%${w.replace(/[%_\\]/g, "\\$&")}%`);
  const { data, error } = await q.order("titulo").limit(480);
  if (error) { console.error("consulta de preço", error.message); return null; }
  return agrupar((data ?? []) as Linha[]);
}

type Contexto = { atual?: number | null; carrinho?: ItemCarrinho[] };
const gravarContexto = (conversaId: number, ctx: Contexto) => db.from("wa_conversas").update({ contexto: ctx }).eq("id", conversaId);

async function responderPreco(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, consulta: string, ctx: Contexto) {
  await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversaId);
  const prods = await buscarProdutos(consulta);
  if (prods === null) { await enviarTexto(conversaId, numeroId, telefone, textos.preco_erro); return; }
  const r = montarRespostaPreco(prods, textos);
  await gravarContexto(conversaId, { ...ctx, atual: prods.length === 1 ? prods[0].id : null }); // "add" sem código usa o último produto único mostrado
  if (r.fotoId != null && await enviarFoto(conversaId, numeroId, telefone, r.fotoId, r.texto)) return;
  await enviarTexto(conversaId, numeroId, telefone, r.texto);
}

async function tratarComando(c: Comando, conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, ctx: Contexto, finalizar: () => Promise<void>) {
  const carrinho = ctx.carrinho ?? [];
  const dizer = (x: string) => enviarTexto(conversaId, numeroId, telefone, x);
  const mostrar = () => dizer(carrinho.length ? textoCarrinho(carrinho) + "\n\n" + textos.carrinho_rodape : textos.carrinho_vazio);
  switch (c.cmd) {
    case "carrinho": await mostrar(); return;
    case "limpar": await gravarContexto(conversaId, { ...ctx, carrinho: [] }); await dizer(textos.carrinho_vazio); return;
    case "finalizar":
      if (!carrinho.length) { await dizer(textos.carrinho_vazio); return; }
      await finalizar(); return;
    case "remover": {
      if (c.n < 1 || c.n > carrinho.length) { await dizer("Não achei esse item. Digite *carrinho* para ver os números."); return; }
      const novo = carrinho.filter((_, k) => k !== c.n - 1);
      await gravarContexto(conversaId, { ...ctx, carrinho: novo });
      await dizer(novo.length ? textoCarrinho(novo) + "\n\n" + textos.carrinho_rodape : textos.carrinho_vazio);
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
      const novo = adicionarAoCarrinho(carrinho, { id: p.id, t: p.titulo, p: preco, q: c.qtd, r: p.receita });
      if (!novo) { await dizer("Seu carrinho chegou ao limite de itens. Digite *finalizar* para enviar o pedido."); return; }
      await gravarContexto(conversaId, { ...ctx, atual: p.id, carrinho: novo });
      await dizer(`✅ Adicionado: ${c.qtd}x *${p.titulo}* — ${brl(preco)} cada.\n\n` + textoCarrinho(novo) + "\n\n" + textos.carrinho_rodape);
      return;
    }
  }
}

function opcaoDoMenu(texto: string | null): string | null {
  const t = (texto ?? "").trim().toLowerCase();
  if (/^[1-5]\b/.test(t)) return t[0];
  if (/\b(atendente|humano|vendedor|pessoa)\b/.test(t)) return "5";
  if (/\b(pre[cç]o|valor|quanto|produto|tem )/.test(t)) return "1";
  if (/\b(entrega|taxa|frete)\b/.test(t)) return "2";
  if (/\b(hor[aá]rio|abre|aberto|endere[cç]o|loja)\b/.test(t)) return "3";
  if (/\b(exame|teste|covid|servi[cç]o|beta)\b/.test(t)) return "4";
  return null;
}

async function encaminhar(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, vars: Record<string, string>) {
  await db.from("wa_conversas").update({ status: "fila", setor: "televendas", etapa: "encaminhada" }).eq("id", conversaId);
  let msg = preencher(textos.transfere, vars);
  if (!dentroDoHorario(textos.abre, textos.fecha)) msg += "\n\n" + preencher(textos.fora_horario, vars);
  await enviarTexto(conversaId, numeroId, telefone, msg);
}

async function triagem(conversa: { id: number; status: string; etapa: string; contexto?: Contexto | null }, numeroId: string, telefone: string, nome: string | null, m: any) {
  if (conversa.status !== "bot") return; // já está na fila ou com vendedor: o bot não interfere
  const textos = await carregarTextos();
  const vars = { nome: nome ?? "", abre: textos.abre, fecha: textos.fecha };
  const t = textoDa(m);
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
  const finalizarPedido = async () => {
    const carrinho = ctx.carrinho ?? [];
    await enviarTexto(conversa.id, numeroId, telefone, textoPedido(carrinho) + "\n\n" + textos.carrinho_finalizado);
    await gravarContexto(conversa.id, { ...ctx, carrinho: [] });
    await encaminhar(conversa.id, numeroId, telefone, textos, vars);
  };

  const mostrarMenu = async (comSaudacao: boolean) => {
    await enviarTexto(conversa.id, numeroId, telefone, (comSaudacao ? cumprimento + "\n\n" : "") + textos.menu);
    await db.from("wa_conversas").update({ etapa: "menu" }).eq("id", conversa.id);
  };

  if (conversa.etapa === "novo") {
    if (!dentroDoHorario(textos.abre, textos.fecha)) {
      await enviarTexto(conversa.id, numeroId, telefone, cumprimento + "\n\n" + preencher(textos.fora_horario, vars) + "\n\n" + textos.menu);
      await db.from("wa_conversas").update({ etapa: "menu" }).eq("id", conversa.id);
    } else {
      await mostrarMenu(true);
    }
    return;
  }

  // Foto, áudio, receita etc.: vai direto para uma pessoa.
  if (m.type !== "text" && m.type !== "interactive" && m.type !== "button") {
    await passarParaPessoa();
    return;
  }
  if (/^\s*(menu|0|in[ií]cio)\s*$/i.test(t ?? "")) { await mostrarMenu(false); return; }

  // Comandos do carrinho (add, carrinho, remover, limpar, finalizar) valem no menu e na consulta de preço.
  const cmd = comandoDoTexto(t ?? "");
  if (cmd) { await tratarComando(cmd, conversa.id, numeroId, telefone, textos, ctx, finalizarPedido); return; }

  // Já consultando preço: tudo que não for número do menu ou pedido de atendente é nome de produto.
  if (conversa.etapa === "preco" && !/^\s*[1-5]\s*$/.test(t ?? "") && !/\b(atendente|humano|vendedor|pessoa)\b/i.test(t ?? "")) {
    const q = consultaDoTexto(t ?? "");
    if (q.length < 2) await enviarTexto(conversa.id, numeroId, telefone, textos.preco_pergunta);
    else await responderPreco(conversa.id, numeroId, telefone, textos, q, ctx);
    return;
  }

  switch (opcaoDoMenu(t)) {
    case "1": {
      // Se o cliente já escreveu o produto junto ("1 dipirona", "quanto custa dipirona"), responde direto.
      const q = consultaDoTexto((t ?? "").replace(/^\s*1\b/, ""));
      if (q.length >= 3) await responderPreco(conversa.id, numeroId, telefone, textos, q, ctx);
      else {
        await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversa.id);
        await enviarTexto(conversa.id, numeroId, telefone, textos.preco_pergunta);
      }
      break;
    }
    case "4": case "5":
      await passarParaPessoa(); break;
    case "2":
      await enviarTexto(conversa.id, numeroId, telefone, textos.prazo_entrega); break;
    case "3":
      await enviarTexto(conversa.id, numeroId, telefone, preencher(textos.lojas, vars)); break;
    default:
      await enviarTexto(conversa.id, numeroId, telefone, textos.invalida + "\n\n" + textos.menu);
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
    const { error } = await db.storage.from("wa-midia").upload(path, bytes, { contentType: mime, upsert: true });
    if (error) { console.error("midia upload", error.message); return {}; }
    return { midia_path: path, midia_mime: mime, midia_nome: info.filename ?? null };
  } catch (e) {
    console.error("midia erro", e);
    return {};
  }
}

async function guardarMensagem(numeroId: string, nome: string | null, m: any) {
  const telefone = String(m.from).replace(/\D/g, "");
  const { data: contato } = await db.from("wa_contatos")
    .upsert({ telefone, ...(nome ? { nome } : {}) }, { onConflict: "telefone" }).select("id").single();
  if (!contato) return;

  let { data: conversa } = await db.from("wa_conversas").select("id, status, etapa, contexto")
    .eq("contato_id", contato.id).eq("numero_id", numeroId).neq("status", "fechada").maybeSingle();
  if (!conversa) {
    ({ data: conversa } = await db.from("wa_conversas")
      .insert({ contato_id: contato.id, numero_id: numeroId }).select("id, status, etapa, contexto").single());
  }
  if (!conversa) return;

  const agora = new Date().toISOString();
  const { data: nova } = await db.from("wa_mensagens").upsert({
    conversa_id: conversa.id, wa_id: m.id, direcao: "entrada", origem: "cliente", tipo: m.type,
    texto: textoDa(m), midia_id: m[m.type]?.id ?? null,
    ...(["image", "audio", "video", "document", "sticker", "voice"].includes(m.type) ? await baixarMidia(m) : {}),
    criado_em: new Date(Number(m.timestamp) * 1000).toISOString(),
  }, { onConflict: "wa_id", ignoreDuplicates: true }).select("id");
  await db.from("wa_conversas").update({ ultima_msg_em: agora, ultima_msg_cliente_em: agora }).eq("id", conversa.id);

  // Reentrega da Meta (mensagem repetida): não responde de novo.
  if (!nova?.length) return;
  try {
    await triagem(conversa, numeroId, telefone, nome, m);
  } catch (e) {
    console.error("triagem erro", e);
  }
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
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const v = change.value ?? {};
        const numeroId = v.metadata?.phone_number_id as string | undefined;
        if (!numeroId) continue;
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
