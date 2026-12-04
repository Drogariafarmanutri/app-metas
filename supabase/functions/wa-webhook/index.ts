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
  preco_rodape: "Para ver a *foto*, digite o nome completo do produto. Para *comprar*, digite *atendente*. Quer consultar outro produto? É só digitar o nome. Digite *menu* para voltar ao início.",
  preco_rodape_unico: "Para *comprar*, digite *atendente*. Quer consultar outro produto? É só digitar o nome. Digite *menu* para voltar ao início.",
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
  return `*${p.titulo}*\n${preco} · ${disp}${p.receita ? "\n⚠️ Venda mediante apresentação de receita." : ""}`;
}
function montarRespostaPreco(prods: Produto[], t: Record<string, string>): { texto: string; fotoId: number | null } {
  if (!prods.length) return { texto: t.preco_nao_achou, fotoId: null };
  if (prods.length === 1) return { texto: itemTexto(prods[0]) + "\n\n" + t.preco_rodape_unico, fotoId: prods[0].id };
  const lista = prods.slice(0, 5).map(itemTexto).join("\n\n");
  const mais = prods.length > 5 ? "\n\nHá mais produtos parecidos: digite mais detalhes (marca ou dosagem) para refinar." : "";
  const cab = prods.length > 5 ? "Encontrei vários produtos, estes são os principais:" : `Encontrei ${prods.length} produtos:`;
  return { texto: `${cab}\n\n${lista}${mais}\n\n${t.preco_rodape}`, fotoId: null };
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
async function responderPreco(conversaId: number, numeroId: string, telefone: string, textos: Record<string, string>, consulta: string) {
  await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversaId);
  let q = db.from("wa_produtos").select("product_id,shop_id,titulo,preco,preco_promo,estoque,receita");
  if (/^\d{8,14}$/.test(consulta)) q = q.eq("ean", consulta);
  else for (const w of consulta.split(" ")) q = q.ilike("busca", `%${w.replace(/[%_\\]/g, "\\$&")}%`);
  const { data, error } = await q.order("titulo").limit(480);
  if (error) { console.error("consulta de preço", error.message); await enviarTexto(conversaId, numeroId, telefone, textos.preco_erro); return; }
  const r = montarRespostaPreco(agrupar((data ?? []) as Linha[]), textos);
  if (r.fotoId != null && await enviarFoto(conversaId, numeroId, telefone, r.fotoId, r.texto)) return;
  await enviarTexto(conversaId, numeroId, telefone, r.texto);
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

async function triagem(conversa: { id: number; status: string; etapa: string }, numeroId: string, telefone: string, nome: string | null, m: any) {
  if (conversa.status !== "bot") return; // já está na fila ou com vendedor: o bot não interfere
  const textos = await carregarTextos();
  const vars = { nome: nome ?? "", abre: textos.abre, fecha: textos.fecha };
  const t = textoDa(m);
  const cumprimento = preencher(textos.saudacao, vars).replace(/\s+!/, "!");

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
    await encaminhar(conversa.id, numeroId, telefone, textos, vars);
    return;
  }
  if (/^\s*(menu|0|in[ií]cio)\s*$/i.test(t ?? "")) { await mostrarMenu(false); return; }

  // Já consultando preço: tudo que não for número do menu ou pedido de atendente é nome de produto.
  if (conversa.etapa === "preco" && !/^\s*[1-5]\s*$/.test(t ?? "") && !/\b(atendente|humano|vendedor|pessoa)\b/i.test(t ?? "")) {
    const q = consultaDoTexto(t ?? "");
    if (q.length < 2) await enviarTexto(conversa.id, numeroId, telefone, textos.preco_pergunta);
    else await responderPreco(conversa.id, numeroId, telefone, textos, q);
    return;
  }

  switch (opcaoDoMenu(t)) {
    case "1": {
      // Se o cliente já escreveu o produto junto ("1 dipirona", "quanto custa dipirona"), responde direto.
      const q = consultaDoTexto((t ?? "").replace(/^\s*1\b/, ""));
      if (q.length >= 3) await responderPreco(conversa.id, numeroId, telefone, textos, q);
      else {
        await db.from("wa_conversas").update({ etapa: "preco" }).eq("id", conversa.id);
        await enviarTexto(conversa.id, numeroId, telefone, textos.preco_pergunta);
      }
      break;
    }
    case "4": case "5":
      await encaminhar(conversa.id, numeroId, telefone, textos, vars); break;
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

  let { data: conversa } = await db.from("wa_conversas").select("id, status, etapa")
    .eq("contato_id", contato.id).eq("numero_id", numeroId).neq("status", "fechada").maybeSingle();
  if (!conversa) {
    ({ data: conversa } = await db.from("wa_conversas")
      .insert({ contato_id: contato.id, numero_id: numeroId }).select("id, status, etapa").single());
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
