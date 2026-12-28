// App de Metas Farmanutri — telas e acesso ao banco (Supabase).
// Modo demonstração: abra com ?demo na URL (ou sem config.js preenchido)
// para ver o app com números de exemplo, sem login real.

const CFG = window.APP_CONFIG || {};
const DEMO =
  new URLSearchParams(location.search).has("demo") ||
  !CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("SEU-PROJETO");
const DOMINIO_EMAIL = "vendedor.farmanutri.app";
const app = document.getElementById("app");

let sb = null; // cliente Supabase
const estado = { logado: false, anterior: false, snapAtual: null, snapAnterior: null, gestao: null, gestaoAba: "vendas", escalaSemana: 0, escalaLoja: null, verTodosComprar: false, verTodosCampanha: false, verTodosSug: false, perfil: null, dados: null, ranking: [], equipe: [], loja: null, atualizadoEm: null, erro: null, verTodosVencendo: false,
  chat: [], iaCarregando: false, iaRestantes: null };
// Gestor (diretoria/gerência) olhando os números de um vendedor: código dele; null = os próprios
let VER = null;
const membro = (codigo) => estado.equipe.find((m) => m.codigo === codigo) || null;
const dadosAlvo = () => (VER != null ? membro(VER)?.dados || null : estado.dados);
const perfilAlvo = () => (VER != null ? membro(VER) : estado.perfil);

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const brl = (v, casas = 0) =>
  v == null ? "–" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (v, casas = 0) => (v == null ? "–" : (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }) + "%");
const num = (v, casas = 1) => (v == null ? "–" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }));
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeMes = (mesano) => {
  const [a, m] = String(mesano || "").split("-").map(Number);
  return a && m ? `${MESES[m - 1]} ${a}` : "";
};
const iniciais = (nome) => String(nome || "?").split(/\s+/).slice(0, 2).map((p) => p[0] || "").join("").toUpperCase();
const nomeFaixa = (f) => (f === "super" ? "Supermeta" : `${f}%`);
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");

// ícones (traço simples, sem emoji)
const I = {
  cruz: (t = 22) => `<svg width="${t}" height="${t}" viewBox="0 0 22 22" aria-hidden="true"><rect width="22" height="22" rx="5" fill="#FFFFFF"/><path d="M8 4h6v4h4v6h-4v4H8v-4H4V8h4z" fill="#E14544"/></svg>`,
  ok: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9" fill="#32753D"/><path d="M5 9.2l2.6 2.6L13 6.4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  relogio: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="none" stroke="#141414" stroke-width="2"/><path d="M9 5v4.5l3 2" fill="none" stroke="#141414" stroke-width="2" stroke-linecap="round"/></svg>`,
  vazio: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="none" stroke="#4A5560" stroke-width="1.5"/></svg>`,
  tracejado: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="none" stroke="#4A5560" stroke-width="1.5" stroke-dasharray="3 2"/></svg>`,
  xis: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="none" stroke="#141414" stroke-width="2"/><path d="M6 6l6 6M12 6l-6 6" stroke="#141414" stroke-width="2" stroke-linecap="round"/></svg>`,
  estrela: `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 1.5l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L1.8 6.8l5-.7z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  alerta: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#141414" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;margin-top:2px"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>`,
  subir: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#1978BC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>`,
  voltar: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`,
  cadeado: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4A5560" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>`,
  mes: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg>`,
  indicadores: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`,
  premio: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S10 8 12 8zm0 0c2-4 6-4 6-1.5S14 8 12 8z"/></svg>`,
  ia: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/><path d="M12 8.2l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/></svg>`,
  enviar: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7"/></svg>`,
  vender: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="8" cy="8" r="1.6"/></svg>`,
  relogioP: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  equipe: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2A5 5 0 0 1 21.5 19"/></svg>`,
  gestao: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6"/></svg>`,
  alertaVermelho: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#C62828" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>`,
  seta: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`,
  lupa: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4A5560" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>`,
  calendario: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`,
  ranking: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/></svg>`,
};

// ---------------------------------------------------------------------------
// Dados de exemplo (modo demonstração)
// ---------------------------------------------------------------------------
const EXEMPLO = {
  perfil: { codigo: 0, nome: "Vendedor Exemplo", ativo: true },
  atualizadoEm: new Date().toISOString(),
  ranking: [
    { posicao: 1, codigo: 1, nome: "Vendedor A", supermeta: true },
    { posicao: 2, codigo: 2, nome: "Vendedor B", supermeta: false },
    { posicao: 3, codigo: 3, nome: "Vendedor C", supermeta: false },
    { posicao: 4, codigo: 0, nome: "Vendedor Exemplo", supermeta: false },
    { posicao: 5, codigo: 5, nome: "Vendedor D", supermeta: false },
    { posicao: 6, codigo: 6, nome: "Vendedor E", supermeta: false },
  ],
  dados: {
    mesano: "2026-10",
    faturamento: 47400, meta: 60000, pct_meta: 0.79,
    calendario: { total: 27, decorridos: 22, restantes: 6 },
    hoje: { faturamento: 860, atendimentos: 14 },
    indicadores: { lucratividade: 38.2, lucratividade_minima: 34, identificacao: 0.46, identificacao_escopo: "vendedor", vendas_identificadas: 207, vendas: 450, faltam_identificar: 37, pct_mais_de_1_sku: 0.58, ticket_medio: 68.4, itens_por_venda: 2.3 },
    faixas: [
      { faixa: 70, valor: 42000, atingida: true }, { faixa: 80, valor: 48000, atingida: false },
      { faixa: 90, valor: 54000, atingida: false }, { faixa: 100, valor: 60000, atingida: false },
      { faixa: "super", valor: 66000, atingida: false },
    ],
    proxima_faixa: { faixa: 80, valor: 48000, falta: 600 },
    supermeta: false, meta_hoje: 2100, projecao: 58200, pct_projecao: 0.97,
    premiacao: {
      faixa: 70, pct_lucro: 0.05, lucro_fora_vitaminas: 14200, base: 710,
      condicoes: { faixa_70: true, lucratividade: true, identificacao: false },
      liberada: false, valor_hoje: 0, valor_se_liberar: 710,
      bonus: {
        pct_total: 0.36, valor: 255.6,
        itens: [
          { indicador: "Identificação", ok: true, pct: 0.06, marcado: true },
          { indicador: "Prateleiras", ok: true, pct: 0.06, marcado: true },
          { indicador: "Vencimento", ok: false, pct: 0.06, marcado: false },
          { indicador: "Pós-venda", ok: true, pct: 0.12, marcado: true },
          { indicador: "Farmácia Popular", ok: true, pct: 0.12, marcado: true },
          { indicador: "Lucratividade (bônus)", ok: false, pct: 0.58, marcado: true },
          { indicador: "Notas em dia", ok: true, pct: -0.05, marcado: true },
        ],
      },
      ritmo: { faixa: 90, valor: 1300 },
    },
    ranking: { posicao: 4, total: 6 },
    parados: [
      { codigo: 701, nome: "OLEO CORPORAL AMENDOAS 200ML", estoque: 14, preco: 21.9, motivo: "da mesma categoria que você mais vende" },
      { codigo: 702, nome: "ESMALTE CREMOSO VERMELHO", estoque: 9, preco: 7.5, motivo: "do mesmo laboratório que você vende" },
      { codigo: 703, nome: "SABONETE INTIMO 200ML", estoque: 6, preco: 16.9, motivo: "da mesma categoria que você mais vende" },
    ],
    sugestoes: [
      { origem: "cadastro", produto: "INFRALAX C/30", sugestao: "MAGNESIO DIMALATO 500MG C/60", preco: 34.9, conversao_equipe: 0.13, minha_conversao: 0.05, vendas_produto: 22 },
      { origem: "cadastro", produto: "FINASTERIDA 1MG C/30", sugestao: "MINOXIDIL SPRAY 50ML", preco: 59.9, conversao_equipe: 0.21, minha_conversao: 0.08, vendas_produto: 12 },
      { origem: "clientes", produto: "FRALDA INFANTIL G 30UN", sugestao: "LENCO UMEDECIDO 50UN", preco: 12.9, conversao_equipe: 0.18, minha_conversao: null, vendas_produto: 140 },
    ],
    vencendo: { faturamento: 860.4, lucro: 412.1, itens: 23, posicao: 3, total: 6 },
    campanha_indicacao: {
      unidades: 14, valor: 498.6, posicao: 2, participantes: 6, ganho_estimado: 80,
      semanas: [
        { inicio: "2026-09-28", fim: "2026-10-04", unidades: 3, valor_unidade: 5, ganho: 15 },
        { inicio: "2026-10-05", fim: "2026-10-11", unidades: 5, valor_unidade: 7, ganho: 35 },
        { inicio: "2026-10-12", fim: "2026-10-18", unidades: 4, valor_unidade: 5, ganho: 20 },
        { inicio: "2026-10-19", fim: "2026-10-25", unidades: 2, valor_unidade: 5, ganho: 10 },
      ],
      semana_atual: { inicio: "2026-10-26", fim: "2026-11-01", unidades: 3, valor_unidade: 5, faltam_para_valor_maior: 2, paga_no_proximo_mes: true },
      top_produtos: [{ codigo: 54176, nome: "CABELOS UNHAS E PELES 500MG C/60 CAPS" }, { codigo: 48935, nome: "OMEGA 3 1000 MG C/120" }],
    },
    mix: {
      vendas_4sku_001: 37, valor_promocao: 6120, qtd_promocao: 402, pct_promocao: 0.129,
      top_vendido: { codigo: 1, nome: "DIPIRONA MONOIDRATADA 1G 10 COMP", qtd: 182 },
      top_lucrativo: { codigo: 2, nome: "PROTETOR SOLAR FPS 50 200ML", lucro: 734.5 },
    },
  },
  loja: {
    vencendo: [
      { codigo: 11, nome: "VITAMINA C 1G 10 EFERV", qtd: 6, vencimento: "2026-11-05", dias: 9, preco: 12.9 },
      { codigo: 12, nome: "SHAMPOO ANTICASPA 200ML", qtd: 3, vencimento: "2026-11-18", dias: 22, preco: 19.9 },
      { codigo: 13, nome: "SORO FISIOLOGICO 500ML", qtd: 12, vencimento: "2026-11-30", dias: 34, preco: 4.5 },
      { codigo: 14, nome: "ALBENDAZOL 400MG 1 COMP", qtd: 8, vencimento: "2026-12-10", dias: 44, preco: null },
    ],
    vencendo_loja: { faturamento: 4310, itens: 141 },
    promocoes: [
      { codigo: 21, nome: "FRALDA INFANTIL G 30UN", termino: "2026-10-31" },
      { codigo: 22, nome: "PROTETOR SOLAR FPS 30 120ML", termino: "2026-11-15" },
    ],
    arrasto: [
      { codigo: 31, nome: "LENCO UMEDECIDO 50UN", vendas: 48 },
      { codigo: 32, nome: "POMADA PARA ASSADURA 45G", vendas: 31 },
    ],
    oportunidades: [{ codigo: 41, nome: "COLAGENO HIDROLISADO 120 CAPS", rank_lucro: 2, qtd: 9 }],
    campanha_indicacao: [
      { codigo: 54176, nome: "CABELOS UNHAS E PELES 500MG C/60 CAPS", estoque: 84, preco: 36.9, vendidos_mes: 334 },
      { codigo: 48935, nome: "OMEGA 3 1000 MG C/120 KATIGUA", estoque: 52, preco: 37.5, vendidos_mes: 238 },
      { codigo: 48163, nome: "MAGNESIO DIMALATO 500MG C/60 CAPS", estoque: 61, preco: 34.9, vendidos_mes: 310 },
    ],
    campanha_indicacao_regra: { limite_semanal: 4, valor_ate_limite: 5, valor_acima_limite: 7 },
    campanha_indicacao_periodo: { mes: "10/2026", inicio: "2026-09-28", fim: "2026-10-25", semana_atual: { inicio: "2026-10-26", fim: "2026-11-01", mes: "11/2026" } },
    sazonais: [
      { chave: "este_mes", mes: 10, ano: 2025, itens: [{ codigo: 51, nome: "REPELENTE SPRAY 100ML", posicao: 1 }, { codigo: 52, nome: "PARACETAMOL 750MG 20 COMP", posicao: 2 }] },
      { chave: "proximo_mes", mes: 11, ano: 2025, itens: [{ codigo: 53, nome: "PROTETOR SOLAR FPS 50 200ML", posicao: 1 }] },
    ],
  },
};

// ---------------------------------------------------------------------------
// Acesso ao Supabase
// ---------------------------------------------------------------------------
async function iniciarSupabase() {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm");
  sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
}

const emailDo = (codigo) => `${String(codigo).trim()}@${DOMINIO_EMAIL}`;

function traduzErroLogin(msg = "") {
  if (/invalid login/i.test(msg)) return "Código ou senha incorretos. Se ainda não criou sua senha, toque em “Primeiro acesso”.";
  if (/banned/i.test(msg)) return "Seu acesso foi encerrado. Fale com o seu supervisor.";
  if (/fetch|network/i.test(msg)) return "Sem conexão com a internet. Tente de novo.";
  return "Não foi possível entrar agora. Tente de novo em instantes.";
}

function traduzErroCadastro(msg = "") {
  if (/already registered|already been registered/i.test(msg)) return "Este código já tem acesso. Volte e use “Entrar”. Se esqueceu a senha, fale com o supervisor.";
  if (/password/i.test(msg)) return "A senha precisa ter pelo menos 6 caracteres.";
  if (/database error/i.test(msg)) return "Não foi possível criar o acesso. Confira o código e o CPF (precisam ser os do seu cadastro no Automatiza). Se este código já tiver acesso, fale com o supervisor.";
  if (/fetch|network/i.test(msg)) return "Sem conexão com a internet. Tente de novo.";
  return "Não foi possível criar o acesso agora. Tente de novo em instantes.";
}

async function carregarDados() {
  if (DEMO) {
    const gestor = new URLSearchParams(location.search).has("gestor");
    Object.assign(estado, {
      perfil: { ...EXEMPLO.perfil, gestor, nome: gestor ? "Gerente Exemplo" : EXEMPLO.perfil.nome },
      dados: gestor ? null : EXEMPLO.dados,
      ranking: EXEMPLO.ranking,
      loja: EXEMPLO.loja,
      atualizadoEm: EXEMPLO.atualizadoEm,
      equipe: gestor ? equipeExemplo() : [],
      gestao: gestor ? (await import("./exemplo-gestao.js")).default : null,
    });
    await carregarPopular();
    await carregarEscala();
    await fecharCarga();
    return;
  }
  // "gestor" só existe depois da atualização do banco; sem ela, segue como vendedor
  let { data: perfil, error: e1 } = await sb.from("vendedores").select("codigo,nome,ativo,bloqueado,gestor").eq("user_id", (await sb.auth.getUser()).data.user?.id).maybeSingle();
  if (e1) ({ data: perfil, error: e1 } = await sb.from("vendedores").select("codigo,nome,ativo,bloqueado").maybeSingle());
  if (e1) throw e1;
  if (!perfil || !perfil.ativo || perfil.bloqueado) {
    await sb.auth.signOut();
    estado.logado = false;
    estado.erro = "Seu acesso foi encerrado. Fale com o seu supervisor.";
    return;
  }
  const [{ data: inds, error: e2 }, { data: rk, error: e3 }, { data: sinc }, { data: vend }] = await Promise.all([
    perfil.gestor
      ? sb.from("indicadores").select("codigo,mesano,dados,atualizado_em")
      : sb.from("indicadores").select("codigo,mesano,dados,atualizado_em").eq("codigo", perfil.codigo),
    sb.from("ranking").select("*").order("posicao"),
    sb.from("sincronizacao").select("atualizado_em").maybeSingle(),
    perfil.gestor ? sb.from("vendedores").select("codigo,nome,ativo,tem_meta") : Promise.resolve({ data: [] }),
  ]);
  if (e2) throw e2;
  if (e3) throw e3;
  const { data: lj } = await sb.from("loja").select("dados").eq("id", 1).maybeSingle().then((r) => r, () => ({ data: null }));
  estado.loja = lj?.dados || null;
  // painel de gestão: só diretoria/gerência (a tabela também é protegida no banco)
  const { data: gs } = perfil.gestor
    ? await sb.from("gestao").select("dados,atualizado_em").eq("id", 1).maybeSingle().then((r) => r, () => ({ data: null }))
    : { data: null };
  estado.gestao = gs?.dados ? { ...gs.dados, atualizado_em: gs.atualizado_em } : null;
  const comMes = (x) => (x ? { ...x.dados, mesano: x.mesano } : null);
  const ind = (inds || []).find((x) => x.codigo === perfil.codigo);
  estado.perfil = perfil;
  estado.dados = comMes(ind);
  const fotos = Object.fromEntries((rk || []).map((r) => [r.codigo, r.foto]));
  estado.equipe = perfil.gestor
    ? (vend || []).filter((v) => v.ativo && v.tem_meta).map((v) => ({
        codigo: v.codigo, nome: v.nome, foto: fotos[v.codigo] || null,
        dados: comMes((inds || []).find((x) => x.codigo === v.codigo)),
      }))
    : [];
  estado.ranking = rk || [];
  estado.atualizadoEm = sinc?.atualizado_em || ind?.atualizado_em || null;
  await carregarPopular();
  await carregarEscala();
  await fecharCarga();
}

// ---------------------------------------------------------------------------
// Mês atual x mês anterior (fechado)
// ---------------------------------------------------------------------------
const CAMPOS_PERIODO = ["dados", "ranking", "equipe", "gestao", "atualizadoEm"];
const foto = (rk, cod) => (rk || []).find((r) => r.codigo === cod)?.foto || null;

// guarda o mês atual recém-carregado e, se o usuário está vendo o mês anterior, reaplica
async function fecharCarga() {
  estado.snapAtual = Object.fromEntries(CAMPOS_PERIODO.map((k) => [k, estado[k]]));
  if (estado.anterior) {
    try { estado.snapAnterior = await carregarAnterior(); } catch (ex) { console.warn("Mês anterior", ex); }
    if (estado.snapAnterior) Object.assign(estado, estado.snapAnterior);
  }
}

async function carregarAnterior() {
  const gestor = !!estado.perfil?.gestor;
  if (DEMO) {
    const dd = (x, f) => (x ? { ...x, mesano: "2026-09", mes_fechado: true, faturamento: Math.round(x.faturamento * f), pct_meta: x.pct_meta * f, hoje: { faturamento: 0, atendimentos: 0 } } : null);
    return {
      dados: dd(EXEMPLO.dados, 1.18),
      ranking: EXEMPLO.ranking.map((r, i) => ({ ...r, posicao: [2, 1, 4, 3, 6, 5][i] })).sort((a, b) => a.posicao - b.posicao),
      equipe: (estado.snapAtual?.equipe || []).map((m) => ({ ...m, dados: dd(m.dados, 1.1) })),
      gestao: gestor ? { mes: "09/2026", mes_fechado: true, vendas: (await import("./exemplo-gestao.js")).default.vendas, margem: (await import("./exemplo-gestao.js")).default.margem } : null,
      atualizadoEm: new Date().toISOString(),
    };
  }
  const p = estado.perfil;
  const [{ data: inds }, { data: rk }, gs] = await Promise.all([
    p.gestor ? sb.from("indicadores_anterior").select("codigo,mesano,dados,atualizado_em")
      : sb.from("indicadores_anterior").select("codigo,mesano,dados,atualizado_em").eq("codigo", p.codigo),
    sb.from("ranking_anterior").select("*").order("posicao"),
    p.gestor ? sb.from("gestao").select("dados,atualizado_em").eq("id", 2).maybeSingle().then((r) => r, () => ({ data: null })) : Promise.resolve({ data: null }),
  ]);
  const comMes = (x) => (x ? { ...x.dados, mesano: x.mesano } : null);
  const ind = (inds || []).find((x) => x.codigo === p.codigo);
  return {
    dados: comMes(ind),
    ranking: rk || [],
    equipe: p.gestor ? (estado.snapAtual?.equipe || []).map((m) => ({ ...m, foto: foto(rk, m.codigo) || m.foto, dados: comMes((inds || []).find((x) => x.codigo === m.codigo)) })) : [],
    gestao: gs?.data?.dados ? { ...gs.data.dados, atualizado_em: gs.data.atualizado_em } : null,
    atualizadoEm: ind?.atualizado_em || gs?.data?.atualizado_em || null,
  };
}

async function trocarMes() {
  estado.anterior = !estado.anterior;
  if (estado.anterior) {
    app.querySelector("#conteudo")?.insertAdjacentHTML("afterbegin", `<p class="nota centro">Carregando o mês anterior…</p>`);
    try { estado.snapAnterior = await carregarAnterior(); } catch (ex) { console.warn(ex); estado.snapAnterior = null; }
    Object.assign(estado, estado.snapAnterior || { dados: null, ranking: [], equipe: [], gestao: null });
  } else if (estado.snapAtual) {
    Object.assign(estado, estado.snapAtual);
  }
  render();
}

// sincronização parada? (só a gestão vê o aviso; horário de funcionamento do agendador 7h-22h)
function avisoSincronizacao() {
  if (!estado.perfil?.gestor || estado.anterior || DEMO) return "";
  const t = estado.snapAtual?.atualizadoEm;
  if (!t) return "";
  const min = (Date.now() - new Date(t).getTime()) / 60000;
  const h = new Date().getHours();
  if (min < 60 || h < 8 || h >= 22) return "";
  const quando = new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return `<div class="alerta" style="margin:0 0 4px">${I.alerta}<div><strong>Sincronização parada</strong><span>A última atualização foi em ${quando}. Confira o agendador no SV-MATRIZ (sincronizador.log).</span></div></div>`;
}

// ---------------------------------------------------------------------------
// Moldura das telas internas
// ---------------------------------------------------------------------------
const ABAS = [
  ["mes", "Meu Mês", I.mes],
  ["indicadores", "Indicadores", I.indicadores],
  ["vender", "Vender", I.vender],
  ["premio", "Prêmio", I.premio],
  ["ranking", "Ranking", I.ranking],
];
const abasDe = (...ids) => ids.map((id) => ABAS.find((a) => a[0] === id));

function moldura(aba, titulo, subtitulo, corpo) {
  const d = dadosAlvo() || estado.dados || estado.equipe.find((m) => m.dados)?.dados;
  const vendo = VER != null ? membro(VER) : null;
  const abas = vendo
    ? [["equipe", "Equipe", I.equipe], ...abasDe("mes", "indicadores", "premio").map(([id, rot, ic]) => [`v/${VER}/${id}`, rot.replace("Meu ", ""), ic, id])]
    : estado.perfil?.gestor ? [["equipe", "Equipe", I.equipe], ["gestao", "Gestão", I.gestao], ["assistente", "Assistente", I.ia], ...abasDe("vender", "ranking")] : ABAS;
  return `
    ${DEMO ? `<div class="aviso-demo">Modo demonstração · números de exemplo</div>` : ""}
    <header class="topo">
      <div class="topo-linha">
        <div class="marca"><img class="simbolo" src="icones/simbolo-64.png" alt="" width="26" height="26"><span>FARMANUTRI</span></div>
        <div class="topo-linha">
          <button type="button" class="topo-mes" data-acao="trocar-mes" aria-label="${estado.anterior ? "Voltar ao mês atual" : "Ver o mês anterior"}">${esc(nomeMes(d?.mesano))} <span aria-hidden="true">⇄</span></button>
          <a class="topo-atendimento" href="atendimento/" aria-label="Abrir o atendimento BOTFARMANUTRI">Atendimento</a>
          <button class="sair" data-acao="sair" type="button">Sair</button>
        </div>
      </div>
      ${subtitulo ? `<p style="margin-top:10px">${subtitulo}</p>` : ""}
      <h1>${titulo}</h1>
    </header>
    ${vendo ? `<a class="vendo" href="#/equipe">${I.voltar}<span>Vendo <strong>${esc(vendo.nome)}</strong> · voltar para a equipe</span></a>` : ""}
    ${estado.anterior ? `<button type="button" class="faixa-anterior" data-acao="trocar-mes">${I.relogioP}<span>Mês fechado: <b>${esc(nomeMes(d?.mesano) || "mês anterior")}</b> · toque para voltar ao mês atual</span></button>`
      : aba === "popular" || aba === "escala" ? "" : `<button type="button" class="link-anterior" data-acao="trocar-mes">Ver resultados do mês anterior</button>`}
    <main id="conteudo" tabindex="-1">
      ${avisoSincronizacao()}
      ${corpo}
      ${estado.atualizadoEm ? `<p class="nota centro">Atualizado às ${hora(estado.atualizadoEm)} · dados do Automatiza</p>` : ""}
    </main>
    <nav class="abas" aria-label="Navegação principal"><div class="dentro" style="grid-template-columns:repeat(${abas.length},minmax(0,1fr))">
      ${abas.map(([id, rot, ic, base]) => `<a href="#/${id}" ${(base || id) === aba && (vendo ? id !== "equipe" : true) ? 'aria-current="page"' : ""}>${ic}${rot}${seloAba(base || id)}</a>`).join("")}
    </div></nav>
    ${popAvisoHTML()}${popRetornoHTML()}`;
}

function semDados(aba, titulo) {
  const msg = estado.perfil?.gestor && VER == null
    ? "Você não tem meta própria neste mês. Veja os números de todos na aba Equipe."
    : "Ainda não há números neste mês. Assim que houver vendas e meta cadastradas, eles aparecem aqui.";
  return moldura(aba, titulo, "", `${aba === "mes" ? popAlertaMes() + escCartaoMes() : aba === "indicadores" ? popCartaoIndicadores() : ""}<section class="cartao"><p style="margin:0;font-weight:600">${msg}</p></section>`);
}

// ---------------------------------------------------------------------------
// Tela: Meu Mês
// ---------------------------------------------------------------------------
function telaMes() {
  const d = dadosAlvo();
  if (!d) return semDados("mes", "Meu Mês");
  const primeiroNome = esc(String(perfilAlvo()?.nome || "").split(" ")[0]);
  if (d.sem_meta) {
    return moldura("mes", "Sua meta ainda não foi cadastrada", `Olá, ${primeiroNome}`, `
      ${popAlertaMes()}${escCartaoMes()}
      <section class="cartao"><span class="rotulo">Vendido no mês</span><span class="valor-g">${brl(d.faturamento)}</span></section>`);
  }
  const prox = d.proxima_faixa;
  const titulo = d.supermeta ? "Supermeta batida! Parabéns!" : prox ? `Faltam ${brl(prox.falta)} para ${prox.faixa === "super" ? "a Supermeta" : `os ${prox.faixa}%`}` : "Meta batida!";
  const escala = d.meta * 1.1;
  const largura = Math.min(d.faturamento / escala, 1) * 100;
  const marcas = d.faixas.map((f) => `<div class="barra-marca" style="left:calc(${(f.valor / escala) * 100}% - 1px)"></div>`).join("");
  const faixas = d.faixas.map((f0) => {
    const f = { ...f0, atingida: f0.atingida || d.faturamento > f0.valor };
    const ehProx = prox && f.faixa === prox.faixa && !f.atingida;
    const icone = f.atingida ? I.ok : ehProx ? I.relogio : f.faixa === "super" ? I.estrela : I.vazio;
    const dir = f.atingida ? "<b>Atingida</b>" : `<b>faltam ${brl(f.valor - d.faturamento)}</b>`;
    return `<div class="faixa ${f.atingida ? "ok" : ""} ${ehProx ? "proxima" : ""}"><span>${icone}${nomeFaixa(f.faixa)} · ${brl(f.valor)}</span><span>${dir}</span></div>`;
  }).join("");
  const metaHoje = d.meta_hoje || 0;
  const fechado = estado.anterior || d.mes_fechado;
  const blocoDia = fechado ? `
    <section class="cartao" style="gap:4px">
      <span class="rotulo">Resultado final do mês</span>
      <span class="valor-m ${d.pct_meta >= 1 ? "verde" : ""}">${pct(d.pct_meta)} da meta</span>
      <span class="nota">${brl(d.faturamento)} vendidos · meta ${brl(d.meta)}</span>
    </section>` : null;
  return moldura("mes", fechado ? (d.supermeta ? "Supermeta batida!" : d.pct_meta >= 1 ? "Meta batida!" : "Mês encerrado") : titulo, `Olá, ${primeiroNome}`, `
    ${popAlertaMes()}${escCartaoMes()}
    <section class="cartao">
      <div class="linha-base"><span class="rotulo">Vendido no mês</span><span class="rotulo">Meta ${brl(d.meta)}</span></div>
      <div style="display:flex;align-items:baseline;gap:8px"><span class="valor-g">${brl(d.faturamento)}</span><span class="valor-p azul" style="font-size:16px">${pct(d.pct_meta)}</span></div>
      <div class="barra" role="img" aria-label="${pct(d.pct_meta)} da meta">
        <div class="barra-cheia" style="width:${largura}%"></div>${marcas}
      </div>
      <div class="faixas">${faixas}</div>
    </section>
    ${blocoDia ?? `<div class="grade-2">
      <section class="cartao">
        <span class="rotulo">${VER != null ? "Meta de hoje" : "Sua meta de hoje"}</span>
        <span class="valor-m azul">${brl(metaHoje)}</span>
        <span class="nota">${d.calendario.restantes} ${d.calendario.restantes === 1 ? "dia" : "dias"} de venda restantes</span>
      </section>
      <section class="cartao">
        <span class="rotulo">Se mantiver o ritmo</span>
        <span class="valor-m ${d.pct_projecao >= 1 ? "verde" : ""}">${pct(d.pct_projecao)}</span>
        <span class="nota">projeção ${brl(d.projecao)}</span>
      </section>
    </div>
    <section class="cartao" style="flex-direction:row;justify-content:space-between;align-items:center">
      <div style="display:flex;flex-direction:column">
        <span class="rotulo">Hoje até agora</span>
        <span class="valor-p">${brl(d.hoje.faturamento)} <span class="rotulo">de ${brl(metaHoje)}</span></span>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end">
        <span class="rotulo">Atendimentos</span>
        <span class="valor-p">${d.hoje.atendimentos}</span>
      </div>
    </section>`}
    ${blocoIndicacao(d, false)}`);
}

// Campanha de indicação (grupo 30): prêmio em dinheiro à parte da premiação.
// Regra: semana inteira (seg a dom), até 4 unidades R$ 5,00 cada; acima de 4, todas da semana a R$ 7,00.
// A semana é paga no mês em que termina; vendas canceladas e unidades devolvidas não contam.
// Posição em listas: o vendedor só vê se estiver entre os 3 primeiros (evita expor últimos lugares);
// a gestão vê sempre, com o total.
const posicaoTexto = (pos, total) => (!pos ? "" : estado.perfil?.gestor ? `${pos}º de ${total}` : pos <= 3 ? `${pos}º lugar` : "");
const MESES_NOME = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMesAno = (mmYYYY) => (mmYYYY ? MESES_NOME[Number(mmYYYY.slice(0, 2)) - 1] : "");
// "Período de outubro: 28/09 a 25/10" (+ aviso da semana que já conta para o mês seguinte)
function periodoCampanha(curto) {
  const p = dadosAlvo()?.campanha_indicacao_periodo || estado.loja?.campanha_indicacao_periodo;
  if (!p) return "";
  const prox = !estado.anterior && p.semana_atual && p.semana_atual.mes !== p.mes;
  return `<div class="periodo">${I.relogioP}<span>Período de ${nomeMesAno(p.mes)}: <b>${dataCurta(p.inicio)} a ${dataCurta(p.fim)}</b>${prox && !curto ? ` · a semana ${dataCurta(p.semana_atual.inicio)}–${dataCurta(p.semana_atual.fim)} já conta para ${nomeMesAno(p.semana_atual.mes)}` : ""}</span></div>`;
}

function blocoIndicacao(d, completo) {
  const c = d?.campanha_indicacao;
  if (!c) return "";
  const r = estado.loja?.campanha_indicacao_regra || { limite_semanal: 4, valor_ate_limite: 5, valor_acima_limite: 7 };
  const sa = c.semana_atual || { unidades: 0, faltam_para_valor_maior: r.limite_semanal + 1, valor_unidade: r.valor_ate_limite };
  const maior = sa.faltam_para_valor_maior === 0;
  const barra = Math.min(sa.unidades / (r.limite_semanal + 1), 1) * 100;
  const semanas = (c.semanas || []).map((w) => `
    <div class="prod"><div class="prod-nome">${dataCurta(w.inicio)} a ${dataCurta(w.fim)}${w.em_andamento ? ` <span class="selo" style="font-size:11px;padding:0 8px">em andamento</span>` : ""}<span class="nota">${num(w.unidades, 0)} un. × ${brl(w.valor_unidade, 2)}</span></div><strong>${brl(w.ganho, 2)}</strong></div>`).join("");
  return `
    <section class="cartao indicacao" style="gap:8px">
      <div class="linha-base"><h2 style="margin:0">Campanha Indicação</h2><span class="selo verde">prêmio à parte</span></div>
      ${periodoCampanha(!completo)}
      <div class="linha" style="align-items:flex-end">
        <div style="display:flex;flex-direction:column">
          <span class="rotulo">Você ganha no período</span>
          <span class="valor-m verde">${brl(c.ganho_estimado || 0, 2)}</span>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end">
          <span class="valor-p">${num(c.unidades, 0)} <span class="rotulo">un.</span></span>
          <span class="nota">${posicaoTexto(c.posicao, c.participantes) ? `${posicaoTexto(c.posicao, c.participantes)} na equipe` : "no período"}</span>
        </div>
      </div>
      ${estado.anterior ? "" : `<div class="mini-cartao" style="gap:6px">
        <div class="linha-base"><span class="rotulo">Esta semana${sa.inicio ? ` (${dataCurta(sa.inicio)} a ${dataCurta(sa.fim)})` : ""}</span><strong>${num(sa.unidades, 0)} un. · ${brl(sa.valor_unidade, 2)} cada</strong></div>
        <div class="barra fina"><div class="barra-cheia" style="width:${barra}%;background:${maior ? "var(--verde)" : "var(--azul)"}"></div></div>
        <span class="nota" style="font-size:13px">${maior
          ? `Passou de ${r.limite_semanal}: todas as unidades desta semana valem ${brl(r.valor_acima_limite, 2)}.`
          : `Venda mais <b>${sa.faltam_para_valor_maior}</b> até domingo e todas as unidades da semana passam a valer ${brl(r.valor_acima_limite, 2)}.`}${sa.paga_no_proximo_mes ? " Esta semana termina no mês que vem e entra no pagamento de lá." : ""}</span>
      </div>`}
      ${completo ? `
        <span class="nota" style="font-size:13px">Regra: até ${r.limite_semanal} unidades na semana, ${brl(r.valor_ate_limite, 2)} cada; acima de ${r.limite_semanal}, ${brl(r.valor_acima_limite, 2)} cada (todas da semana). Conta a semana inteira, de segunda a domingo, e ela é paga no mês em que termina. Vendas canceladas e unidades devolvidas não contam. Valor estimado, sujeito à conferência da gerência.</span>
        ${semanas ? `<div class="lista-prod" style="padding:0">${semanas}</div>` : ""}
        ${c.top_produtos?.length ? `<span class="nota" style="font-size:13px">Seus mais vendidos: ${esc(c.top_produtos.map((p) => p.nome).join(", "))}</span>` : ""}`
        : `<a class="link" href="#/${VER != null ? `v/${VER}/premio` : "premio"}" style="font-size:14px">Ver semanas e regra</a>`}
      ${!c.unidades ? `<span class="nota" style="font-size:13px">Os produtos da campanha estão na aba Vender.</span>` : ""}
    </section>`;
}

// ---------------------------------------------------------------------------
// Tela: Indicadores
// ---------------------------------------------------------------------------
function barraIndicador(rotulo, valorTxt, largura, cor, marca, aria, legenda) {
  return `
    <div style="display:flex;flex-direction:column;gap:6px">
      <div class="linha-base"><span style="font-size:15px;font-weight:700">${rotulo}</span><span class="valor-p" style="font-size:18px">${valorTxt}</span></div>
      <div class="barra fina" role="img" aria-label="${aria}">
        <div class="barra-cheia" style="width:${Math.max(0, Math.min(largura, 100))}%;background:${cor}"></div>
        ${marca != null ? `<div class="barra-marca" style="left:calc(${marca}% - 1px)"></div>` : ""}
      </div>
      ${legenda ? `<span class="nota" style="font-size:13px">${legenda}</span>` : ""}
    </div>`;
}

function telaIndicadores() {
  const d = dadosAlvo();
  if (!d) return semDados("indicadores", "Meus Indicadores");
  const i = d.indicadores;
  const ident = i.identificacao ?? 0;
  const lucr = i.lucratividade ?? 0;
  const escalaLucr = Math.max(i.lucratividade_minima, lucr, 1) * 1.25;
  const daLoja = i.identificacao_escopo === "loja";
  const alerta = i.vendas && ident <= 0.5 ? `
    <section class="alerta">${I.alerta}<div>
      <strong>Identificação ${daLoja ? "da loja " : ""}abaixo de 50%</strong>
      <span>${daLoja
        ? `Faltam ${i.faltam_identificar} vendas identificadas na loja para liberar a premiação de todos. Peça o CPF em todas as vendas!`
        : `Peça o CPF em mais ${i.faltam_identificar} ${i.faltam_identificar === 1 ? "venda" : "vendas"} para liberar a sua premiação.`}</span>
    </div></section>` : "";
  const itens = d.premiacao?.bonus?.itens || [];
  const checklist = itens.length ? `
    <section class="cartao">
      <h2>Checklist do mês <span class="rotulo" style="font-weight:500">· marcado pelo supervisor</span></h2>
      <div class="checklist">
        ${itens.map((it) => it.ok && it.marcado
          ? `<span>${I.ok}${esc(it.indicador)}</span>`
          : `<span class="pendente">${it.marcado ? I.xis : I.tracejado}${esc(it.indicador)}${it.marcado ? "" : ": pendente"}</span>`).join("")}
      </div>
    </section>` : "";
  return moldura("indicadores", "Meus Indicadores", "", `
    ${alerta}
    ${popCartaoIndicadores()}
    <section class="cartao" style="gap:14px">
      ${barraIndicador(`Identificação de clientes${daLoja ? " (loja)" : ""}`, pct(i.identificacao), ident * 100, ident > 0.5 ? "var(--verde)" : "var(--ouro)", 50,
        `${pct(i.identificacao)} de identificação; mínimo 50%`, `${i.vendas_identificadas} de ${i.vendas} vendas · mínimo para premiação: 50%`)}
      ${barraIndicador("Lucratividade", `<span class="${lucr > i.lucratividade_minima ? "verde" : ""}">${num(i.lucratividade)}%</span>`,
        (lucr / escalaLucr) * 100, lucr > i.lucratividade_minima ? "var(--verde)" : "var(--ouro)", (i.lucratividade_minima / escalaLucr) * 100,
        `${num(i.lucratividade)}% de lucratividade; mínimo ${num(i.lucratividade_minima, 0)}%`, `Mínimo da sua função: ${num(i.lucratividade_minima, 0)}% · sem vitaminas`)}
      ${barraIndicador("Vendas com mais de 1 item", pct(i.pct_mais_de_1_sku), (i.pct_mais_de_1_sku || 0) * 100, "var(--azul)", null,
        `${pct(i.pct_mais_de_1_sku)} das vendas com mais de 1 item`, "")}
    </section>
    <div class="grade-2">
      <section class="cartao"><span class="rotulo">Ticket médio</span><span class="valor-m" style="font-size:22px">${brl(i.ticket_medio, 2)}</span></section>
      <section class="cartao"><span class="rotulo">Itens por venda</span><span class="valor-m" style="font-size:22px">${num(i.itens_por_venda)}</span></section>
    </div>
    ${blocoMix(d)}
    ${checklist}`);
}

// ---------------------------------------------------------------------------
// Tela: Premiação
// ---------------------------------------------------------------------------
function telaPremio() {
  const d = dadosAlvo();
  if (!d || !d.premiacao) return semDados("premio", "Minha Premiação");
  const p = d.premiacao;
  const i = d.indicadores;
  const motivos = [];
  if (!p.condicoes.faixa_70) motivos.push(`passar de 70% da meta (faltam ${brl(d.faixas[0].valor - d.faturamento)})`);
  if (!p.condicoes.lucratividade) motivos.push(`lucratividade acima de ${num(i.lucratividade_minima, 0)}% (está em ${num(i.lucratividade)}%)`);
  if (!p.condicoes.identificacao) motivos.push(`identificação acima de 50% (está em ${pct(i.identificacao)})`);
  const textoBloqueio = !p.liberada
    ? `<p style="margin:0;font-size:14px;line-height:19px;font-weight:600">Para liberar: ${esc(motivos.join("; "))}.${p.condicoes.faixa_70 ? ` Liberando, hoje você já teria <span class="verde" style="font-weight:800">${brl(p.valor_se_liberar)}</span>.` : ""}</p>`
    : `<p style="margin:0;font-size:14px;font-weight:600">Faixa ${p.faixa}% atingida: ${pct(p.pct_lucro, 1)} do lucro sem vitaminas.</p>`;
  const cond = (ok, texto, valor) => `
    <div class="condicao ${ok ? "" : "falhou"}"><span>${ok ? I.ok : I.xis}${texto}</span><span style="color:${ok ? "var(--cinza)" : "inherit"}">${valor}</span></div>`;
  const tabela = [[70, 0.05], [80, 0.065], [90, 0.075], [100, 0.085]].map(([f, x]) => `
    <div class="${p.faixa === f ? "atual" : ""}"><small>${f}%</small><strong>${num(x * 100, x * 100 % 1 ? 1 : 0)}%</strong></div>`).join("");
  const bonus = p.bonus;
  return moldura("premio", "Minha Premiação", "", `
    <section class="cartao" style="gap:12px">
      <div class="linha">
        <div style="display:flex;flex-direction:column">
          <span class="rotulo" style="font-size:14px">Se o mês fechar hoje</span>
          <span class="valor-g" style="font-size:30px">${brl(p.valor_hoje)}</span>
        </div>
        <span class="selo ${p.liberada ? "verde" : ""}">${p.liberada ? "Liberada" : "Bloqueada"}</span>
      </div>
      ${textoBloqueio}
      <div class="divisor"></div>
      <div class="linha">
        <div style="display:flex;flex-direction:column">
          <span class="rotulo" style="font-size:14px">Mantendo o ritmo até o fim do mês</span>
          <span class="nota" style="font-size:13px">${p.ritmo.faixa ? `faixa ${p.ritmo.faixa}%` : "abaixo de 70%"} · se as condições forem cumpridas</span>
        </div>
        <span class="valor-m verde">${brl(p.ritmo.valor)}</span>
      </div>
    </section>
    <section class="cartao" style="gap:8px">
      <h2>Para liberar a premiação</h2>
      ${cond(p.condicoes.faixa_70, "Passar de 70% da meta", pct(d.pct_meta))}
      ${cond(p.condicoes.lucratividade, `Lucratividade acima de ${num(i.lucratividade_minima, 0)}%`, `${num(i.lucratividade)}%`)}
      ${cond(p.condicoes.identificacao, "Identificação acima de 50%", pct(i.identificacao))}
    </section>
    <section class="cartao" style="gap:8px">
      <h2>Quanto do lucro vira prêmio</h2>
      <div class="tabela-faixas">${tabela}</div>
      <span class="nota" style="font-size:13px">Faixa de meta atingida · % sobre o lucro sem vitaminas (${brl(p.lucro_fora_vitaminas)} até agora)</span>
    </section>
    <section class="cartao" style="gap:8px">
      <div class="linha"><h2>Bônus por indicadores</h2><span class="valor-p">${brl(bonus.valor)}</span></div>
      <span class="nota" style="font-size:13px">${bonus.pct_total >= 0 ? "+" : ""}${pct(bonus.pct_total)} sobre a base de ${brl(p.base)} · identificação, prateleiras e vencimento +6% cada · pós-venda e Farmácia Popular +12% cada · lucratividade +58% · notas pendentes −5%</span>
    </section>
    ${blocoIndicacao(d, true)}`);
}

// ---------------------------------------------------------------------------
// Tela: Ranking (só posição dos colegas; o próprio % só para o vendedor)
// ---------------------------------------------------------------------------
// Foto do vendedor (coluna FOTO da METAS.xlsx); se não houver ou não carregar, mostra as iniciais
function avatar(r, pequeno = false) {
  const classe = pequeno ? "avatar mini" : "avatar";
  const ini = esc(iniciais(r.nome));
  const foto = typeof r.foto === "string" && /^https:\/\//i.test(r.foto) ? r.foto : "";
  if (!foto) return `<div class="${classe}">${ini}</div>`;
  return `<div class="${classe}" data-ini="${ini}"><img src="${esc(foto)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.textContent=this.parentNode.dataset.ini"></div>`;
}

function telaRanking() {
  const rk = estado.ranking || [];
  const eu = estado.perfil?.codigo;
  const d = estado.dados;
  const gestor = !!estado.perfil?.gestor;
  if (!rk.length) return moldura("ranking", "Ranking do mês", "", `<section class="cartao"><p style="margin:0;font-weight:600">O ranking aparece assim que houver vendas no mês.</p></section>`);
  const porPos = (n) => rk.find((r) => r.posicao === n);
  const degrau = (r, classe, altura, tam) => !r ? "<div></div>" : `
    <div class="${classe}">
      ${r.supermeta ? `<span class="selo-super">SUPERMETA</span>` : ""}
      ${avatar(r)}
      <span class="nome">${r.codigo === eu ? "Você" : esc(r.nome)}</span>
      <div class="degrau" style="height:${altura}px;font-size:${tam}px;${classe === "primeiro" ? "background:var(--azul);color:#fff" : ""}">${r.posicao}º</div>
    </div>`;
  const podio = `
    <section class="cartao podio" style="padding-bottom:0">
      ${degrau(porPos(2), "segundo", 56, 24)}
      ${degrau(porPos(1), "primeiro", 80, 28)}
      ${degrau(porPos(3), "terceiro", 40, 22)}
    </section>`;
  // Diretoria/gerência: lista completa (só ela vê; o banco não entrega as outras posições aos vendedores)
  if (gestor) {
    const resto = rk.filter((r) => r.posicao > 3);
    return moldura("ranking", "Ranking do mês", "", `
      ${podio}
      ${resto.length ? `<section class="cartao lista-rank">
        ${resto.map((r) => `<div class="item"><span class="pos">${r.posicao}º</span>${avatar(r, true)}<span class="quem">${esc(r.nome)}</span>${r.supermeta ? `<span class="selo-super">SUPERMETA</span>` : ""}</div>`).join("")}
      </section>` : ""}
      <p class="nota centro" style="margin:0">Visão da gestão. Os vendedores veem só o pódio e a própria posição.</p>`);
  }
  // Vendedor: pódio + a própria posição (sem expor quem está atrás)
  const minhaPos = d?.ranking?.posicao;
  const noPodio = minhaPos && minhaPos <= 3;
  const meu = minhaPos && !noPodio ? `
    <section class="cartao lista-rank">
      <div class="item eu"><span class="pos">${minhaPos}º</span>${avatar(rk.find((r) => r.codigo === eu) || { nome: estado.perfil?.nome }, true)}<span class="quem">Sua posição</span><span>seu resultado: ${pct(d?.pct_meta)}</span></div>
    </section>` : "";
  const dica = minhaPos && !noPodio
    ? `<section class="cartao" style="flex-direction:row;align-items:center;gap:12px">${I.subir}<span style="font-size:14px;font-weight:600;line-height:18px">${minhaPos - 3 === 1 ? "Falta" : "Faltam"} <strong>${minhaPos - 3} ${minhaPos - 3 === 1 ? "posição" : "posições"}</strong> para o pódio. Cada venda conta!</span></section>`
    : noPodio ? `<section class="cartao" style="flex-direction:row;align-items:center;gap:12px">${I.subir}<span style="font-size:14px;font-weight:600">Você está no pódio! Continue assim.</span></section>` : "";
  return moldura("ranking", "Ranking do mês", "", `
    ${podio}
    ${meu}
    ${dica}
    <p class="nota centro" style="margin:0">Aparecem só os 3 primeiros e a sua posição.</p>`);
}

// ---------------------------------------------------------------------------
// Mix de vendas (na tela Indicadores)
// ---------------------------------------------------------------------------
function blocoMix(d) {
  const m = d?.mix;
  if (!m) return "";
  const prod = (t, extra) => (t ? `<strong>${esc(t.nome)}</strong> <span class="nota">· ${extra}</span>` : "–");
  return `
    <section class="cartao" style="gap:10px">
      <h2>Mix de vendas no mês</h2>
      <div class="grade-2" style="gap:8px">
        <div class="mini-cartao"><span class="rotulo">Vendido em promoção</span><span class="valor-p">${brl(m.valor_promocao)}</span><span class="nota">${pct(m.pct_promocao, 1)} das suas vendas</span></div>
        <div class="mini-cartao"><span class="rotulo">Vendas +4 itens e item R$ 0,01</span><span class="valor-p">${m.vendas_4sku_001 ?? 0}</span></div>
      </div>
      <div class="linha-texto"><span class="rotulo">Seu mais vendido</span>${prod(m.top_vendido, `${num(m.top_vendido?.qtd, 0)} un.`)}</div>
      <div class="linha-texto"><span class="rotulo">Seu mais lucrativo</span>${prod(m.top_lucrativo, "maior lucro no mês")}</div>
    </section>`;
}

// ---------------------------------------------------------------------------
// Tela: Vender (vencendo, promoções, leve junto, oportunidades, sazonais)
// ---------------------------------------------------------------------------
const dataCurta = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "");
const MESES_ABREV = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function telaVender() {
  const lj = estado.loja;
  const d = estado.dados;
  if (!lj) return moldura("vender", "Vender", "", `<section class="cartao"><p style="margin:0;font-weight:600">As listas de produtos aparecem assim que a próxima sincronização terminar.</p></section>`);
  const v = d?.vencendo;
  const meu = v ? `
    <section class="cartao" style="gap:6px">
      <div class="linha-base"><span class="rotulo">Você vendeu de produtos vencendo</span>${posicaoTexto(v.posicao, v.total) ? `<span class="selo">${posicaoTexto(v.posicao, v.total)}</span>` : ""}</div>
      <span class="valor-m">${brl(v.faturamento)}</span>
      <span class="nota" style="font-size:13px">${num(v.itens, 0)} unidades no mês · loja: ${brl(lj.vencendo_loja?.faturamento)}</span>
    </section>` : "";
  const lista = lj.vencendo || [];
  const mostrar = estado.verTodosVencendo ? lista : lista.slice(0, 12);
  const urg = (dias) => (dias == null ? "" : dias <= 15 ? "urgente" : dias <= 45 ? "atencao" : "");
  const vencendo = lista.length ? `
    <section class="cartao lista-prod">
      <h2>Vencendo · ofereça primeiro <span class="rotulo">(${lista.length})</span></h2>
      ${mostrar.map((p) => `
        <div class="prod">
          <div class="prod-nome">${esc(p.nome)}<span class="nota">${num(p.qtd, 0)} un.${p.preco ? ` · ${brl(p.preco, 2)}` : ""}</span></div>
          <span class="vence ${urg(p.dias)}">${I.relogioP}${dataCurta(p.vencimento)}${p.dias != null ? `<small>${p.dias} d</small>` : ""}</span>
        </div>`).join("")}
      ${lista.length > 12 ? `<button class="link" type="button" data-acao="todos-vencendo">${estado.verTodosVencendo ? "Mostrar menos" : `Ver todos os ${lista.length}`}</button>` : ""}
    </section>` : "";
  const simples = (titulo, itens, dir) => (itens?.length ? `
    <section class="cartao lista-prod">
      <h2>${titulo}</h2>
      ${itens.map((p, i) => `<div class="prod"><div class="prod-nome"><span class="num">${i + 1}</span>${esc(p.nome)}</div>${dir ? `<span class="nota">${dir(p)}</span>` : ""}</div>`).join("")}
    </section>` : "");
  const saz = (lj.sazonais || []).filter((s) => s.itens?.length);
  const camp = lj.campanha_indicacao || [];
  const campanha = camp.length ? `
    <section class="cartao lista-prod">
      <h2>Campanha Indicação · prêmio à parte <span class="rotulo">(${camp.length})</span></h2>
      ${periodoCampanha(true)}
      ${camp.slice(0, estado.verTodosCampanha ? 60 : 10).map((p) => `<div class="prod"><div class="prod-nome">${esc(p.nome)}<span class="nota">${p.preco ? `${brl(p.preco, 2)} · ` : ""}${num(p.estoque, 0)} em estoque${p.vendidos_mes ? ` · ${num(p.vendidos_mes, 0)} vendidos no mês` : ""}</span></div></div>`).join("")}
      ${camp.length > 10 ? `<button class="link" type="button" data-acao="todos-campanha">${estado.verTodosCampanha ? "Mostrar menos" : `Ver todos os ${camp.length}`}</button>` : ""}
    </section>` : "";
  const sugs = d?.sugestoes || [];
  const vendaJunto = sugs.length ? `
    <section class="cartao lista-prod junto">
      <h2>Venda junto · aumente seu ticket</h2>
      <p class="nota" style="margin:0 0 4px">Nos produtos que você mais vende, clientes costumam levar também:</p>
      ${sugs.map((o) => `
        <div class="prod"><div class="prod-nome"><span>Vendeu <b>${esc(o.produto)}</b>? Ofereça <b class="azul">${esc(o.sugestao)}</b>${o.preco ? ` <span class="nota">· ${brl(o.preco, 2)}</span>` : ""}</span>
          <span class="nota">${o.minha_conversao != null
            ? `A equipe agrega em ${pct(o.conversao_equipe)} das vendas; você em ${pct(o.minha_conversao)}`
            : `${pct(o.conversao_equipe)} dos clientes que levam ${esc(o.produto)} levam também`}${o.origem === "cadastro" ? " · sugestão do sistema" : ""}</span></div></div>`).join("")}
    </section>` : "";
  const par = d?.parados || [];
  const parados = par.length ? `
    <section class="cartao lista-prod parados">
      <h2>Ajude a girar · parados há +90 dias</h2>
      <p class="nota" style="margin:0 0 4px">Produtos sem nenhuma venda na rede há mais de 90 dias, escolhidos pelo que você costuma vender. A lista muda todo dia.</p>
      ${par.map((p) => `<div class="prod"><div class="prod-nome">${esc(p.nome)}<span class="nota">${esc(p.motivo || "")}${p.estoque != null ? ` · ${num(p.estoque, 0)} em estoque` : ""}</span></div>${p.preco ? `<strong>${brl(p.preco, 2)}</strong>` : ""}</div>`).join("")}
    </section>` : "";
  return moldura("vender", "Vender", "O que oferecer hoje", `
    ${meu}
    ${vendaJunto}
    ${parados}
    ${campanha}
    ${vencendo}
    ${simples(`Em promoção hoje <span class="rotulo">(${(lj.promocoes || []).length})</span>`, lj.promocoes, (p) => (p.termino ? `até ${dataCurta(p.termino)}` : ""))}
    ${simples("Leve junto · mais vendidos com as promoções", lj.arrasto, (p) => `${p.vendas} vendas`)}
    ${simples("Alta margem, pouca venda · indique", lj.oportunidades)}
    ${saz.map((s) => simples(`Mais vendidos em ${MESES_ABREV[s.mes - 1]}/${s.ano}${s.chave === "proximo_mes" ? " · prepare-se" : ""}`, s.itens)).join("")}`);
}

// ---------------------------------------------------------------------------
// Tela: Equipe (diretoria/gerência)
// ---------------------------------------------------------------------------
function telaEquipe() {
  const eq = estado.equipe.filter((m) => m.dados && !m.dados.sem_meta);
  if (!eq.length) return moldura("equipe", "Equipe", "", `<section class="cartao"><p style="margin:0;font-weight:600">Ainda não há vendedores com meta e vendas neste mês.</p></section>`);
  const tot = eq.reduce((a, m) => ({ fat: a.fat + m.dados.faturamento, meta: a.meta + m.dados.meta }), { fat: 0, meta: 0 });
  const proj = eq.reduce((a, m) => a + (m.dados.projecao || 0), 0);
  const bateu70 = eq.filter((m) => m.dados.premiacao?.condicoes?.faixa_70).length;
  const liberadas = eq.filter((m) => m.dados.premiacao?.liberada);
  const totPremio = liberadas.reduce((a, m) => a + (m.dados.premiacao.valor_hoje || 0), 0);
  const porPopular = POP.carregado && POP.ordemEquipe === "popular";
  const ordem = [...eq].sort((a, b) => (porPopular ? popQtdMembro(b.codigo) - popQtdMembro(a.codigo) || popVencMembro(b.codigo) - popVencMembro(a.codigo) : 0) || (b.dados.pct_meta || 0) - (a.dados.pct_meta || 0));
  const linha = (m) => {
    const d = m.dados, p = d.premiacao || {};
    const cor = d.pct_meta >= 1 ? "var(--verde)" : d.pct_meta > 0.7 ? "var(--azul)" : "var(--ouro)";
    const motivo = !p.condicoes?.faixa_70 ? "abaixo de 70%" : !p.condicoes?.lucratividade ? "lucratividade" : !p.condicoes?.identificacao ? "identificação" : "";
    return `
      <a class="cartao membro" href="#/v/${m.codigo}/mes">
        <div class="linha" style="gap:12px">
          ${avatar(m, true)}
          <div style="flex:1;min-width:0">
            <div class="linha-base"><strong class="nome-membro">${esc(m.nome)}</strong><span class="valor-p" style="color:${cor}">${pct(d.pct_meta)}</span></div>
            <span class="nota" style="font-size:13px">${brl(d.faturamento)} de ${brl(d.meta)} · ritmo ${pct(d.pct_projecao)}</span>
          </div>
        </div>
        <div class="barra fina"><div class="barra-cheia" style="width:${Math.min((d.pct_meta || 0) / 1.1, 1) * 100}%;background:${cor}"></div></div>
        <div class="linha" style="font-size:13px;font-weight:600;color:var(--cinza)">
          <span>Lucrat. ${num(d.indicadores?.lucratividade)}% · Hoje ${brl(d.hoje?.faturamento)}</span>
          <span>${p.liberada ? `<span class="verde">Prêmio ${brl(p.valor_hoje)}</span>` : `Bloqueado${motivo ? `: ${motivo}` : ""}`}</span>
        </div>
        ${POP.carregado ? `<div>${popChipMembro(m.codigo)}</div>` : ""}
      </a>`;
  };
  return moldura("equipe", "Equipe", `Olá, ${esc(String(estado.perfil?.nome || "").split(" ")[0])}`, `
    <section class="cartao">
      <div class="linha-base"><span class="rotulo">Vendido pela equipe</span><span class="rotulo">Meta ${brl(tot.meta)}</span></div>
      <div style="display:flex;align-items:baseline;gap:8px"><span class="valor-g">${brl(tot.fat)}</span><span class="valor-p azul" style="font-size:16px">${pct(tot.meta ? tot.fat / tot.meta : 0)}</span></div>
      <div class="barra"><div class="barra-cheia" style="width:${Math.min(tot.meta ? tot.fat / tot.meta / 1.1 : 0, 1) * 100}%"></div><div class="barra-marca" style="left:calc(${100 / 1.1}% - 1px)"></div></div>
      <span class="nota" style="font-size:13px">Projeção do mês: ${brl(proj)} (${pct(tot.meta ? proj / tot.meta : 0)} da meta)</span>
    </section>
    <div class="grade-2">
      <section class="cartao"><span class="rotulo">Passaram de 70%</span><span class="valor-m">${bateu70} de ${eq.length}</span></section>
      <section class="cartao"><span class="rotulo">Prêmios liberados</span><span class="valor-m verde">${liberadas.length}</span><span class="nota">${brl(totPremio)} hoje</span></section>
    </div>
    <h2 style="margin:4px 0 0;font-size:15px;font-weight:700">Vendedores · toque para ver o detalhe</h2>
    ${POP.carregado ? `<div class="pop-chips" role="group" aria-label="Ordenar"><span class="rotulo">Ordenar:</span>
      <button type="button" data-pop-ordem="meta" aria-pressed="${!porPopular}">Meta</button>
      <button type="button" data-pop-ordem="popular" aria-pressed="${porPopular}">Pendências Popular</button></div>` : ""}
    ${ordem.map(linha).join("")}`);
}

// ---------------------------------------------------------------------------
// Tela: Gestão (diretoria/gerência) — vendas por loja, estoque e alertas
// ---------------------------------------------------------------------------
// variação com seta: "+5%" verde, "−3%" em destaque de atenção
const variacao = (v, rot = "") => (v == null ? `<span class="nota">${rot ? rot + " " : ""}–</span>`
  : `<span class="${v >= 0 ? "sobe" : "cai"}">${v >= 0 ? "▲" : "▼"} ${pct(Math.abs(v), Math.abs(v) < 0.1 ? 1 : 0)}${rot ? ` <small>${rot}</small>` : ""}</span>`);
const pontos = (v) => (v == null ? "" : `<span class="${v >= 0 ? "sobe" : "cai"}">${v >= 0 ? "▲" : "▼"} ${num(Math.abs(v))} p.p.</span>`);
const qtd = (v) => num(v, Number.isInteger(v) ? 0 : 1);

function cartaoVendaLoja(v, m, destaque) {
  const meta = v.pct_meta;
  const cor = meta == null ? "var(--azul)" : (v.pct_projecao_meta ?? meta) >= 1 ? "var(--verde)" : (v.pct_projecao_meta ?? meta) >= 0.9 ? "var(--azul)" : "var(--ouro)";
  return `
    <section class="cartao loja${destaque ? " destaque" : ""}">
      <div class="linha-base"><h2 style="margin:0">${esc(v.loja)}</h2>${meta != null ? `<span class="valor-p" style="color:${cor}">${pct(meta)}</span>` : ""}</div>
      <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="${destaque ? "valor-g" : "valor-m"}">${brl(v.vendido_mes)}</span>${v.meta_loja ? `<span class="nota">de ${brl(v.meta_loja)}</span>` : ""}</div>
      ${v.meta_loja ? `<div class="barra fina"><div class="barra-cheia" style="width:${Math.min(meta || 0, 1) * 100}%;background:${cor}"></div><div class="barra-marca" style="left:calc(${Math.min((v.meta_ate_hoje || 0) / v.meta_loja, 1) * 100}% - 1px)" title="onde deveria estar hoje"></div></div>` : ""}
      <div class="comparar">
        <div><span class="rotulo">vs mês passado</span>${variacao(v.variacao_vs_mes_anterior)}</div>
        <div><span class="rotulo">vs ano passado</span>${variacao(v.variacao_vs_ano_passado)}</div>
        ${estado.anterior ? `<div><span class="rotulo">Resultado</span><strong>${pct(v.pct_meta)}</strong></div>`
          : `<div><span class="rotulo">Projeção</span><strong>${v.pct_projecao_meta != null ? pct(v.pct_projecao_meta) : brl(v.projecao_mes)}</strong></div>`}
      </div>
      <div class="linha nota-linha">
        <span>Ticket ${brl(v.ticket_medio, 2)} · ${num(v.atendimentos_por_dia, 0)} atend./dia</span>
        ${m ? `<span>Lucrat. ${num(m.lucratividade)}% ${pontos(m.variacao_lucratividade_pontos)}</span>` : ""}
      </div>
      ${destaque && !estado.anterior ? `<span class="nota">Hoje: ${brl(v.vendido_hoje)} em ${v.atendimentos_hoje} atendimentos</span>` : ""}
    </section>`;
}

// ---------------------------------------------------------------------------
// Calendário de faturamento diário (Gestão › Vendas): total faturado em cada dia, de uma filial ou de todas
// ---------------------------------------------------------------------------
if (typeof document !== "undefined" && !document.getElementById("css-calendario")) {
  const st = document.createElement("style");
  st.id = "css-calendario";
  st.textContent = `
    .cal-topo { display:flex; align-items:center; justify-content:space-between; gap:8px; }
    .cal-topo h2 { margin:0; text-transform:capitalize; }
    .cal-nav { border:1px solid var(--borda); background:var(--branco); color:var(--azul); border-radius:9999px; width:36px; height:36px; font-size:18px; font-weight:800; cursor:pointer; }
    .cal-nav:disabled { opacity:.35; cursor:default; }
    .cal-lojas { display:flex; gap:6px; flex-wrap:wrap; }
    .cal-chip { border:1px solid var(--borda); background:var(--branco); color:inherit; border-radius:9999px; padding:6px 12px; font:inherit; font-size:13px; font-weight:600; cursor:pointer; }
    .cal-chip[aria-pressed="true"] { background:var(--azul); border-color:var(--azul); color:var(--branco); }
    .cal-grade { display:grid; grid-template-columns:repeat(7, minmax(0,1fr)); gap:4px; }
    .cal-sem { text-align:center; font-size:11px; font-weight:700; opacity:.6; padding:2px 0; }
    .cal-dia { min-height:52px; border-radius:8px; border:1px solid transparent; padding:3px 2px; display:flex; flex-direction:column; align-items:center; justify-content:space-between; font:inherit; color:inherit; background:transparent; }
    .cal-dia small { font-size:10px; opacity:.7; line-height:1; align-self:flex-start; padding-left:3px; }
    .cal-dia b { font-size:11px; line-height:1.1; text-align:center; word-break:keep-all; }
    .cal-dia.vazio { visibility:hidden; }
    .cal-dia.sem { opacity:.4; }
    .cal-dia.tem { cursor:pointer; border-color:var(--borda); }
    .cal-dia.hoje { box-shadow:inset 0 0 0 2px var(--azul); }
    .cal-dia.sel { box-shadow:inset 0 0 0 2px var(--ouro); }
    .cal-det { border-top:1px solid var(--borda); padding-top:8px; display:flex; flex-direction:column; gap:4px; }
  `;
  document.head.appendChild(st);
}

const MESES_CAL = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const brlCurto = (v) => {
  const a = Math.abs(v);
  if (a >= 100000) return `${v < 0 ? "-" : ""}${Math.round(a / 1000)} mil`;
  if (a >= 1000) return `${v < 0 ? "-" : ""}${(a / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  return String(Math.round(v));
};

function gestaoCalendario(g) {
  const cal = g.vendas?.calendario;
  const chaves = cal ? Object.keys(cal.meses || {}).sort() : [];
  if (!chaves.length) return "";
  if (!chaves.includes(estado.calMes)) { estado.calMes = chaves[chaves.length - 1]; estado.calDia = null; }
  if (estado.calLoja && !(cal.lojas || []).includes(estado.calLoja)) estado.calLoja = "";
  const mes = estado.calMes;
  const loja = estado.calLoja || "";
  const dias = cal.meses[mes] || {};
  const [ano, m] = mes.split("-").map(Number);
  const nDias = new Date(ano, m, 0).getDate();
  const inicio = new Date(ano, m - 1, 1).getDay();            // 0 = domingo
  const t = new Date();
  const hojeIso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  const iso = (d) => `${mes}-${String(d).padStart(2, "0")}`;
  const tem = (i) => !!dias[i] && (!loja || loja in (dias[i].l || {}));
  const val = (i) => (!dias[i] ? 0 : loja ? dias[i].l?.[loja] || 0 : dias[i].t);
  const lista = Array.from({ length: nDias }, (_, k) => iso(k + 1)).filter(tem);
  const total = lista.reduce((s, i) => s + val(i), 0);
  const max = Math.max(1, ...lista.map(val));
  const melhor = lista.length ? lista.reduce((a, b) => (val(b) > val(a) ? b : a)) : null;
  const i0 = chaves.indexOf(mes);
  let celulas = "";
  for (let k = 0; k < inicio; k++) celulas += `<div class="cal-dia vazio"></div>`;
  for (let d = 1; d <= nDias; d++) {
    const i = iso(d);
    const cls = `cal-dia${i === hojeIso ? " hoje" : ""}${i === estado.calDia ? " sel" : ""}`;
    if (tem(i)) {
      const calor = Math.round(8 + Math.max(0, val(i) / max) * 40);
      celulas += `<button type="button" class="${cls} tem" data-cal-dia="${i}" style="background:color-mix(in srgb, var(--azul) ${calor}%, var(--branco))" aria-label="${d} de ${MESES_CAL[m - 1]}: ${brl(val(i))}"><small>${d}</small><b>${brlCurto(val(i))}</b></button>`;
    } else {
      celulas += `<div class="${cls}${i < hojeIso ? " sem" : ""}"><small>${d}</small>${i < hojeIso ? "<b>–</b>" : ""}</div>`;
    }
  }
  const sel = estado.calDia && estado.calDia.startsWith(mes) && tem(estado.calDia) ? estado.calDia : null;
  let detalhe = "";
  if (sel) {
    const dd = dias[sel];
    const quando = new Date(`${sel}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
    const porLoja = Object.entries(dd.l || {}).sort((a, b) => b[1] - a[1]);
    detalhe = `<div class="cal-det">
      <div class="linha-base"><strong style="text-transform:capitalize">${esc(quando)}</strong><strong>${brl(val(sel), 2)}</strong></div>
      ${loja ? `<span class="nota">${esc(loja)} · ${pct(dd.t ? val(sel) / dd.t : null, 1)} da rede no dia (${brl(dd.t)})</span>`
        : `<span class="nota">${num(dd.n, 0)} atendimentos${dd.n ? ` · ticket ${brl(dd.t / dd.n, 2)}` : ""}</span>
           ${porLoja.map(([n, v]) => `<div class="prod"><div class="prod-nome">${esc(n)}</div><strong>${brl(v, 2)}</strong></div>`).join("")}`}
    </div>`;
  }
  return `
    <section class="cartao" style="gap:10px">
      <div class="cal-topo">
        <button type="button" class="cal-nav" data-cal-mes="${chaves[i0 - 1] || ""}" ${i0 <= 0 ? "disabled" : ""} aria-label="Mês anterior">‹</button>
        <h2>Faturamento por dia · ${MESES_CAL[m - 1]} ${ano}</h2>
        <button type="button" class="cal-nav" data-cal-mes="${chaves[i0 + 1] || ""}" ${i0 >= chaves.length - 1 ? "disabled" : ""} aria-label="Próximo mês">›</button>
      </div>
      <div class="cal-lojas" role="group" aria-label="Filial">
        <button type="button" class="cal-chip" data-cal-loja="" aria-pressed="${!loja}">Todas</button>
        ${(cal.lojas || []).map((n) => `<button type="button" class="cal-chip" data-cal-loja="${esc(n)}" aria-pressed="${loja === n}">${esc(n)}</button>`).join("")}
      </div>
      <div class="cal-grade">
        ${["D", "S", "T", "Q", "Q", "S", "S"].map((x) => `<div class="cal-sem">${x}</div>`).join("")}
        ${celulas}
      </div>
      <span class="nota" style="font-size:13px">${loja ? esc(loja) : "Todas as lojas"}: <b>${brl(total)}</b> em ${lista.length} dia(s)${lista.length ? ` · média ${brl(total / lista.length)}/dia · melhor dia ${dataCurta(melhor)} (${brl(val(melhor))})` : ""}. Toque em um dia para ver o detalhe.</span>
      ${detalhe}
    </section>`;
}

function gestaoVendas(g) {
  const v = g.vendas;
  if (!v) return `<section class="cartao"><p style="margin:0;font-weight:600">As vendas por loja aparecem depois da próxima sincronização.</p></section>`;
  const mg = Object.fromEntries([g.margem?.total, ...(g.margem?.lojas || [])].filter(Boolean).map((x) => [x.loja, x]));
  const eq = estado.equipe.filter((m) => m.dados?.campanhas);
  const camp = eq.length ? Object.entries(eq[0].dados.campanhas).map(([chave, c]) => {
    const bateram = eq.filter((m) => m.dados.campanhas[chave]?.ok);
    return `<div class="prod"><div class="prod-nome">${esc(c.nome)}<span class="nota">meta ${c.meta.toLocaleString("pt-BR")} · ${bateram.length ? esc(bateram.map((m) => m.nome).join(", ")) : "ninguém ainda"}</span></div><span class="selo${bateram.length ? " verde" : ""}">${bateram.length}/${eq.length}</span></div>`;
  }).join("") : "";
  const dias = v.dias;
  const fp = g.formas_pagamento?.mes || [];
  const cl = g.clientes;
  const sup = (g.premio_supervisor || []);
  const ind = estado.equipe.filter((m) => m.dados?.campanha_indicacao?.unidades).sort((a, b) => b.dados.campanha_indicacao.unidades - a.dados.campanha_indicacao.unidades);
  const DIAS_ROT = { segunda: "Seg", "terça": "Ter", quarta: "Qua", quinta: "Qui", sexta: "Sex", "sábado": "Sáb", domingo: "Dom" };
  const medias = dias?.media_por_dia_da_semana_8_semanas || {};
  const maxMedia = Math.max(1, ...Object.values(medias));
  return `
    ${cartaoVendaLoja(v.total, mg["Total da rede"], true)}
    <p class="nota" style="margin:-4px 4px 0">${esc(v.regra_meta || "")}.${estado.anterior ? "" : " A marca na barra é onde a loja deveria estar hoje."}</p>
    ${gestaoCalendario(g)}
    ${v.lojas.map((l) => cartaoVendaLoja(l, mg[l.loja])).join("")}
    ${dias && Object.keys(medias).length ? `
    <section class="cartao" style="gap:8px">
      <h2>Venda média por dia da semana <span class="rotulo">(8 semanas)</span></h2>
      <div class="semana">${Object.entries(medias).map(([dia, val]) => `<div class="${dia === dias.melhor_dia_da_semana ? "melhor" : dia === dias.pior_dia_da_semana ? "pior" : ""}"><span style="height:${Math.max(6, (val / maxMedia) * 64)}px"></span><small>${DIAS_ROT[dia] || dia}</small></div>`).join("")}</div>
      <span class="nota" style="font-size:13px">Melhor: <b>${esc(dias.melhor_dia_da_semana || "–")}</b> · mais fraco: <b>${esc(dias.pior_dia_da_semana || "–")}</b> · ritmo dos últimos 30 dias ${brl(dias.ritmo_diario_30d)}/dia${dias.melhor_dia ? ` · melhor dia do mês ${dataCurta(dias.melhor_dia.data)} (${brl(dias.melhor_dia.valor)})` : ""}</span>
    </section>` : ""}
    ${fp.length ? `
    <section class="cartao lista-prod">
      <h2>Formas de pagamento no mês</h2>
      ${fp.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.forma)}<div class="barra fina" style="margin-top:4px;width:100%;min-width:150px"><div class="barra-cheia" style="width:${(x.participacao || 0) * 100}%"></div></div></div><span style="text-align:right"><strong>${pct(x.participacao)}</strong><br><span class="nota">${brl(x.valor)}</span></span></div>`).join("")}
    </section>` : ""}
    ${cl ? `
    <div class="grade-2">
      <section class="cartao"><span class="rotulo">Clientes identificados no mês</span><span class="valor-m">${num(cl.mes.clientes, 0)}</span></section>
      <section class="cartao"><span class="rotulo">Voltaram a comprar</span><span class="valor-m">${pct(cl.mes.taxa_recompra)}</span><span class="nota">90 dias: ${pct(cl.ultimos_90_dias.taxa_recompra)}</span></section>
    </div>` : ""}
    ${ind.length ? `
    <section class="cartao lista-prod">
      <h2>Campanha Indicação · unidades no período</h2>
      ${periodoCampanha(false)}
      ${ind.map((m) => { const c = m.dados.campanha_indicacao; return `<div class="prod"><div class="prod-nome">${esc(m.nome)}<span class="nota">${brl(c.valor)} vendidos${c.ganho_estimado != null ? ` · ganha ${brl(c.ganho_estimado, 2)}` : ""}</span></div><strong>${num(c.unidades, 0)} un.</strong></div>`; }).join("")}
    </section>` : ""}
    ${camp ? `<section class="cartao lista-prod"><h2>Campanhas · quem já bateu</h2>${camp}</section>` : ""}
    ${blocoSugestaoGestao(g.sugestao_venda)}
    ${sup.length ? `
    <section class="cartao lista-prod">
      <h2>Premiação de supervisor <span class="rotulo">(0,5% do lucro se bater a meta)</span></h2>
      ${sup.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.loja)}<span class="nota">${x.bateu_meta ? "meta batida" : `se bater a meta: ~${brl(x.premio_se_bater)}`}</span></div><strong class="${x.bateu_meta ? "verde" : ""}">${brl(x.premio_estimado)}</strong></div>`).join("")}
    </section>` : ""}`;
}

function blocoSugestaoGestao(sv) {
  if (!sv) return "";
  const lin = (p, dir) => `<div class="prod"><div class="prod-nome">${esc(p.produto.nome)} → <b>${esc(p.sugestao.nome)}</b><span class="nota">${dir}</span></div><strong>${pct(p.conversao, 1)}</strong></div>`;
  const vend = (sv.vendedores || []);
  return `
    <section class="cartao lista-prod">
      <h2>Sugestão de venda <span class="rotulo">(${sv.pares_cadastrados} pares no Automatiza)</span></h2>
      ${sv.produtos_parados_90d ? `<p class="nota" style="margin:0 0 4px">Cada vendedor recebe por dia 5 produtos parados (sem venda há +90 dias) parecidos com o que ele vende · <b>${num(sv.produtos_parados_90d, 0)}</b> produtos parados no total.</p>` : ""}
      <p class="nota" style="margin:0 0 4px">Conversão geral: <b>${pct(sv.conversao_geral, 1)}</b> — das vendas com o produto, em quantas o cliente levou a sugestão (90 dias, sem canceladas).</p>
      ${(sv.pares || []).slice(0, estado.verTodosSug ? 60 : 6).map((p) => lin(p, `${num(p.vendas_produto, 0)} vendas · ${num(p.levaram_sugestao, 0)} levaram${p.sem_estoque ? " · <b class='cai'>sugestão sem estoque</b>" : ""}${p.sem_preco ? " · <b class='cai'>sem preço</b>" : ""}${p.melhores?.length ? ` · melhor: ${esc(p.melhores[0].nome)} (${pct(p.melhores[0].conversao)})` : ""}`)).join("")}
      ${(sv.pares || []).length > 6 ? `<button class="link" type="button" data-acao="todos-sug">${estado.verTodosSug ? "Mostrar menos" : `Ver os ${sv.pares.length} pares`}</button>` : ""}
    </section>
    ${vend.length ? `
    <section class="cartao lista-prod">
      <h2>Quem aproveita a sugestão</h2>
      ${vend.map((v) => `<div class="prod"><div class="prod-nome">${esc(v.nome)}<span class="nota">${num(v.levaram_sugestao, 0)} de ${num(v.vendas_produto, 0)} vendas</span></div><strong>${pct(v.conversao, 1)}</strong></div>`).join("")}
    </section>` : ""}
    ${(sv.sem_estoque_ou_preco || []).length ? `
    <section class="cartao lista-prod">
      <h2>Corrigir no cadastro <span class="rotulo">(sugestão aparece no caixa sem estoque ou sem preço)</span></h2>
      ${sv.sem_estoque_ou_preco.map((p) => `<div class="prod"><div class="prod-nome">${esc(p.sugestao.nome)}<span class="nota">sugerido para ${esc(p.produto.nome)}</span></div><span class="vence urgente">${p.sem_estoque && p.sem_preco ? "sem estoque e preço" : p.sem_estoque ? "sem estoque" : "sem preço"}</span></div>`).join("")}
    </section>` : ""}
    ${(sv.novos_pares || []).length ? `
    <section class="cartao lista-prod">
      <h2>Novas sugestões para cadastrar</h2>
      <p class="nota" style="margin:0 0 4px">Clientes já levam juntos, mas não está cadastrado no Automatiza. Medicamentos de receita/controlados ficam de fora.</p>
      ${sv.novos_pares.slice(0, 12).map((n) => `<div class="prod"><div class="prod-nome">${esc(n.produto.nome)} → <b>${esc(n.sugestao.nome)}</b><span class="nota">juntos em ${num(n.vendas_juntos, 0)} vendas${n.lucro_unitario ? ` · lucro ${brl(n.lucro_unitario, 2)}/un.` : ""}</span></div><strong>${pct(n.conversao)}</strong></div>`).join("")}
    </section>` : ""}`;
}

function gestaoEstoque(g) {
  const e = g.estoque;
  if (!e) return `<section class="cartao"><p style="margin:0;font-weight:600">O estoque aparece depois que o sincronizador tiver acesso às tabelas de estoque.</p></section>`;
  const comprar = estado.verTodosComprar ? e.comprar : (e.comprar || []).slice(0, 8);
  const ei = g.estoque_indicadores;
  return `
    <div class="grade-2">
      <section class="cartao"><span class="rotulo">Estoque a custo</span><span class="valor-m">${brl(e.valor_custo_total)}</span>${ei?.giro_estoque_mes != null ? `<span class="nota">giro no mês ${num(ei.giro_estoque_mes, 2)}×</span>` : ""}</section>
      <section class="cartao"><span class="rotulo">Parado +90 dias</span><span class="valor-m">${brl(e.parados_valor_total)}</span><span class="nota">${pct(e.valor_custo_total ? e.parados_valor_total / e.valor_custo_total : null, 1)} do estoque</span></section>
    </div>
    ${ei ? `<section class="cartao" style="flex-direction:row;justify-content:space-between;gap:8px">
      <div style="display:flex;flex-direction:column"><span class="rotulo">Ruptura</span><span class="valor-p">${pct(ei.pct_ruptura_sobre_skus_ativos, 1)}</span><span class="nota">${num(ei.produtos_em_ruptura_ativa, 0)} produtos ativos em falta</span></div>
      <div style="display:flex;flex-direction:column;align-items:flex-end"><span class="rotulo">Perdido em faltas já resolvidas</span><span class="valor-p">${brl(ei.venda_perdida_rupturas_finalizadas_mes)}</span><span class="nota">neste mês (estimado)</span></div>
    </section>` : ""}
    <section class="cartao lista-prod">
      <h2>Por loja</h2>
      ${(e.lojas || []).map((l) => `<div class="prod"><div class="prod-nome">${esc(l.loja)}<span class="nota">${qtd(l.produtos_com_saldo)} produtos · cobertura ${l.cobertura_dias ?? "–"} dias${l.zerados_que_venderam_30d ? ` · ${l.zerados_que_venderam_30d} zerados que vendem` : ""}</span></div><strong>${brl(l.valor_custo)}</strong></div>`).join("")}
    </section>
    ${e.comprar?.length ? `
    <section class="cartao lista-prod">
      <h2>Comprar · abaixo do ponto de pedido <span class="rotulo">(${e.comprar_total_itens} itens · ~${brl(e.comprar_custo_estimado)})</span></h2>
      ${comprar.map((c) => `<div class="prod"><div class="prod-nome">${esc(c.nome)}<span class="nota">${esc(c.loja)} · tem ${qtd(c.saldo)}, ponto ${qtd(c.ponto_pedido)}${c.curva ? ` · curva ${esc(c.curva)}` : ""}${c.transferir_de ? `<br><b class="azul">Transferir de ${esc(c.transferir_de.map((t) => `${t.loja} (sobra ${qtd(t.sobra)})`).join(", "))}</b>` : ""}</span></div><span class="selo">+${qtd(c.sugerido)}</span></div>`).join("")}
      ${(e.comprar || []).length > 8 ? `<button class="link" type="button" data-acao="todos-comprar">${estado.verTodosComprar ? "Mostrar menos" : `Ver os ${e.comprar.length} mais importantes`}</button>` : ""}
    </section>` : ""}
    ${g.acabando?.length ? `
    <section class="cartao lista-prod">
      <h2>Acabando · vendem bem e têm menos de 3 dias</h2>
      ${g.acabando.slice(0, 10).map((a) => `<div class="prod"><div class="prod-nome">${esc(a.nome)}<span class="nota">${esc(a.loja)} · vendeu ${qtd(a.venda_30d)} em 30 dias</span></div><span class="vence ${a.qtd <= 0 ? "urgente" : "atencao"}">${a.qtd <= 0 ? "zerado" : `${num(a.dias_de_estoque)} d`}</span></div>`).join("")}
    </section>` : ""}
    ${e.parados?.length ? `
    <section class="cartao lista-prod">
      <h2>Parados · sem venda há mais de 90 dias</h2>
      ${e.parados.slice(0, 10).map((p) => `<div class="prod"><div class="prod-nome">${esc(p.nome)}<span class="nota">${esc(p.loja)} · ${qtd(p.saldo)} un. · ${p.dias_sem_venda != null ? `${p.dias_sem_venda} dias sem venda` : "sem venda registrada"}</span></div><strong>${brl(p.valor_custo)}</strong></div>`).join("")}
    </section>` : ""}`;
}

// Gráfico de contas a pagar: hoje + próximos 7 dias (todas as contas ativas; azul = fornecedores, dourado = demais)
if (typeof document !== "undefined" && !document.getElementById("css-contas-pagar")) {
  const st = document.createElement("style");
  st.id = "css-contas-pagar";
  st.textContent = `
    .cp-grafico { display:grid; grid-template-columns:repeat(8, minmax(0,1fr)); gap:4px; align-items:end; }
    .cp-col { display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:3px; min-width:0; }
    .cp-val { font-size:10px; font-weight:700; line-height:1; white-space:nowrap; }
    .cp-pilha { width:100%; max-width:34px; display:flex; flex-direction:column; justify-content:flex-end; border-radius:6px 6px 2px 2px; overflow:hidden; background:var(--gelo); }
    .cp-forn { background:var(--azul); }
    .cp-outras { background:var(--ouro); }
    .cp-dia { font-size:10px; line-height:1.15; text-align:center; opacity:.75; }
    .cp-col.hoje .cp-dia { opacity:1; font-weight:800; color:var(--azul); }
    .cp-legenda { display:flex; gap:12px; flex-wrap:wrap; font-size:12px; }
    .cp-legenda i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:4px; vertical-align:-1px; }
  `;
  document.head.appendChild(st);
}

function gestaoContasPagarDias(f) {
  const dias = f.contas_pagar_dias;
  if (!dias?.length) return "";
  const ALTURA = 110;
  const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const max = Math.max(1, ...dias.map((d) => d.total || 0));
  const total = dias.reduce((s, d) => s + (d.total || 0), 0);
  const forn = dias.reduce((s, d) => s + (d.fornecedores || 0), 0);
  const titulos = dias.reduce((s, d) => s + (d.titulos || 0), 0);
  const maior = dias.reduce((a, b) => ((b.total || 0) > (a.total || 0) ? b : a));
  const colunas = dias.map((d, i) => {
    const h = d.total > 0 ? Math.max(4, Math.round((d.total / max) * ALTURA)) : 0;
    const dt = new Date(`${d.data}T12:00:00`);
    return `<div class="cp-col${i === 0 ? " hoje" : ""}" title="${esc(dataCurta(d.data))}: ${brl(d.total, 2)} em ${d.titulos} título(s)">
      <span class="cp-val">${d.total > 0 ? brlCurto(d.total) : "–"}</span>
      <div class="cp-pilha" style="height:${h}px"><div class="cp-outras" style="flex:${Math.max(d.outras || 0, 0)}"></div><div class="cp-forn" style="flex:${Math.max(d.fornecedores || 0, 0)}"></div></div>
      <span class="cp-dia">${i === 0 ? "Hoje" : SEM[dt.getDay()]}<br>${dataCurta(d.data)}</span>
    </div>`;
  }).join("");
  return `
    <section class="cartao" style="gap:10px">
      <div class="linha-base"><h2 style="margin:0">Contas a pagar · hoje e próximos 7 dias</h2></div>
      <span class="valor-g">${brl(total)}</span>
      <span class="nota" style="font-size:13px">${titulos} título(s) · fornecedores ${brl(forn)} · outras contas ${brl(total - forn)}${maior.total > 0 ? ` · maior dia ${dataCurta(maior.data)} (${brl(maior.total)})` : ""}</span>
      <div class="cp-grafico" role="img" aria-label="Contas a pagar por dia, de hoje até os próximos 7 dias">${colunas}</div>
      <div class="cp-legenda"><span><i style="background:var(--azul)"></i>Fornecedores</span><span><i style="background:var(--ouro)"></i>Outras contas</span></div>
    </section>`;
}

function gestaoFinanceiro(g) {
  const f = g.financeiro;
  if (!f) return `<section class="cartao"><p style="margin:0;font-weight:600">Os números financeiros aparecem quando o sincronizador tiver acesso às contas a pagar e a receber.</p></section>`;
  const ap = f.a_pagar_fornecedores;
  const corEnd = f.endividamento_situacao === "saudável" ? "var(--verde)" : f.endividamento_situacao === "atenção" ? "var(--ouro)" : "#A15C00";
  const fl = f.fluxo_de_caixa_projetado || {};
  return `
    <section class="cartao" style="gap:6px">
      <div class="linha-base"><span class="rotulo">A pagar a fornecedores · próximos 30 dias</span>${f.endividamento_situacao ? `<span class="selo" style="background:${corEnd};color:#fff">${esc(f.endividamento_situacao)}</span>` : ""}</div>
      <span class="valor-g">${brl(ap["30_dias"])}</span>
      <div class="comparar">
        <div><span class="rotulo">7 dias</span>${brl(ap["7_dias"])}</div>
        <div><span class="rotulo">60 dias</span>${brl(ap["60_dias"])}</div>
        <div><span class="rotulo">90 dias</span>${brl(ap["90_dias"])}</div>
      </div>
      <span class="nota" style="font-size:13px">Endividamento 45 dias: <b>${pct(f.indice_endividamento_45d)}</b> do faturamento (${brl(ap["45_dias"])} a pagar ÷ ${brl(f.faturamento_45d)} vendidos). Até 30% é saudável; acima de 50% é alto.</span>
    </section>
    ${gestaoContasPagarDias(f)}
    <section class="cartao lista-prod">
      <h2>Fluxo de caixa projetado</h2>
      ${["30", "60", "90"].map((n) => { const x = fl[`${n}_dias`] || {}; return `<div class="prod"><div class="prod-nome">Próximos ${n} dias<span class="nota">entra ~${brl(x.entrada_projetada)} · sai ${brl(x.a_pagar_fornecedores)} (fornecedores)</span></div><strong class="${(x.saldo_projetado || 0) >= 0 ? "sobe" : "cai"}">${brl(x.saldo_projetado)}</strong></div>`; }).join("")}
      <p class="nota" style="margin:6px 0 0">Entrada = ritmo de venda dos últimos 30 dias. Não inclui despesas fixas nem impostos.</p>
    </section>
    <div class="grade-2">
      <section class="cartao"><span class="rotulo">Prazo médio pagar</span><span class="valor-m">${f.prazo_medio_pagamento_dias ?? "–"} d</span><span class="nota">receber: ${f.a_receber?.prazo_medio_recebimento_dias ?? "–"} d</span></section>
      <section class="cartao"><span class="rotulo">Ciclo de caixa</span><span class="valor-m">${f.ciclo_de_caixa_dias ?? "–"} d</span><span class="nota">estoque + receber − pagar</span></section>
    </div>
    ${f.vencer_7_dias?.length ? `
    <section class="cartao lista-prod">
      <h2>Vencem nos próximos 7 dias</h2>
      ${f.vencer_7_dias.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.credor)}<span class="nota">vence ${dataCurta(x.vencimento)}</span></div><strong>${brl(x.valor)}</strong></div>`).join("")}
    </section>` : ""}
    ${f.top5_fornecedores?.length ? `
    <section class="cartao lista-prod">
      <h2>Maiores saldos com fornecedores <span class="rotulo">(top 5 = ${pct(f.concentracao_top5)} do total)</span></h2>
      ${f.top5_fornecedores.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.credor)}</div><strong>${brl(x.em_aberto)}</strong></div>`).join("")}
    </section>` : ""}
    <section class="cartao lista-prod">
      <h2>Atenção</h2>
      <div class="prod"><div class="prod-nome">Títulos vencidos em aberto<span class="nota">${f.vencidas.titulos} títulos · confira se não há pagos sem baixa no sistema</span></div><strong>${brl(f.vencidas.valor)}</strong></div>
      ${f.juros_multa_pagos ? `<div class="prod"><div class="prod-nome">Juros e multas pagos<span class="nota">últimos 90 dias: ${brl(f.juros_multa_pagos.ultimos_90_dias)}</span></div><strong>${brl(f.juros_multa_pagos.mes)}</strong></div>` : ""}
      ${f.a_receber ? `<div class="prod"><div class="prod-nome">A receber de clientes<span class="nota">vencido: ${brl(f.a_receber.vencido)}</span></div><strong>${brl(f.a_receber.total)}</strong></div>` : ""}
    </section>`;
}

function gestaoAlertas(g) {
  const n = g.notas_pendentes, r = g.rupturas, p = g.perdas_devolucoes, b = g.balanco, vp = g.vencendo_sem_preco;
  const blocos = [];
  if (vp?.total) {
    const mostrar = estado.verTodosVencPreco ? vp.itens : vp.itens.slice(0, 10);
    const cor = (d) => (d != null && d <= 30 ? "dias-vermelho" : d != null && d <= 60 ? "dias-amarelo" : "dias-cinza");
    blocos.push(`
    <section class="cartao lista-prod venc-preco">
      <h2>Vencendo sem preço alterado <span class="rotulo">(${vp.total} produto${vp.total > 1 ? "s" : ""}${vp.ate_30_dias ? ` · ${vp.ate_30_dias} vencem em até 30 dias` : ""})</span></h2>
      <p class="nota" style="margin:0 0 4px">No Automatiza (Controle de produtos com vencimento), o <b>Preço (Vencendo)</b> destes itens está em branco ou igual ao preço normal. Baixe o preço para girar antes de vencer.${Object.keys(vp.por_loja || {}).length > 1 ? ` · ${Object.entries(vp.por_loja).map(([l, q]) => `${esc(l)}: ${q}`).join(" · ")}` : ""}</p>
      ${mostrar.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.nome)}<span class="nota">${x.loja ? esc(x.loja) + " · " : ""}vence ${dataBR(x.vencimento)} · ${num(x.qtd, 0)} un.${x.preco_normal ? ` · preço ${brl(x.preco_normal, 2)}` : ""}${x.preco_vencendo ? ` · vencendo ${brl(x.preco_vencendo, 2)}` : " · sem preço vencendo"}</span></div><span class="pill ${cor(x.dias)}">${x.dias} dia${x.dias === 1 ? "" : "s"}</span></div>`).join("")}
      ${vp.itens.length > 10 ? `<button class="link" type="button" data-acao="todos-venc-preco">${estado.verTodosVencPreco ? "Mostrar menos" : `Ver todos os ${vp.itens.length}`}</button>` : ""}
    </section>`);
  }
  if (n) blocos.push(`
    <section class="cartao lista-prod">
      <h2>Notas pendentes <span class="rotulo">(${n.total} · ${brl(n.valor_total)})</span></h2>
      ${n.total ? n.por_loja_e_tipo.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.tipo)}<span class="nota">${esc(x.loja)} · ${x.quantidade} nota${x.quantidade > 1 ? "s" : ""} · mais antiga há ${x.mais_antiga_dias} dias</span></div><strong>${brl(x.valor)}</strong></div>`).join("")
        : `<p class="nota" style="margin:0">Nenhuma nota pendente.</p>`}
    </section>`);
  if (r) blocos.push(`
    <section class="cartao lista-prod">
      <h2>Rupturas abertas <span class="rotulo">(${r.total_produtos} produtos)</span></h2>
      <p class="nota" style="margin:0 0 6px">Venda perdida estimada: <strong>${brl(r.venda_perdida_estimada)}</strong></p>
      ${(r.maiores || []).slice(0, 8).map((x) => `<div class="prod"><div class="prod-nome">${esc(x.nome)}<span class="nota">${esc(x.loja)} · ${x.dias_em_falta} dias em falta${x.curva ? ` · curva ${esc(x.curva)}` : ""}</span></div><strong>${brl(x.venda_perdida_estimada)}</strong></div>`).join("")}
    </section>`);
  if (p) blocos.push(`
    <section class="cartao lista-prod">
      <h2>Perdas e devoluções</h2>
      <p class="nota" style="margin:0 0 4px">${p.maiores_baixas ? "Perda de mercadoria = só produto para revenda (fora dos grupos 19 e 20). O restante das baixas é consumo/patrimônio e aparece à parte." : "Valor das notas de perda (sem separar consumo e patrimônio)."}</p>
      ${p.por_mes.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.mes)}<span class="nota">dev. cliente ${brl(x.devolucao_cliente || 0)} · dev. fornecedor ${brl(x.devolucao_fornecedor || 0)}${x.uso_consumo ? ` · uso e consumo ${brl(x.uso_consumo)}` : ""}${x.baixa_consumo_patrimonio ? ` · baixa consumo/patrimônio ${brl(x.baixa_consumo_patrimonio)}` : ""}</span></div><span><span class="rotulo">perdas</span> <strong>${brl(x.perdas || 0)}</strong></span></div>`).join("")}
    </section>
    ${(p.maiores_baixas || []).length ? `<section class="cartao lista-prod">
      <h2>Maiores baixas <span class="rotulo">(3 meses)</span></h2>
      ${p.maiores_baixas.slice(0, 8).map((x) => `<div class="prod"><div class="prod-nome">${esc(x.produto || "Item " + x.codigo)}<span class="nota">${esc(x.loja)} · ${esc(x.mes)} · ${num(x.qtde, 0)} un. · ${x.classificacao === "perda_mercadoria" ? "perda de mercadoria" : "consumo/patrimônio, conferir"}</span></div><strong class="${x.classificacao === "perda_mercadoria" ? "cai" : ""}">${brl(x.valor)}</strong></div>`).join("")}
    </section>` : ""}`);
  if (b?.por_loja?.length) blocos.push(`
    <section class="cartao lista-prod">
      <h2>Balanço · últimos ${b.periodo_dias} dias</h2>
      ${b.por_loja.map((x) => `<div class="prod"><div class="prod-nome">${esc(x.loja)}<span class="nota">${x.itens_divergentes} de ${x.itens_contados} itens com diferença · sobras ${brl(x.sobras_valor)}</span></div><span><span class="rotulo">faltas</span> <strong>${brl(x.faltas_valor)}</strong></span></div>`).join("")}
    </section>`);
  return popBlocoGestor() + (blocos.join("") || `<section class="cartao"><p style="margin:0;font-weight:600">Sem alertas por enquanto.</p></section>`);
}

// ---------------------------------------------------------------------------
// Escala 5x2 sugerida (só gestão)
// ---------------------------------------------------------------------------
const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const FUNCAO_CURTA = { farmaceutico: "Farm.", vendedor: "Vend.", caixa: "Caixa" };
const nomeCurto = (n) => String(n || "").trim().split(/\s+/).slice(0, 2).join(" ");
const horasTxt = (h) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

function gestaoEscala(g) {
  const sub = ESC.g.sub === "sugerida" ? "sugerida" : "publicada";
  return `
    <div class="segmentos pequeno" role="group" aria-label="Escala">
      <button type="button" data-escg-sub="publicada" aria-pressed="${sub === "publicada"}">Publicada</button>
      <button type="button" data-escg-sub="sugerida" aria-pressed="${sub === "sugerida"}">Sugerida (simulação)</button>
    </div>
    ${ESC.minha.length ? `<a class="botao-sec esc-link-gestao" href="#/escala">${I.calendario} Minha escala</a>` : ""}
    ${sub === "sugerida" ? gestaoEscalaSugerida(g) : gestaoEscalaPublicada(g)}`;
}

function gestaoEscalaSugerida(g) {
  const e = g.escala;
  if (!e?.semanas?.length) {
    return `<section class="cartao"><p style="margin:0;font-weight:600">A sugestão de escala aparece depois da próxima sincronização (copie o escala.py novo para a pasta do sincronizador).</p></section>`;
  }
  const iS = Math.min(estado.escalaSemana, e.semanas.length - 1);
  const s = e.semanas[iS];
  const lojas = s.lojas.map((l) => l.loja);
  const lojaSel = lojas.includes(estado.escalaLoja) ? estado.escalaLoja : lojas[0];
  const lj = s.lojas.find((l) => l.loja === lojaSel);
  const nomeLoja = (c) => (e.nomes_lojas || {})[String(c)] || `Loja ${c}`;
  const folguistasAqui = (s.folguistas || []).flatMap((f) => f.dias.filter((x) => x.loja === lojaSel).map((x) => ({ ...x, nome: f.nome })));
  const alertas = (s.alertas || []).filter((a) => a.startsWith(`Loja ${lojaSel} `) && !a.includes("equipe insuficiente"));
  const feriados = Object.entries(s.feriados || {});
  const pessoa = (p) => `<span class="pessoa-escala${p.funcao === "farmaceutico" ? " farm" : ""}${p.folguista ? " folg" : ""}">${esc(nomeCurto(p.nome))}${p.funcao === "farmaceutico" ? " <small>farm.</small>" : p.folguista ? " <small>folguista</small>" : p.funcao === "caixa" ? " <small>caixa</small>" : ""}</span>`;
  const dias = lj ? lj.dias.map((d) => `
      <div class="dia-escala${d.feriado ? " feriado" : ""}">
        <div class="dia-escala-topo"><strong>${esc(d.dia)} ${dataCurta(d.data)}</strong>${d.feriado ? ` <span class="selo">${esc(d.feriado)}</span>` : d.tipo === "domingo" ? ' <span class="rotulo">horário de domingo</span>' : ""}</div>
        ${d.turnos.map((t) => `
          <div class="turno-escala">
            <div class="turno-escala-rot"><span>${esc(t.rotulo)}</span><span class="rotulo">${t.pessoas.length} pessoa${t.pessoas.length === 1 ? "" : "s"}</span></div>
            <div class="turno-escala-pessoas">${t.pessoas.length ? t.pessoas.map(pessoa).join("") : '<span class="falta-escala">ninguém escalado</span>'}${t.pessoas.length && t.vendedor_ou_farmaceutico === false ? '<span class="falta-escala">só caixa: falta vendedor</span>' : ""}</div>
          </div>`).join("")}
      </div>`).join("") : "";
  const ordemTurno = { manha: 0, tarde: 1, misto: 2 };
  const pessoas = lj ? [...lj.pessoas].sort((a, b) => (ordemTurno[a.turno] - ordemTurno[b.turno]) || a.nome.localeCompare(b.nome)) : [];
  return `
    <section class="cartao">
      <h2>Escala 5x2 sugerida</h2>
      <p class="nota" style="margin:0">${esc(e.regras?.turnos || "")} · ${esc(e.regras?.horarios || "")}</p>
      <div class="segmentos pequeno" role="group" aria-label="Semana">
        ${e.semanas.map((x, i) => `<button type="button" data-escala-semana="${i}" aria-pressed="${i === iS}">${dataCurta(x.inicio)} a ${dataCurta(x.fim)}</button>`).join("")}
      </div>
      <div class="segmentos pequeno" role="group" aria-label="Loja">
        ${lojas.map((c) => `<button type="button" data-escala-loja="${c}" aria-pressed="${c === lojaSel}">${esc(nomeLoja(c))}</button>`).join("")}
      </div>
      ${feriados.length ? `<p class="nota" style="margin:0">Feriado na semana: ${feriados.map(([d, n]) => `${dataCurta(d)} ${esc(n)}`).join(", ")} — loja abre no horário de domingo.</p>` : ""}
    </section>
    ${alertas.length ? `<section class="alerta" role="status"><div><strong>${alertas.length} ponto${alertas.length > 1 ? "s" : ""} de atenção</strong>
      <ul class="lista-alertas">${alertas.slice(0, 12).map((a) => `<li>${esc(a.replace(/^Loja \d+ · /, ""))}</li>`).join("")}</ul></div></section>` : ""}
    ${(() => {
      const dm = (e.dimensionamento || []).find((x) => x.loja === lojaSel);
      const geral = (e.dimensionamento || []).find((x) => x.loja == null);
      if (!dm) return "";
      return `<section class="cartao${dm.falta_turnos ? " destaque" : ""}">
        <h2>Quadro de pessoal · semana normal</h2>
        <div class="comparar">
          <div><span class="rotulo">Precisa</span>${dm.turnos_necessarios} turnos<span class="rotulo">${horasTxt(dm.horas_necessarias)}</span></div>
          <div><span class="rotulo">Equipe faz</span>${dm.turnos_equipe} turnos<span class="rotulo">${dm.equipe} pessoa${dm.equipe === 1 ? "" : "s"}</span></div>
          <div><span class="rotulo">${dm.falta_turnos ? "Falta" : "Sobra"}</span>${dm.falta_turnos || dm.sobra_turnos} turno${(dm.falta_turnos || dm.sobra_turnos) === 1 ? "" : "s"}<span class="rotulo">${dm.falta_turnos ? horasTxt(dm.falta_horas) : "folga"}</span></div>
        </div>
        <p style="margin:0;font-weight:700">${esc(dm.sugestao)}</p>
        <p class="nota" style="margin:0">${dm.fixo ? `Regra da loja: sempre ${dm.pessoas_por_turno} pessoa por turno (vendedor ou farmacêutico).` : `Conta ${dm.pessoas_por_turno} pessoas por turno, com pelo menos 1 vendedor ou farmacêutico.`} ${dm.turnos_semana} turnos por semana · ${dm.vendedores_farmaceuticos} vendedor(es)/farmacêutico(s) e ${dm.caixas} caixa(s) · cada pessoa faz até 5 turnos (${horasTxt(dm.horas_por_pessoa)}).</p>
        ${geral ? `<p class="nota" style="margin:0"><strong>${esc(geral.sugestao)}</strong></p>` : ""}
      </section>`;
    })()}
    <section class="cartao">
      <h2>${esc(nomeLoja(lojaSel))} · dia a dia</h2>
      ${dias || '<p class="nota" style="margin:0">Sem equipe cadastrada nesta loja.</p>'}
    </section>
    <section class="cartao lista-prod">
      <h2>Equipe e folgas</h2>
      ${pessoas.map((p) => `<div class="prod"><div class="prod-nome">${esc(nomeCurto(p.nome))} <span class="rotulo">${FUNCAO_CURTA[p.funcao] || ""}</span><span class="nota">${p.turno === "misto" ? Object.entries(p.turnos_por_dia || {}).map(([d, t]) => `${DIAS_CURTOS[new Date(d + "T12:00").getDay()]} ${t === "manha" ? "manhã" : "tarde"}`).join(", ") : p.turno === "manha" ? "Manhã" : "Tarde"} · folga ${p.folgas.map((d) => `${esc(DIAS_CURTOS[new Date(d + "T12:00").getDay()])} ${dataCurta(d)}`).join(" e ") || "-"}${p.feriado_trabalhado?.length ? ` · trabalha no feriado ${p.feriado_trabalhado.map(dataCurta).join(", ")} (compensar)` : ""}</span></div><span><span class="rotulo">${p.dias} dias</span> <strong>${horasTxt(p.horas)}</strong></span></div>`).join("")}
      ${folguistasAqui.length ? `<div class="divisor"></div><p class="nota" style="margin:0">Folguista nesta loja: ${folguistasAqui.map((x) => `${esc(nomeCurto(x.nome))} ${dataCurta(x.data)} (${esc(x.turno.split(" ")[0].toLowerCase())})`).join(", ")}</p>` : ""}
    </section>
    ${(s.folguistas || []).map((f) => `
    <section class="cartao lista-prod">
      <h2>Folguista · ${esc(nomeCurto(f.nome))} <span class="rotulo">(${f.dias.length} dias · ${horasTxt(f.horas)})</span></h2>
      ${f.dias.map((x) => `<div class="prod"><div class="prod-nome">${esc(DIAS_CURTOS[new Date(x.data + "T12:00").getDay()])} ${dataCurta(x.data)}<span class="nota">${esc(x.turno)}</span></div><strong>${esc(nomeLoja(x.loja))}</strong></div>`).join("")}
      <p class="nota" style="margin:0">Folga: ${f.folgas.map(dataCurta).join(" e ") || "-"}</p>
    </section>`).join("")}
    <section class="cartao">
      <h2>Como a sugestão foi feita</h2>
      <ul class="lista-alertas">${(e.regras?.criterios || []).map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      <p class="nota" style="margin:0">${esc(e.regras?.lei || "")}. ${esc(e.regras?.aviso || "")}</p>
      <p class="nota" style="margin:0">Horas = tempo do turno (antes de descontar o intervalo). Gerada em ${dataCurta(e.gerada_em)} com o movimento das últimas 8 semanas.</p>
    </section>`;
}

function telaGestao() {
  const g = estado.gestao;
  if (!g) return moldura("gestao", "Gestão", "", `<section class="cartao"><p style="margin:0;font-weight:600">Os números de gestão aparecem depois da próxima sincronização (o sincronizador precisa estar atualizado e a tabela "gestao" criada no banco).</p></section>`);
  const abas = [["vendas", "Vendas"], ["estoque", "Estoque"], ["financeiro", "Caixa"], ["escala", "Escala"], ["alertas", "Alertas"]];
  const qtdAlertas = (g.notas_pendentes?.total || 0) + (g.rupturas?.maiores?.filter((x) => x.curva === "A").length || 0)
    + (POP.carregado ? n0(POP.alertas?.revisao) + n0(POP.alertas?.vencidos) : 0)
    + (g.vencendo_sem_preco?.ate_30_dias || 0);
  if (estado.anterior) {
    return moldura("gestao", "Gestão", `Mês fechado · ${esc(g.mes || "")}`, `
      <p class="nota" style="margin:0 4px">No mês anterior aparecem as vendas, metas e lucratividade por loja. Estoque, caixa e alertas são sempre de hoje.</p>
      ${gestaoVendas(g)}`);
  }
  const corpo = { vendas: gestaoVendas, estoque: gestaoEstoque, financeiro: gestaoFinanceiro, escala: gestaoEscala, alertas: gestaoAlertas }[estado.gestaoAba] || gestaoVendas;
  return moldura("gestao", "Gestão", "Todas as lojas", `
    <div class="segmentos" role="group" aria-label="Assunto">
      ${abas.map(([id, rot]) => `<button type="button" data-gestao-aba="${id}" aria-pressed="${estado.gestaoAba === id}">${rot}${id === "alertas" && qtdAlertas ? ` <span class="contador">${qtdAlertas}</span>` : ""}</button>`).join("")}
    </div>
    ${corpo(g)}`);
}

// ---------------------------------------------------------------------------
// Tela: Assistente com IA (só diretoria/gerência)
// ---------------------------------------------------------------------------
const SUGESTOES = [
  "Quem precisa de atenção hoje e por quê?",
  "Quais prêmios estão bloqueados e o que destrava cada um?",
  "Resuma a equipe em 5 linhas.",
  "Como está a venda de produtos vencendo? O que priorizar?",
  "Monte um roteiro de feedback para quem está abaixo de 70%.",
];

// Texto da IA -> HTML seguro (escapa tudo; só **negrito**, listas "- " e quebras de linha)
function formatarIA(texto) {
  const linhas = esc(texto).split(/\r?\n/);
  let html = "", lista = false;
  for (const l of linhas) {
    const item = l.match(/^\s*[-•*]\s+(.*)$/);
    if (item) { if (!lista) { html += "<ul>"; lista = true; } html += `<li>${item[1]}</li>`; continue; }
    if (lista) { html += "</ul>"; lista = false; }
    html += l.trim() ? `<p>${l}</p>` : "";
  }
  if (lista) html += "</ul>";
  return html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function telaAssistente() {
  const msgs = estado.chat;
  const inicio = !msgs.length ? `
    <section class="cartao" style="gap:8px">
      <h2>Pergunte sobre a equipe</h2>
      <p style="margin:0;font-size:14px;line-height:19px">Eu uso os números do app (metas, prêmios, ranking, vencendo e promoções) para responder. Toque numa sugestão ou escreva sua pergunta.</p>
      <div class="sugestoes">${SUGESTOES.map((t) => `<button type="button" class="sugestao" data-pergunta="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    </section>` : "";
  const bolhas = msgs.map((m) => m.role === "user"
    ? `<div class="bolha eu">${esc(m.content)}</div>`
    : `<div class="bolha ia ${m.erro ? "erro-ia" : ""}">${m.erro ? esc(m.content) : formatarIA(m.content)}</div>`).join("");
  const pensando = estado.iaCarregando ? `<div class="bolha ia pensando" aria-label="Pensando"><span></span><span></span><span></span></div>` : "";
  return moldura("assistente", "Assistente", "Inteligência artificial · só gestão", `
    ${inicio}
    <div class="conversa" aria-live="polite">${bolhas}${pensando}</div>
    <form id="form-ia" class="caixa-ia" autocomplete="off">
      <label for="pergunta-ia" class="sr">Sua pergunta</label>
      <textarea id="pergunta-ia" name="pergunta" rows="1" maxlength="800" placeholder="Faça sua pergunta…" ${estado.iaCarregando ? "disabled" : ""}></textarea>
      <button type="submit" class="botao-enviar" aria-label="Enviar pergunta" ${estado.iaCarregando ? "disabled" : ""}>${I.enviar}</button>
    </form>
    <p class="nota centro" style="margin:0">A IA pode errar: confira os números nas telas. Não use para dúvidas de saúde.${estado.iaRestantes != null ? ` · ${estado.iaRestantes} perguntas restantes hoje` : ""}
      ${msgs.length ? ` · <button type="button" class="link-mini" data-acao="limpar-chat">limpar conversa</button>` : ""}</p>`);
}

async function perguntarIA(pergunta) {
  if (DEMO) {
    await new Promise((r) => setTimeout(r, 700));
    return { resposta: "**Modo demonstração.** No app real eu respondo com os números da equipe.\n- **Vendedor E** está com 66% e prêmio bloqueado (abaixo de 70%).\n- **Vendedor D** está com 74%, mas a identificação trava o prêmio.\nAção: peça CPF em todas as vendas hoje.", restantes_hoje: 29 };
  }
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  const historico = estado.chat.filter((m) => !m.erro).slice(0, -1).slice(-8).map(({ role, content }) => ({ role, content }));
  const r = await fetch(`${CFG.SUPABASE_URL.replace(/\/rest\/v1\/?$/, "")}/functions/v1/assistente`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: CFG.SUPABASE_ANON_KEY },
    body: JSON.stringify({ pergunta, historico }),
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(corpo.erro || `Erro ${r.status}`), { amigavel: corpo.erro, restantes: corpo.restantes_hoje });
  return corpo;
}

async function enviarPergunta(texto) {
  const pergunta = String(texto || "").trim();
  if (!pergunta || estado.iaCarregando) return;
  estado.chat.push({ role: "user", content: pergunta });
  estado.iaCarregando = true;
  render();
  try {
    const r = await perguntarIA(pergunta);
    estado.chat.push({ role: "assistant", content: r.resposta });
    if (r.restantes_hoje != null) estado.iaRestantes = r.restantes_hoje;
  } catch (ex) {
    console.error(ex);
    estado.chat.push({ role: "assistant", erro: true, content: ex.amigavel || (/fetch|network/i.test(ex.message) ? "Sem conexão com a internet. Tente de novo." : "Não consegui responder agora. Tente de novo em instantes.") });
    if (ex.restantes != null) estado.iaRestantes = ex.restantes;
  }
  estado.iaCarregando = false;
  if (rotaAtual() === "assistente") { render(); document.getElementById("pergunta-ia")?.focus(); }
}

function equipeExemplo() {
  const base = EXEMPLO.dados;
  const nomes = [["Vendedor A", 1.13, true], ["Vendedor B", 0.98, true], ["Vendedor C", 0.91, true], ["Vendedor Exemplo", 0.79, false], ["Vendedor D", 0.74, false], ["Vendedor E", 0.66, false]];
  return nomes.map(([nome, p, lib], i) => ({
    codigo: i + 1, nome, foto: null,
    dados: {
      ...base, faturamento: Math.round(base.meta * p), pct_meta: p, pct_projecao: p * 1.2, projecao: Math.round(base.meta * p * 1.2),
      hoje: { faturamento: 600 + i * 150, atendimentos: 10 + i },
      premiacao: { ...base.premiacao, liberada: lib, valor_hoje: lib ? 900 - i * 120 : 0, condicoes: { faixa_70: p > 0.7, lucratividade: true, identificacao: lib } },
      campanha_indicacao: { unidades: 20 - i * 3, valor: (20 - i * 3) * 35, posicao: i + 1, participantes: 6, ganho_estimado: (20 - i * 3) * (i < 2 ? 7 : 5), top_produtos: [] },
      campanhas: {
        genericos_similares: { nome: "Genéricos e similares (R$)", realizado: 5200 - i * 700, meta: 4500, ok: 5200 - i * 700 >= 4500 },
        perfumaria: { nome: "Perfumaria (R$)", realizado: 2900 - i * 500, meta: 2500, ok: 2900 - i * 500 >= 2500 },
        campanha_indicacao: { nome: "Campanha de indicação (un.)", realizado: 8 - i, meta: 5, ok: 8 - i > 5 },
        centrotab: { nome: "Centrotab (un.)", realizado: i, meta: 5, ok: false },
      },
    },
  }));
}

// ---------------------------------------------------------------------------
// Farmácia Popular — pendências da auditoria (dados do banco popular_*, só por RPC)
// Colaborador: tela #/popular, alerta no Meu Mês, selo na aba, cartão em Indicadores e aviso
// 1x por dia. Gestor: bloco em Gestão › Alertas (revisões, 7º dia, duplicados, usuário
// genérico), selo na aba Gestão e chip de pendências na Equipe.
// ---------------------------------------------------------------------------
const DIAS_ESTORNO = CFG.DIAS_ESTORNO_POPULAR || 7;
let popUltimaAtualizacao = 0;
const POP = {
  carregado: false,      // false = recursos desligados (banco sem as funções popular_*)
  pend: [],              // pendências que o usuário enxerga (popular_minhas_pendencias)
  pendCarregada: false, carregandoPend: false,
  equipe: new Map(),     // popular_resumo_equipe: cod_vendedor -> {pendentes, vencidos, total, corretos, ...}
  alertas: null,         // popular_resumo_alertas: {total, corretos, pendentes, duplicados, vencidos, revisao, sem_atendente}
  faltaResumo: false,    // funções de resumo não instaladas no banco
  lista: null,           // todos os atendimentos que o usuário enxerga (carregado sob demanda, paginado)
  carregandoLista: false,
  lote: null,            // { data, lote } da última auditoria importada
  kpi: "pend", busca: "", de: "", ate: "", verDatas: false, mostrar: 60,
  detalhe: null,         // { chave, itens, hist, erro }
  msg: null, salvando: false, aviso: false, ordemEquipe: "meta",
};
const ST_POP = {
  "CORRETO": "ok", "INCORRETO": "erro", "VERIFICAR": "atencao", "NÃO LANÇADO": "neutro", "VENDA CANCELADA": "erro",
};
const SIT_POP = { REVISAO: "Revisão solicitada", CORRIGIDO: "Revisão solicitada", VALIDADO: "Validado", PENDENTE: "Pendente" };
// regra: INCORRETO, VERIFICAR, NÃO LANÇADO ou VENDA CANCELADA, e situação diferente de VALIDADO
const PEND_STATUS = new Set(["INCORRETO", "VERIFICAR", "NÃO LANÇADO", "VENDA CANCELADA"]);
const popPendente = (c) => PEND_STATUS.has(c.status) && c.situacao !== "VALIDADO";
const popDias = (c) => (c.dias_em_aberto == null ? null : Number(c.dias_em_aberto));
const popRevisao = (c) => c.situacao === "REVISAO" || c.situacao === "CORRIGIDO";
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const soDigitos = (v) => String(v ?? "").replace(/\D/g, "");
const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const telefone = (v) => {
  const d = soDigitos(v);
  if (!d || /^0+$/.test(d)) return "";
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
};
const popMeus = () => {
  const cod = estado.perfil?.codigo;
  return estado.perfil?.gestor ? POP.pend : POP.pend.filter((c) => c.cod_vendedor === cod);
};

// o gestor reavaliou: mudou o status ou deixou observação ao validar / manter pendente
const popAvaliadoGestor = (c) => !!c.status_manual || ((c.situacao === "VALIDADO" || c.situacao === "PENDENTE") && !!String(c.obs_manual || "").trim());
function popPendencia(c) {
  if (popAvaliadoGestor(c)) return `Avaliação do gestor: ${String(c.obs_manual || "").trim() || `status alterado para ${c.status}`}`;
  const p = [];
  if (c.status === "NÃO LANÇADO") p.push("Atendimento não lançado no RegularizaFarma");
  else if (c.status !== "CORRETO" && c.obs_ia) p.push(c.obs_ia);
  if (c.status === "VENDA CANCELADA") p.push("Venda cancelada no Automatiza, mas o atendimento está lançado");
  if (c.divergencia) p.push(c.divergencia);
  return p.join(" · ");
}

function seloDias(c) {
  const d = popDias(c);
  if (d == null || !popPendente(c)) return "";
  const cls = d >= DIAS_ESTORNO ? "dias-vermelho" : d >= DIAS_ESTORNO - 2 ? "dias-amarelo" : "dias-cinza";
  return `<span class="pill ${cls}">${d} dia${d === 1 ? "" : "s"}${d >= DIAS_ESTORNO ? " · estorno" : ""}</span>`;
}
const seloStatus = (c) => `<span class="pill st-${ST_POP[c.status] || "neutro"}">${esc(c.status)}</span>`;

// ---- acesso ao banco ------------------------------------------------------------
// Contagens: SEMPRE pelas funções de resumo (o banco conta; nada de baixar linhas para contar).
// Listas (quando a tela precisa das linhas): paginadas de 1000 em 1000 (Range-Unit / Range).
const popArgsResumo = () => (DIAS_ESTORNO === 7 ? {} : { p_dias_estorno: DIAS_ESTORNO });
const umaLinha = (d) => (Array.isArray(d) ? d[0] || null : d || null);
const n0 = (v) => Number(v || 0);

async function popRpcPaginado(fn) {
  const { data: { session } } = await sb.auth.getSession();
  const token = session?.access_token || CFG.SUPABASE_ANON_KEY;
  const saida = [];
  for (let ini = 0; ini < 500000; ini += 1000) {
    const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json",
                 "Range-Unit": "items", Range: `${ini}-${ini + 999}` },
      body: "{}",
    });
    if (r.status === 416) break; // pediu além do fim: acabou
    if (!r.ok) {
      const t = await r.text();
      const e = new Error(`${fn}: ${r.status} ${t.slice(0, 200)}`);
      e.status = r.status;
      throw e;
    }
    const parte = await r.json();
    saida.push(...parte);
    if (parte.length < 1000) break;
  }
  return saida.filter((c) => c.origem !== "AUDITORIA");
}

// totais do banco: por colaborador (equipe) e geral (alertas)
async function popCarregarResumos() {
  if (DEMO) { Object.assign(POP, popResumosDe(POP.lista || [])); return; }
  const [eq, al] = await Promise.all([sb.rpc("popular_resumo_equipe", popArgsResumo()), sb.rpc("popular_resumo_alertas", popArgsResumo())]);
  for (const r of [eq, al]) {
    if (r.error) {
      const e = new Error(r.error.message || "erro");
      e.faltaFuncao = r.status === 404 || r.error.code === "PGRST202" || r.error.code === "42883";
      throw e;
    }
  }
  POP.equipe = new Map((eq.data || []).map((x) => [x.cod_vendedor == null ? null : Number(x.cod_vendedor), x]));
  POP.alertas = umaLinha(al.data) || {};
  POP.resumoEm = Date.now();
}

async function popCarregarPend() {
  if (DEMO) return;
  POP.carregandoPend = true;
  try {
    POP.pend = (await popRpcPaginado("popular_minhas_pendencias"))
      .sort((a, b) => String(a.data).localeCompare(String(b.data)) || Number(a.coo) - Number(b.coo));
    POP.pendCarregada = true;
  } finally { POP.carregandoPend = false; }
  popVerificarRetornos();
}

async function carregarPopular() {
  if (DEMO) {
    const ex = popularExemplo();
    if (new URLSearchParams(location.search).has("retorno")) POP.retornos = [
      { chave: "V:1-9003", coo: 327439, data: dia0(3), cliente: "LUCIA M. ROCHA", decisao: "VALIDADO", texto: "Conferi a receita: está dentro do prazo. Validado.", por: "GESTOR EXEMPLO", em: new Date().toISOString() },
      { chave: "V:1-9001", coo: 327413, data: dia0(5), cliente: "ANA C. LIMA", decisao: "PENDENTE", texto: "CPF da receita é de outra pessoa. Corrija no RegularizaFarma.", por: "GESTOR EXEMPLO", em: new Date().toISOString() }];
    Object.assign(POP, { carregado: true, lista: ex, pendCarregada: true, lote: { data: "2026-11-06", lote: 31 },
      pend: ex.filter(popPendente).sort((a, b) => a.data.localeCompare(b.data)) }, popResumosDe(ex));
    return;
  }
  try {
    await popCarregarResumos();
    POP.carregado = true;
    POP.faltaResumo = false;
    popUltimaAtualizacao = Date.now();
  } catch (ex) {
    POP.carregado = false; // sem as funções o app segue sem a Farmácia Popular
    POP.faltaResumo = !!ex.faltaFuncao;
    console.info("Farmácia Popular indisponível:", ex?.message || ex);
    return;
  }
  // colaborador: as linhas das próprias pendências (cartão, aviso e tela); gestor: só quando abre a tela
  try {
    if (!estado.perfil?.gestor || POP.pendCarregada) await popCarregarPend();
  } catch (ex) { console.warn("Pendências Farmácia Popular", ex); }
  const { data: lt } = await sb.from("popular_lotes").select("lote,data_auditoria").order("data_auditoria", { ascending: false }).limit(1).maybeSingle()
    .then((r) => r, () => ({ data: null }));
  POP.lote = lt ? { data: lt.data_auditoria, lote: lt.lote } : POP.lote;
  if (POP.lista) carregarListaPopular(false); // a lista completa só é mantida se alguém já abriu
}

// lista completa (Total / Corretos / Duplicados / Usuário genérico) — só ao abrir esses filtros
async function carregarListaPopular(redesenhar = true) {
  if (DEMO || POP.carregandoLista) return;
  POP.carregandoLista = true;
  try {
    POP.lista = await popRpcPaginado("popular_painel_usuario");
  } catch (ex) {
    console.warn("Lista Farmácia Popular", ex);
    if (!POP.lista) POP.lista = [];
  } finally {
    POP.carregandoLista = false;
    if (redesenhar && rotaAtual().startsWith("popular")) render();
  }
}

// gestor abrindo Alertas ou a tela: carrega as linhas das pendências (revisões etc.)
function popGarantirPend() {
  if (!POP.carregado || POP.pendCarregada || POP.carregandoPend || DEMO) return;
  popCarregarPend().then(render, (ex) => { console.warn(ex); POP.pendCarregada = true; render(); });
}

// atualiza só os números da Farmácia Popular ao abrir/voltar para uma aba (sem recarregar o app)
async function popAtualizar() {
  if (!estado.logado || estado.anterior || DEMO || popAtualizar.rodando) return;
  if (Date.now() - popUltimaAtualizacao < 20000) return;
  popAtualizar.rodando = true;
  popUltimaAtualizacao = Date.now();
  const rota = rotaAtual();
  try {
    await popCarregarResumos();
    POP.carregado = true;
    if (!estado.perfil?.gestor || POP.pendCarregada) await popCarregarPend();
    if (POP.lista && rota.startsWith("popular")) await carregarListaPopular(false);
  } catch (ex) { console.warn("Atualizar Farmácia Popular", ex); }
  finally { popAtualizar.rodando = false; }
  if (rotaAtual() === rota) { const y = window.scrollY; render(); window.scrollTo(0, y); }
}

// números de um colaborador / do geral (vindos do banco)
const popLinhaEquipe = (codigo) => POP.equipe.get(Number(codigo)) || { pendentes: 0, vencidos: 0, total: 0, corretos: 0, duplicados: 0 };
const popEu = () => popLinhaEquipe(estado.perfil?.codigo);

// ---- cartões em outras telas -----------------------------------------------
function popAlertaMes() {
  if (!POP.carregado || VER != null || estado.anterior) return "";
  const eu = popEu();
  const pend = n0(eu.pendentes), venc = n0(eu.vencidos);
  if (!pend) {
    if (!POP.lote) return "";
    return `<a class="cartao pop-ok" href="#/popular">${I.ok}<span>Farmácia Popular em dia · auditoria até <b>${dataBR(POP.lote.data)}</b>${n0(eu.total) ? ` · ${n0(eu.corretos)} de ${n0(eu.total)} corretos` : ""}</span></a>`;
  }
  return `
    <a class="pop-alerta" href="#/popular">
      <span class="pop-alerta-ic">${I.alertaVermelho}</span>
      <span class="pop-alerta-txt"><strong>Farmácia Popular: ${pend} pendência${pend > 1 ? "s" : ""}</strong>
        <span>${venc ? `${venc} no ${DIAS_ESTORNO}º dia ou mais — ser${venc > 1 ? "ão" : "á"} estornada${venc > 1 ? "s" : ""}` : "resolva antes do " + DIAS_ESTORNO + "º dia para não ter estorno"}</span></span>
      <span aria-hidden="true">${I.seta}</span>
    </a>`;
}

function popCartaoIndicadores() {
  if (!POP.carregado || VER != null || estado.anterior) return "";
  const eu = popEu();
  const total = n0(eu.total), corretos = n0(eu.corretos), pend = n0(eu.pendentes);
  const p = total ? corretos / total : null;
  return `
    <section class="cartao pop-ind">
      <div class="linha-base"><h2 style="margin:0">Farmácia Popular</h2><span class="pill st-ok">+12% no prêmio</span></div>
      <div class="grade-2" style="gap:12px">
        <div><span class="valor-m azul">${total}</span><span class="nota" style="display:block">atendimentos auditados</span></div>
        <div><span class="valor-m verde">${p == null ? "–" : pct(p)}</span><span class="nota" style="display:block">corretos na auditoria</span></div>
      </div>
      <div class="barra fina"><div class="barra-cheia" style="width:${(p || 0) * 100}%;background:var(--verde)"></div></div>
      ${pend
        ? `<a class="pop-link-erro" href="#/popular">${pend} pendência${pend > 1 ? "s" : ""} pode${pend > 1 ? "m" : ""} estornar vendas ${I.seta}</a>`
        : `<a class="pop-link" href="#/popular">Ver meus atendimentos ${I.seta}</a>`}
    </section>`;
}

// selo vermelho na aba (Meu Mês do colaborador = pendências; Gestão do gestor = revisões aguardando)
function seloAba(id) {
  if (estado.anterior) return "";
  let n = 0;
  if (id === "mes" && ESC.carregado) n += ESC.ciencia.length;
  if (!POP.carregado) return n ? `<span class="selo-aba" aria-label="${n} pendências">${n > 99 ? "99+" : n}</span>` : "";
  if (id === "mes" && !estado.perfil?.gestor) n += n0(popEu().pendentes);
  if (id === "gestao" && estado.perfil?.gestor) n += n0(POP.alertas?.revisao);
  return n ? `<span class="selo-aba" aria-label="${n} pendências">${n > 99 ? "99+" : n}</span>` : "";
}

// chip da equipe (gestor) — popular_resumo_equipe; sem linha = 0 pendências
function popChipMembro(codigo) {
  if (!POP.carregado) return "";
  const r = popLinhaEquipe(codigo);
  const p = n0(r.pendentes), v = n0(r.vencidos);
  if (!p) return `<span class="pill st-ok">Popular em dia</span>`;
  return `<span class="pill dias-vermelho">Popular: ${p} pend.${v ? ` · ${v} no ${DIAS_ESTORNO}º dia` : ""}</span>`;
}
const popQtdMembro = (codigo) => n0(popLinhaEquipe(codigo).pendentes);
const popVencMembro = (codigo) => n0(popLinhaEquipe(codigo).vencidos);

// bloco do gestor em Gestão › Alertas — números de popular_resumo_alertas
function popBlocoGestor() {
  if (POP.faltaResumo) {
    return `<section class="alerta">${I.alerta}<div><strong>Farmácia Popular sem resumo</strong><span>As funções popular_resumo_equipe / popular_resumo_alertas não foram encontradas no banco. Aplique o popular_patch_resumos.sql.</span></div></section>`;
  }
  if (!POP.carregado) return "";
  popGarantirPend();
  const a = POP.alertas || {};
  const pend = n0(a.pendentes), venc = n0(a.vencidos), dup = n0(a.duplicados), rev = n0(a.revisao), semAt = n0(a.sem_atendente);
  // conferência: soma dos colaboradores + sem atendente = total de pendências
  const linhas = [...POP.equipe.values()].filter((x) => x.cod_vendedor != null && n0(x.pendentes) > 0)
    .sort((x, y) => n0(y.pendentes) - n0(x.pendentes) || n0(y.vencidos) - n0(x.vencidos));
  const soma = linhas.reduce((s, x) => s + n0(x.pendentes), 0);
  const semCodigo = n0(POP.equipe.get(null)?.pendentes);
  const semAtTotal = semAt || semCodigo;
  const dif = pend - soma - semAtTotal;
  const revis = POP.pend.filter(popRevisao);
  const kpi = (n, cor, rot, sub, href) => `<a class="cartao pop-kpi" href="${href}"><span class="valor-m" style="color:${cor}">${n}</span><strong>${rot}</strong><span class="nota">${sub}</span></a>`;
  return `
    <div class="linha-base" style="margin:2px 4px 0"><h2 style="margin:0;font-size:17px">Farmácia Popular</h2><a href="#/popular" style="font-size:13px;font-weight:700">Painel completo</a></div>
    <div class="grade-2">
      ${kpi(pend, "var(--erro)", "Pendentes", `${venc ? `${venc} no ${DIAS_ESTORNO}º dia ou mais` : `nenhuma no ${DIAS_ESTORNO}º dia`}${dup ? ` · ${dup} duplicado${dup > 1 ? "s" : ""}` : ""}`, "#/popular")}
      ${kpi(rev, "var(--azul-escuro)", "Revisões", "aguardando você", "#/popular?revisao")}
      ${kpi(dup, "#7a5600", "Duplicados", "excluir excedente no RegularizaFarma", "#/popular?duplicados")}
      ${kpi(semAtTotal, "var(--cinza)", "Sem atendente", "usuário genérico · cobrar login pessoal", "#/popular?generico")}
    </div>
    ${rev ? `
    <section class="cartao">
      <h2 style="margin:0">Revisões solicitadas</h2>
      ${!POP.pendCarregada ? `<p class="nota" style="margin:0">Carregando…</p>` : revis.slice(0, 15).map((c) => `
        <div class="pop-rev">
          <div class="linha-base"><a href="#/popular/${encodeURIComponent(c.chave)}"><b>${esc(nomeCurto(c.vendedor))}</b></a><span class="nota">Cupom ${esc(c.coo)} · ${dataBR(c.data)}</span></div>
          <span class="nota" style="font-size:13px">${c.obs_manual ? `“${esc(c.obs_manual)}”` : "Sem justificativa"} · ${esc(c.status)}</span>
          <div class="pop-botoes">
            <button type="button" class="pop-bt-ok" data-pop-validar="${esc(c.chave)}">Validar</button>
            <button type="button" class="pop-bt-manter" data-pop-manter="${esc(c.chave)}">Manter pendente</button>
          </div>
        </div>`).join("")}
      ${revis.length > 15 ? `<a href="#/popular?revisao" class="nota">Ver todas as ${revis.length}</a>` : ""}
    </section>` : ""}
    ${pend ? `
    <section class="cartao lista-prod">
      <h2>Pendências por colaborador <span class="rotulo">· toque para ver</span></h2>
      ${linhas.map((x) => `<a class="prod pop-linha-vend" href="#/popular?vendedor=${encodeURIComponent(x.cod_vendedor)}"><div class="prod-nome">${esc(nomeCurto(x.vendedor) || "Cód. " + x.cod_vendedor)}<span class="nota">cód. ${esc(x.cod_vendedor)}${x.mais_antigo ? ` · mais antiga ${dataBR(x.mais_antigo)}` : ""}</span></div><span>${n0(x.vencidos) ? `<span class="pill dias-vermelho">${n0(x.vencidos)} no ${DIAS_ESTORNO}º</span> ` : ""}<strong>${n0(x.pendentes)}</strong> ${I.seta}</span></a>`).join("")}
      ${semAtTotal ? `<a class="prod pop-linha-vend" href="#/popular?vendedor=sem"><div class="prod-nome">Sem atendente identificado<span class="nota">usuário genérico · só o gestor vê</span></div><span><strong>${semAtTotal}</strong> ${I.seta}</span></a>` : ""}
      <p class="nota" style="margin:8px 0 0">Conferência: ${soma} nos colaboradores + ${semAtTotal} sem atendente = ${soma + semAtTotal}${dif ? ` · <b>diferença de ${dif} para o total (${pend})</b>` : ` = total de pendências ✓`}</p>
    </section>` : ""}`;
}

// resumos calculados no navegador (só no modo demonstração)
function popResumosDe(L) {
  const ve = (c) => popPendente(c) && (popDias(c) ?? 0) >= DIAS_ESTORNO;
  const eq = new Map();
  L.forEach((c) => {
    const k = c.vendedor_generico && c.cod_vendedor == null ? null : c.cod_vendedor;
    const r = eq.get(k) || { cod_vendedor: k, vendedor: c.vendedor, total: 0, corretos: 0, pendentes: 0, duplicados: 0, vencidos: 0, mais_antigo: null };
    r.total++; if (c.status === "CORRETO") r.corretos++; if (c.duplicado) r.duplicados++;
    if (popPendente(c)) { r.pendentes++; if (!r.mais_antigo || c.data < r.mais_antigo) r.mais_antigo = c.data; }
    if (ve(c)) r.vencidos++;
    eq.set(k, r);
  });
  const alertas = { total: L.length, corretos: L.filter((c) => c.status === "CORRETO").length, pendentes: L.filter(popPendente).length,
    duplicados: L.filter((c) => c.duplicado).length, vencidos: L.filter(ve).length, revisao: L.filter((c) => popPendente(c) && popRevisao(c)).length,
    sem_atendente: L.filter((c) => popPendente(c) && c.cod_vendedor == null).length };
  return { equipe: eq, alertas };
}

// ---- tela #/popular ---------------------------------------------------------
function telaPopular() {
  const rota = rotaAtual();
  const chave = rota.startsWith("popular/") ? decodeURIComponent(rota.slice(8)) : null;
  if (chave) return telaPopularDetalhe(chave);
  const filtroRota = (location.hash.split("?")[1] || "");
  if (POP._filtroRota !== filtroRota) {
    POP._filtroRota = filtroRota;
    const mv = filtroRota.match(/^vendedor=(\w+)$/);
    POP.vend = mv ? (mv[1] === "sem" ? "sem" : Number(mv[1])) : null;   // pendências de um colaborador (Gestão › Alertas)
    if (mv) { POP.kpi = "pend"; POP.busca = ""; POP.de = ""; POP.ate = ""; POP.mostrar = 60; }
    POP.kpi = { revisao: "rev", duplicados: "dup", generico: "gen" }[filtroRota] || POP.kpi;
  }
  if (!POP.carregado) {
    return moldura("popular", "Farmácia Popular", "", `<section class="cartao"><p style="margin:0;font-weight:600">A auditoria do Farmácia Popular ainda não está ligada a este app.</p></section>`);
  }
  const gestor = !!estado.perfil?.gestor;
  // pendências/revisões: lista das pendências; demais filtros: lista completa (paginada, só quando escolhidos)
  const usaPend = POP.kpi === "pend" || POP.kpi === "rev";
  if (usaPend) popGarantirPend();
  else if (!POP.lista && !POP.carregandoLista) carregarListaPopular(true);
  const base = usaPend ? POP.pend : (POP.lista || []);
  const carregando = usaPend ? (!POP.pendCarregada) : (!POP.lista);
  const r = gestor ? (POP.alertas || {}) : popEu();
  const cont = { total: n0(r.total), ok: n0(r.corretos), pend: n0(r.pendentes), dup: n0(r.duplicados) };
  const filtros = {
    total: () => true, ok: (c) => c.status === "CORRETO", pend: popPendente, dup: (c) => c.duplicado,
    rev: popRevisao, gen: (c) => c.vendedor_generico,
  };
  const q = semAcento(POP.busca.trim());
  const qd = soDigitos(POP.busca);
  const doVend = (c) => POP.vend == null || (POP.vend === "sem" ? c.cod_vendedor == null : c.cod_vendedor === POP.vend);
  let L = base.filter(filtros[POP.kpi] || popPendente).filter(doVend).filter((c) => {
    if (POP.de && String(c.data) < POP.de) return false;
    if (POP.ate && String(c.data) > POP.ate) return false;
    if (!q) return true;
    return semAcento(c.cliente).includes(q) || semAcento(c.vendedor).includes(q)
      || (qd && (soDigitos(c.cpf).includes(qd) || String(c.autms || "").includes(qd) || String(c.coo || "").includes(qd)));
  });
  // ordem por data: escolhida pelo usuário; sem escolha, pendências das mais antigas e o resto das mais novas
  const asc = POP.ordem ? POP.ordem === "asc" : (POP.kpi === "pend" || POP.kpi === "rev");
  L = L.sort((a, b) => (asc ? 1 : -1) * (String(a.data).localeCompare(String(b.data)) || (Number(a.coo) - Number(b.coo))));
  const nomeKpi = { total: "atendimentos", ok: "corretos", pend: "pendências", dup: "duplicados", rev: "revisões solicitadas", gen: "no usuário genérico" }[POP.kpi];
  const card = (id, n, cor, rot) => `<button type="button" class="pop-k ${POP.kpi === id ? "ativo" : ""}" data-pop-kpi="${id}" aria-pressed="${POP.kpi === id}"><span style="color:${cor}">${n}</span>${rot}</button>`;
  const item = (c) => `
    <a class="cartao pop-item" href="#/popular/${encodeURIComponent(c.chave)}">
      <div class="linha-base"><strong>Cupom ${esc(c.coo)} <span class="nota" style="font-size:13px">· ${dataBR(c.data)}</span></strong>${seloDias(c)}</div>
      <span class="pop-cliente">${esc(c.cliente || "—")}</span>
      ${gestor ? `<span class="nota" style="font-size:13px">${esc(c.vendedor || "sem vendedor")}${c.loja ? " · " + esc(c.loja) : ""}</span>` : ""}
      ${popPendencia(c) ? `<span class="nota pop-motivo">${esc(popPendencia(c))}</span>` : ""}
      <div class="pop-pills">${seloStatus(c)}${popRevisao(c) ? `<span class="pill st-rev">Revisão solicitada</span>` : ""}${c.situacao === "VALIDADO" ? `<span class="pill st-ok">Validado</span>` : ""}${c.duplicado ? `<span class="pill dias-amarelo">duplicado</span>` : ""}${c.vendedor_generico ? `<span class="pill st-neutro">usuário genérico</span>` : ""}</div>
    </a>`;
  return moldura("popular", "Farmácia Popular", gestor ? "Todas as lojas" : esc(String(estado.perfil?.nome || "").split(" ")[0]), `
    <div class="pop-kpis">
      ${card("total", cont.total, "var(--azul-escuro)", "Total")}
      ${card("ok", cont.ok, "var(--verde)", "Corretos")}
      ${card("pend", cont.pend, "var(--erro)", "Pendentes")}
      ${card("dup", cont.dup, "#7a5600", "Duplic.")}
    </div>
    ${gestor ? `<div class="pop-chips">
      <button type="button" data-pop-kpi="rev" aria-pressed="${POP.kpi === "rev"}">Revisões (${n0(POP.alertas?.revisao)})</button>
      <button type="button" data-pop-kpi="gen" aria-pressed="${POP.kpi === "gen"}">Usuário genérico</button>
    </div>` : ""}
    ${POP.vend != null ? `<div class="pop-filtro-vend"><span>Pendências de <b>${esc(POP.vend === "sem" ? "sem atendente identificado" : (nomeCurto(popLinhaEquipe(POP.vend).vendedor) || "cód. " + POP.vend))}</b>${POP.vend !== "sem" ? ` · ${n0(popLinhaEquipe(POP.vend).pendentes)} no total` : ""}</span><a href="#/popular" aria-label="Ver todos">Ver todos ✕</a></div>` : ""}
    ${gestor ? `<label class="pop-sel">Colaborador
      <select id="pop-vend">
        <option value="">Todos os colaboradores</option>
        ${[...POP.equipe.values()].filter((x) => x.cod_vendedor != null).sort((a, b) => String(a.vendedor || "").localeCompare(String(b.vendedor || ""), "pt-BR"))
          .map((x) => `<option value="${esc(x.cod_vendedor)}" ${POP.vend === Number(x.cod_vendedor) ? "selected" : ""}>${esc(x.vendedor || "cód. " + x.cod_vendedor)} (${n0(x.pendentes)} pend.)</option>`).join("")}
        ${POP.equipe.get(null) || n0(POP.alertas?.sem_atendente) ? `<option value="sem" ${POP.vend === "sem" ? "selected" : ""}>Sem atendente identificado</option>` : ""}
      </select></label>` : ""}
    <div class="pop-busca">
      <label class="pop-campo">${I.lupa}<input id="pop-q" type="search" value="${esc(POP.busca)}" placeholder="Nome, CPF, autorização ou cupom" aria-label="Pesquisar"></label>
      <button type="button" class="pop-cal ${POP.de || POP.ate ? "ativo" : ""}" data-acao="pop-datas" aria-label="Filtrar por data" aria-expanded="${POP.verDatas}">${I.calendario}</button>
    </div>
    ${POP.verDatas ? `<div class="pop-datas">
      <label>De<input type="date" id="pop-de" value="${esc(POP.de)}"></label>
      <label>Até<input type="date" id="pop-ate" value="${esc(POP.ate)}"></label>
      ${POP.de || POP.ate ? `<button type="button" data-acao="pop-limpar-datas">Limpar</button>` : ""}
    </div>` : ""}
    <div class="pop-ordem">
      <p class="rotulo" style="margin:0">${carregando ? "Carregando…" : `${L.length} ${nomeKpi}`}</p>
      <div class="pop-chips" role="group" aria-label="Ordenar por data">
        <button type="button" data-pop-ordem-data="asc" aria-pressed="${asc}">Mais antigas</button>
        <button type="button" data-pop-ordem-data="desc" aria-pressed="${!asc}">Mais novas</button>
      </div>
    </div>
    ${carregando ? "" : L.length ? L.slice(0, POP.mostrar).map(item).join("") : `<section class="cartao"><p style="margin:0;font-weight:600">${POP.kpi === "pend" ? "Nenhuma pendência. Bom trabalho!" : "Nada encontrado."}</p></section>`}
    ${L.length > POP.mostrar ? `<button type="button" class="botao-sec" data-acao="pop-mais">Mostrar mais ${Math.min(60, L.length - POP.mostrar)}</button>` : ""}
    <div class="pop-rodape">${I.relogioP}<span>A partir do ${DIAS_ESTORNO}º dia a venda é estornada e descontada em vale.${POP.lote ? ` Auditoria até ${dataBR(POP.lote.data)}.` : ""}</span></div>`);
}

function telaPopularDetalhe(chave) {
  const base = [...(POP.lista || []), ...POP.pend];
  const c = base.find((x) => x.chave === chave);
  if (!c) {
    if (POP.carregado) { popGarantirPend(); if (!POP.lista && !POP.carregandoLista && POP.pendCarregada) carregarListaPopular(true); }
    return moldura("popular", "Farmácia Popular", "", `<section class="cartao"><p style="margin:0;font-weight:600">${POP.carregandoLista || POP.carregandoPend ? "Carregando…" : "Atendimento não encontrado."}</p><a href="#/popular">Voltar à lista</a></section>`);
  }
  if (POP.detalhe?.chave !== chave) {
    POP.detalhe = { chave, itens: null, hist: null, erro: null };
    POP.msg = null;
    carregarDetalhe(c);
  }
  const det = POP.detalhe;
  const gestor = !!estado.perfil?.gestor;
  const campo = (r, v) => `<div class="pop-campo-det"><span class="rotulo">${r}</span><span>${v === "" || v == null ? "—" : v}</span></div>`;
  const simnao = (v) => (v === true ? "ok" : v === false ? "irregular" : "—");
  const NC = { status_manual: "Status", situacao: "Revisão", obs_manual: "Observação" };
  let acao = "";
  if (popPendente(c) || (gestor && c.situacao === "VALIDADO")) {
    if (gestor) {
      acao = `
        <section class="cartao">
          <h2 style="margin:0">Ação do gestor</h2>
          ${popRevisao(c) ? `<div class="pop-caixa">Revisão solicitada${c.obs_manual ? `: “${esc(c.obs_manual)}”` : ""}</div>` : ""}
          <label class="pop-label">Sua avaliação (o colaborador recebe este retorno)<textarea id="pop-motivo" rows="2" maxlength="300"></textarea></label>
          <div class="pop-botoes">
            ${c.situacao !== "VALIDADO" ? `<button type="button" class="pop-bt-ok" data-pop-validar="${esc(c.chave)}" ${POP.salvando ? "disabled" : ""}>Validar (encerrar)</button>` : ""}
            <button type="button" class="pop-bt-manter" data-pop-manter="${esc(c.chave)}" ${POP.salvando ? "disabled" : ""}>${c.situacao === "VALIDADO" ? "Reabrir pendência" : "Manter pendente"}</button>
          </div>
          ${POP.msg ? `<p class="nota" role="status" style="font-size:13px;font-weight:700">${esc(POP.msg)}</p>` : ""}
        </section>`;
    } else if (popRevisao(c)) {
      acao = `
        <section class="cartao">
          <h2 style="margin:0">Revisão do gestor</h2>
          <div class="pop-caixa">Você já pediu revisão${c.obs_manual ? `: “${esc(c.obs_manual)}”` : ""}. Aguarde o gestor.</div>
          <button type="button" class="pop-bt-manter" data-acao="pop-cancelar" ${POP.salvando ? "disabled" : ""}>Cancelar pedido</button>
          ${POP.msg ? `<p class="nota" role="status" style="font-size:13px;font-weight:700">${esc(POP.msg)}</p>` : ""}
        </section>`;
    } else {
      acao = `
        <section class="cartao">
          <h2 style="margin:0">Solicitar revisão do gestor</h2>
          <p class="nota" style="font-size:13px;margin:0">Use <b>somente</b> se o atendimento está pendente por engano (o lançamento está certo ou já foi corrigido no RegularizaFarma). Pendência de verdade se resolve no aplicativo de lançamento.</p>
          <label class="pop-label">Por que não deveria estar pendente?<textarea id="pop-obs" rows="3" maxlength="500"></textarea></label>
          <button type="button" class="botao" data-acao="pop-revisao" ${POP.salvando ? "disabled" : ""}>Solicitar revisão do gestor</button>
          ${POP.msg ? `<p class="nota" role="status" style="font-size:13px;font-weight:700;color:var(--erro)">${esc(POP.msg)}</p>` : ""}
        </section>`;
    }
  }
  return moldura("popular", `Cupom ${esc(c.coo)}`, `<a href="#/popular" class="pop-voltar">${I.voltar}Farmácia Popular</a>`, `
    <section class="cartao">
      <div class="pop-pills">${seloStatus(c)}${seloDias(c)}${popRevisao(c) ? `<span class="pill st-rev">Revisão solicitada</span>` : ""}${c.situacao === "VALIDADO" ? `<span class="pill st-ok">Validado</span>` : ""}${c.duplicado ? `<span class="pill dias-amarelo">${c.qtd_auditorias || 2} lançamentos na auditoria</span>` : ""}</div>
      ${popAvaliadoGestor(c)
        ? `<div class="pop-caixa gestor"><b>Avaliação do gestor${c.alterado_por ? ` (${esc(nomeCurto(c.alterado_por))})` : ""}:</b> ${esc(String(c.obs_manual || "").trim() || `status alterado para ${c.status}`)}</div>`
        : popPendencia(c) ? `<div class="pop-caixa erro"><b>Pendência apontada pela auditoria:</b> ${esc(popPendencia(c))}</div>` : ""}
      ${c.duplicado ? `<div class="pop-caixa">Atendimento lançado mais de uma vez: excluir o excedente no RegularizaFarma.</div>` : ""}
      <div class="pop-grade">
        ${campo("Cliente", esc(c.cliente))}${campo("CPF", esc(c.cpf))}
        ${campo("Autorização (AUTMS)", `<b class="selecionavel">${esc(c.autms)}</b>`)}${campo("Telefone", c.telefone ? `<a href="tel:${soDigitos(c.telefone)}">${esc(telefone(c.telefone))}</a>` : "")}
        ${campo(c.vendedor_generico ? "Atendente (pela auditoria)" : "Vendedor", esc(c.vendedor))}
        ${c.vendedor_generico ? campo("Usuário da venda", esc(c.vendedor_venda || "genérico") + " · cobrar login pessoal") : campo("Loja", esc(c.loja || (c.filial ? "Filial " + c.filial : "")))}
        ${campo("Data da venda", esc(c.data_hora ? new Date(c.data_hora).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : dataBR(c.data)))}
        ${campo("Subsidiado", c.subsidiado != null ? brl(c.subsidiado, 2) : "")}
        ${campo("Receita", simnao(c.receita))}${campo("Doc. beneficiário", simnao(c.doc_benef))}
        ${campo("Cupom vinculado", simnao(c.cupom_vinc))}${campo("Lote da auditoria", c.lote ? esc(c.lote) : "")}
      </div>
    </section>
    ${acao}
    <section class="cartao lista-prod">
      <h2>Itens da venda</h2>
      ${det.erro ? `<p class="nota">${esc(det.erro)}</p>` : det.itens == null ? `<p class="nota">Carregando…</p>`
        : det.itens.length ? det.itens.map((i) => `<div class="prod"><div class="prod-nome">${esc(i.produto)}<span class="nota">qtde ${esc(i.qtde)}</span></div><strong>${brl(i.subsidiado, 2)}</strong></div>`).join("")
        : `<p class="nota">Sem itens.</p>`}
    </section>
    <section class="cartao lista-prod">
      <h2>Histórico</h2>
      ${det.hist == null ? `<p class="nota">${det.erro ? "" : "Carregando…"}</p>` : det.hist.length ? det.hist.map((h) => `
        <div class="prod"><div class="prod-nome" style="font-weight:600">${esc(NC[h.campo] || h.campo)}: ${esc(SIT_POP[h.valor_antes] || h.valor_antes || "vazio")} → <b>${esc(SIT_POP[h.valor_depois] || h.valor_depois || "vazio")}</b>
          <span class="nota">${h.em ? new Date(h.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""} · ${esc(h.usuario_nome || (h.usuario_codigo ? "cód. " + h.usuario_codigo : h.origem || ""))}${h.motivo ? " · " + esc(h.motivo) : ""}</span></div></div>`).join("")
        : `<p class="nota">Nenhuma alteração registrada.</p>`}
    </section>`);
}

async function carregarDetalhe(c) {
  try {
    let det;
    if (DEMO) det = { itens: [{ produto: "LOSARTANA POTASSICA 50MG 30 COMP", qtde: 2, subsidiado: 9.18 }], hist: popRevisao(c) ? [{ em: new Date().toISOString(), campo: "situacao", valor_antes: "PENDENTE", valor_depois: "REVISAO", usuario_nome: c.vendedor, motivo: null }] : [] };
    else {
      const { data, error } = await sb.rpc("popular_detalhe", { p_chave: c.chave });
      if (error) throw error;
      det = data || { itens: [], hist: [] };
    }
    if (POP.detalhe?.chave === c.chave) Object.assign(POP.detalhe, { itens: det.itens || [], hist: det.hist || [] });
  } catch (ex) {
    if (POP.detalhe?.chave === c.chave) POP.detalhe.erro = ex?.message || "Não foi possível carregar.";
  }
  if (rotaAtual().startsWith("popular/")) render();
}

async function popEditar(chave, args, okMsg) {
  POP.salvando = true; POP.msg = "Salvando…"; render();
  try {
    if (DEMO) {
      const alvo = [...(POP.lista || []), ...POP.pend].filter((x) => x.chave === chave);
      alvo.forEach((x) => { if (args.p_situacao) x.situacao = args.p_situacao; if (args.p_obs != null) x.obs_manual = args.p_obs || null; });
    } else {
      const { error } = await sb.rpc("popular_editar", { p_chave: chave, p_status: null, p_situacao: null, p_obs: null, p_motivo: null, ...args });
      if (error) throw error;
      await Promise.all([popCarregarResumos(), popCarregarPend(), POP.lista ? carregarListaPopular(false) : null]);
    }
    if (DEMO) { POP.pend = (POP.lista || []).filter(popPendente).sort((a, b) => a.data.localeCompare(b.data)); Object.assign(POP, popResumosDe(POP.lista || [])); }
    POP.msg = okMsg;
    if (POP.detalhe?.chave === chave) { POP.detalhe = null; POP.msgFixa = okMsg; }
  } catch (ex) {
    POP.msg = ex?.message || "Não foi possível salvar.";
  } finally {
    POP.salvando = false;
    render();
    if (POP.msgFixa) { POP.msg = POP.msgFixa; POP.msgFixa = null; render(); }
  }
}

// ---- aviso ao entrar (1x por dia, só com pendência) --------------------------
function popAvisoHTML() {
  if (!POP.aviso) return "";
  const meus = popMeus();
  const porDia = {};
  meus.forEach((c) => { const d = popDias(c) ?? 0; porDia[d] = (porDia[d] || 0) + 1; });
  const dias = Object.keys(porDia).map(Number).sort((a, b) => b - a);
  const venc = meus.filter((c) => (popDias(c) ?? 0) >= DIAS_ESTORNO).length;
  return `
    <div class="pop-fundo" role="presentation" data-acao="pop-aviso-fechar">
      <section class="pop-dialogo" role="dialog" aria-modal="true" aria-labelledby="pop-aviso-tit">
        <span class="pop-sobre">FARMÁCIA POPULAR</span>
        <div class="pop-num"><span>${meus.length}</span><strong id="pop-aviso-tit">atendimento${meus.length > 1 ? "s" : ""} pendente${meus.length > 1 ? "s" : ""}<br>no seu usuário</strong></div>
        <div class="pop-tab-rolagem"><table class="pop-tab"><thead><tr><th>Dias de atraso</th><th>Atendimentos</th></tr></thead><tbody>
          ${dias.map((d) => `<tr><td class="${d >= DIAS_ESTORNO ? "t-vermelho" : d >= DIAS_ESTORNO - 2 ? "t-amarelo" : ""}">${d} dia${d === 1 ? "" : "s"}${d >= DIAS_ESTORNO ? " ⚠" : ""}</td><td>${porDia[d]}</td></tr>`).join("")}
        </tbody></table></div>
        <div class="pop-estorno ${venc ? "pisca" : ""}">⚠ A partir do ${DIAS_ESTORNO}º dia de atraso a venda será ESTORNADA e DESCONTADA EM VALE.${venc ? `<br><span>Você já tem ${venc} atendimento${venc > 1 ? "s" : ""} nessa situação.</span>` : ""}</div>
        <div class="pop-botoes" style="justify-content:flex-end">
          <button type="button" class="pop-bt-depois" data-acao="pop-aviso-fechar">Depois</button>
          <button type="button" class="botao" style="height:44px;font-size:15px;padding:0 20px" data-acao="pop-aviso-ver">Ver pendências</button>
        </div>
      </section>
    </div>`;
}
// Retorno das revisões: o app lembra (neste aparelho) quais atendimentos estavam "Revisão solicitada";
// quando o gestor decide, mostra ao colaborador a decisão e a avaliação escrita pelo gestor.
const chaveRev = () => `popular_revisoes_${estado.perfil?.codigo}`;
function lerRevs() { try { return JSON.parse(localStorage.getItem(chaveRev()) || "{}"); } catch (e) { return {}; } }
function gravarRevs(o) { try { localStorage.setItem(chaveRev(), JSON.stringify(o)); } catch (e) { /* sem armazenamento */ } }
async function popVerificarRetornos() {
  if (!POP.carregado || estado.perfil?.gestor || !POP.pendCarregada || DEMO) return;
  // 1º: pelo banco (vale para qualquer celular): popular_meus_retornos()
  if (!POP.semRetornoBanco) {
    const { data, error, status } = await sb.rpc("popular_meus_retornos");
    if (!error) {
      const lista = Array.isArray(data) ? data : [];
      const vistos = new Set((POP.retornos || []).map((x) => x.chave + x.em));
      const novos = lista.filter((x) => !vistos.has(x.chave + x.em));
      if (novos.length) { POP.retornos = [...(POP.retornos || []), ...novos]; render(); }
      return;
    }
    if (status === 404 || error.code === "PGRST202") POP.semRetornoBanco = true; // função ainda não instalada
    else return;
  }
  // 2º (reserva, enquanto o banco não tiver a função): lembra neste aparelho quais estavam em revisão
  const antes = lerRevs();
  const agora = {};
  POP.pend.filter(popRevisao).forEach((c) => { agora[c.chave] = { coo: c.coo, data: c.data, cliente: c.cliente }; });
  const novos = [];
  for (const k of Object.keys(antes).filter((k) => !agora[k]).slice(0, 10)) {
    const linha = POP.pend.find((c) => c.chave === k);   // ainda pendente = gestor manteve a pendência
    let ult = null;
    try {
      const { data } = await sb.rpc("popular_detalhe", { p_chave: k });
      ult = (data?.hist || []).filter((h) => h.campo === "situacao").sort((a, b) => String(b.em).localeCompare(String(a.em)))[0] || null;
    } catch (e) { /* sem histórico: usa o que a lista tem */ }
    const decisao = ult?.valor_depois || (linha ? linha.situacao : "VALIDADO");
    if (decisao === "PENDENTE" && ult && /cancelad[oa] pelo colaborador/i.test(ult.motivo || "")) continue;
    novos.push({ chave: k, ...antes[k], decisao, texto: (linha && popAvaliadoGestor(linha) ? linha.obs_manual : null) || ult?.motivo || "",
      por: ult?.usuario_nome || linha?.alterado_por || "gestor", em: ult?.em || new Date().toISOString() });
  }
  gravarRevs(agora);
  if (novos.length) { POP.retornos = [...(POP.retornos || []), ...novos]; render(); }
}
// "Entendi": marca no banco como visto (não aparece mais em nenhum celular)
function popRetornosVistos() {
  const r = POP.retornos || [];
  POP.retornos = [];
  if (!r.length || DEMO || POP.semRetornoBanco) return;
  const ate = r.map((x) => x.em).sort().pop();
  sb.rpc("popular_marcar_retornos_vistos", { p_ate: ate }).then(({ error }) => { if (error) console.warn("retornos vistos", error); });
}
function popRetornoHTML() {
  const r = POP.retornos || [];
  if (!r.length || POP.aviso) return "";
  return `
    <div class="pop-fundo" role="presentation" data-acao="pop-retorno-ok">
      <section class="pop-dialogo" role="dialog" aria-modal="true" aria-labelledby="pop-ret-tit">
        <span class="pop-sobre">FARMÁCIA POPULAR</span>
        <strong id="pop-ret-tit" style="font-size:19px;line-height:23px">Retorno do gestor sobre ${r.length > 1 ? `suas ${r.length} revisões` : "sua revisão"}</strong>
        <div class="pop-ret-lista">
          ${r.map((x) => `
            <a class="pop-ret" href="#/popular/${encodeURIComponent(x.chave)}" data-acao="pop-retorno-ok">
              <div class="linha-base"><b>Cupom ${esc(x.coo)} · ${dataBR(x.data)}</b>
                <span class="pill ${x.decisao === "VALIDADO" ? "st-ok" : "dias-vermelho"}">${x.decisao === "VALIDADO" ? "Validado" : "Continua pendente"}</span></div>
              <span class="nota">${esc(x.cliente || "")}</span>
              <span class="pop-ret-txt">${x.texto ? `“${esc(x.texto)}”` : "Sem comentário do gestor."}</span>
              <span class="nota">${esc(nomeCurto(x.por))} · ${new Date(x.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
            </a>`).join("")}
        </div>
        <div class="pop-botoes" style="justify-content:flex-end">
          <button type="button" class="botao" style="height:44px;font-size:15px;padding:0 24px" data-acao="pop-retorno-ok">Entendi</button>
        </div>
      </section>
    </div>`;
}

function popTalvezAviso() {
  if (!POP.carregado || estado.perfil?.gestor || !popMeus().length) return;
  const chave = `popular_aviso_${estado.perfil?.codigo}`;
  const hoje = new Date().toISOString().slice(0, 10);
  let visto = null;
  try { visto = localStorage.getItem(chave); } catch (e) { /* sem armazenamento: mostra */ }
  if (visto === hoje) return;
  try { localStorage.setItem(chave, hoje); } catch (e) { /* ignora */ }
  POP.aviso = true;
}

// ---- demonstração --------------------------------------------------------------
const dia0 = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
function popularExemplo() {
  const hoje = new Date();
  const dia = (n) => new Date(hoje.getTime() - n * 86400000).toISOString().slice(0, 10);
  const gestor = new URLSearchParams(location.search).has("gestor");
  const nomes = ["Vendedor Exemplo", "Vendedor A", "Vendedor B", "Vendedor C"];
  const L = [];
  const add = (cod0, n, status, extra = {}) => { const cod = gestor && cod0 === 0 ? 4 : cod0; L.push({
    chave: `V:1-${9000 + L.length}`, origem: "VENDA", filial: 1, loja: "Matriz", coo: 327400 + L.length * 13, data: dia(n),
    autms: String(88120000 + L.length * 7), cod_vendedor: cod, vendedor: nomes[cod] || "Vendedor", cliente: ["JOSÉ A. PEREIRA", "ANA C. LIMA", "PEDRO H. SANTOS", "LUCIA M. ROCHA", "MARIA DAS GRAÇAS", "JOÃO B. SOUZA"][L.length % 6],
    cpf: "123.456.789-0" + (L.length % 10), telefone: "38999" + String(100000 + L.length * 37).slice(0, 6), subsidiado: 9.18 + L.length,
    status, situacao: status === "CORRETO" ? null : "PENDENTE", dias_em_aberto: status === "CORRETO" ? null : n,
    obs_ia: { INCORRETO: "Receita com data fora da validade", VERIFICAR: "CPF da receita diferente do beneficiário" }[status] || null,
    receita: status !== "INCORRETO", doc_benef: true, cupom_vinc: true, lote: 30, ...extra, vendedor: nomes[cod0] || "Vendedor" }); };
  add(0, 6, "INCORRETO", { situacao: "PENDENTE", obs_manual: "Receita sem assinatura do médico. Pegue nova receita com o cliente e relance.", alterado_por: "GESTOR EXEMPLO", obs_ia: "Receita sem assinatura" });
  add(0, 7, "INCORRETO"); add(0, 5, "NÃO LANÇADO"); add(0, 3, "VERIFICAR"); add(0, 1, "INCORRETO", { situacao: "REVISAO", obs_manual: "Receita conferida, está dentro do prazo." });
  for (let i = 0; i < 10; i++) add(0, 2 + i, "CORRETO");
  add(0, 4, "CORRETO", { duplicado: true, qtd_auditorias: 2 });
  add(1, 8, "INCORRETO"); add(1, 2, "VERIFICAR", { situacao: "REVISAO", obs_manual: "CPF conferido com o documento do paciente." });
  add(2, 6, "NÃO LANÇADO", { vendedor_generico: true, vendedor_venda: "POPULAR MATRIZ" });
  for (let i = 0; i < 6; i++) add(1 + (i % 3), 1 + i, "CORRETO");
  return gestor ? L : L.filter((c) => c.cod_vendedor === 0);
}

// ---------------------------------------------------------------------------
// Telas de entrada
// ---------------------------------------------------------------------------
function telaLogin(erro = "") {
  return `
    <div class="entrada">
      <div class="logo">
        <img class="logo-img" src="icones/logo-completa.png" alt="Drogaria Popular Farmanutri" width="220" height="224">
        <p>Minhas Metas</p>
      </div>
      <form class="cartao" id="form-login" novalidate>
        ${erro ? `<div class="erro" role="alert">${esc(erro)}</div>` : ""}
        <div class="campo"><label for="codigo">Código do Automatiza</label>
          <input id="codigo" name="codigo" inputmode="numeric" autocomplete="username" required placeholder="Ex.: 97"></div>
        <div class="campo"><label for="senha">Senha do app</label>
          <input id="senha" name="senha" type="password" autocomplete="current-password" required placeholder="A senha que você criou no app"></div>
        <button class="botao" type="submit">Entrar</button>
        <a class="link" href="#/primeiro-acesso">Primeiro acesso? Crie sua senha</a>
      </form>
      <p class="rodape-entrada">Esqueceu a senha? Fale com o seu supervisor.</p>
    </div>`;
}

function telaPrimeiroAcesso(erro = "") {
  return `
    <div class="entrada simples">
      <a class="voltar" href="#/login">${I.voltar}Voltar</a>
      <div style="display:flex;flex-direction:column;gap:4px">
        <h1 style="margin:0;font-size:28px;line-height:32px;font-weight:800">Primeiro acesso</h1>
        <p style="margin:0;font-size:15px;line-height:20px;font-weight:500;color:var(--cinza)">Confirme quem você é e crie a senha do app. Ela é só do app, não muda nada no Automatiza.</p>
      </div>
      <form class="cartao" id="form-primeiro" novalidate>
        ${erro ? `<div class="erro" role="alert">${esc(erro)}</div>` : ""}
        <div class="campo"><label for="pa-codigo">Código do Automatiza</label>
          <input id="pa-codigo" name="codigo" inputmode="numeric" autocomplete="username" required placeholder="Ex.: 97"></div>
        <div class="campo"><label for="pa-cpf">CPF</label>
          <input id="pa-cpf" name="cpf" inputmode="numeric" required placeholder="000.000.000-00">
          <span class="nota" style="font-size:13px">Precisa ser o mesmo do seu cadastro no Automatiza.</span></div>
        <div class="divisor"></div>
        <div class="campo"><label for="pa-senha">Crie sua senha</label>
          <input id="pa-senha" name="senha" type="password" autocomplete="new-password" required minlength="6" placeholder="Mínimo de 6 caracteres"></div>
        <div class="campo"><label for="pa-senha2">Repita a senha</label>
          <input id="pa-senha2" name="senha2" type="password" autocomplete="new-password" required></div>
        <button class="botao" type="submit">Criar senha e entrar</button>
      </form>
      <div style="display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:18px;color:var(--cinza);font-weight:600">
        ${I.cadeado}<span>O acesso vale enquanto o seu cadastro estiver ativo no Automatiza.</span>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Navegação
// ---------------------------------------------------------------------------
// ESCALA PUBLICADA: cada colaborador vê a sua escala, a escala completa das
// lojas e confirma "Estou ciente". Não há troca entre colaboradores:
// o gestor importa (CSV), publica, ajusta dias e acompanha a ciência.
// ---------------------------------------------------------------------------
const ESC_LOJAS = { 1: "Matriz", 3: "Maracanã", 4: "Interlagos", 6: "UPA" };
const escNomeLoja = (l) => ESC_LOJAS[l] || (l != null && l !== "" ? `Loja ${l}` : "—");
const ESC = {
  carregado: false, falta: false, meses: [], minha: [], ciencia: [], mes: null,
  vista: "minha", lojaSel: null, mesLoja: null, semana: 0, lojaDados: {}, carregandoLoja: false,
  msg: null, salvando: false,
  g: { sub: "publicada", mes: null, rascunho: null, publicado: null, ciencias: null, imp: null, editar: null, carregando: false },
};
const escHoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const escISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const escMesDe = (iso) => String(iso).slice(0, 7) + "-01";
const escFimMes = (mes) => { const d = new Date(mes + "T12:00"); return escISO(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)); };
const escSomaMes = (mes, n) => { const d = new Date(mes + "T12:00"); return escISO(new Date(d.getFullYear(), d.getMonth() + n, 1, 12)); };
const escNomeMes = (mes) => { const d = new Date(String(mes).slice(0, 10) + "T12:00"); return `${MESES[d.getMonth()]}/${d.getFullYear()}`; };
const escDiaSem = (iso) => DIAS_CURTOS[new Date(iso + "T12:00").getDay()];
const escDM = (iso) => `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}`;
const escH = (t) => (t ? String(t).slice(0, 5) : "");
const escMin = (t) => { if (!t) return null; const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const escHoras = (r) => {
  if (r.tipo !== "TRABALHO" || !r.entrada || !r.saida) return 0;
  const alm = r.almoco_ini && r.almoco_fim ? escMin(r.almoco_fim) - escMin(r.almoco_ini) : 0;
  return (escMin(r.saida) - escMin(r.entrada) - alm) / 60;
};
const escFmtH = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
const escFolga = (r) => r.tipo === "FOLGA" || r.tipo === "FOLGA_DOMINGO";
const escFuncao = (f) => ({ FARMACEUTICO: "farmacêutico(a)", CAIXA: "caixa", ESTAGIARIO: "estagiário(a)", FOLGUISTA: "folguista", BALCONISTA: "balconista" })[String(f || "").toUpperCase()] || String(f || "").toLowerCase();
const escTurnoTxt = (r) => escFolga(r) ? (r.tipo === "FOLGA_DOMINGO" ? "Folga (domingo)" : "Folga")
  : `${escNomeLoja(r.loja)} · ${escH(r.entrada)}–${escH(r.saida)}${r.almoco_ini ? ` · almoço ${escH(r.almoco_ini)}–${escH(r.almoco_fim)}` : ""}`;
const escEu = () => estado.perfil?.codigo;

// ---- acesso ao banco (ou à demonstração) ----------------------------------
async function escRpc(fn, args = {}) {
  if (DEMO) return escDemoRpc(fn, args);
  const r = await sb.rpc(fn, args);
  if (r.error) {
    const e = new Error(r.error.message || "Não foi possível concluir.");
    e.falta = r.status === 404 || r.error.code === "PGRST202" || r.error.code === "42883";
    throw e;
  }
  return r.data;
}

async function carregarEscala() {
  try {
    const hoje = escHoje(), de = escMesDe(hoje), ate = escFimMes(escSomaMes(escMesDe(hoje), 1));
    const [meses, minha, ciencia] = await Promise.all([
      escRpc("escala_meses_publicados"), escRpc("escala_periodo", { p_de: de, p_ate: ate, p_loja: null, p_cod: escEu() }),
      escRpc("escala_ciencia_pendente")]);
    Object.assign(ESC, { carregado: true, falta: false, meses: meses || [], minha: minha || [], ciencia: ciencia || [] });
  } catch (ex) {
    ESC.carregado = false; ESC.falta = !!ex.falta;
    console.info("Escala indisponível:", ex?.message || ex);
  }
}

const escMinhaDo = (iso) => ESC.minha.find((r) => r.data === iso) || null;

// ---- cartão no Meu Mês ------------------------------------------------------
function escCartaoMes() {
  if (!ESC.carregado || VER != null || estado.anterior) return "";
  const hoje = escMinhaDo(escHoje());
  const cie = ESC.ciencia.length;
  if (!ESC.minha.length) return "";
  const destaque = cie;
  return `
    <a class="cartao esc-cartao ${destaque ? "destaque" : ""}" href="#/escala">
      <span class="esc-cartao-ic">${I.calendario}</span>
      <span class="esc-cartao-txt">
        <strong>${cie ? `Escala de ${esc(escNomeMes(ESC.ciencia[0].mes))} ${ESC.ciencia[0].ciente_em ? "alterada" : "publicada"}: confirme que viu` : "Minha escala"}</strong>
        <span>${hoje ? `Hoje: ${esc(escTurnoTxt(hoje))}` : "Sem escala para hoje"}</span>
      </span>
      <span aria-hidden="true">${I.seta}</span>
    </a>`;
}

// ---- tela #/escala ------------------------------------------------------------
function telaEscala() {
  const gestor = !!estado.perfil?.gestor;
  if (!ESC.carregado) {
    return moldura("escala", "Escala", "", `<section class="cartao"><p style="margin:0;font-weight:600">${ESC.falta ? "A escala ainda não foi ligada a este app." : "Carregando a escala…"}</p></section>`);
  }
  if (ESC.vista === "loja") return escTelaLoja();
  const meses = [...new Set(ESC.minha.map((r) => escMesDe(r.data)))].sort();
  const mes = meses.includes(ESC.mes) ? ESC.mes : meses[0] || escMesDe(escHoje());
  const dias = ESC.minha.filter((r) => escMesDe(r.data) === mes).sort((a, b) => a.data.localeCompare(b.data));
  const hoje = escHoje();
  const horas = dias.reduce((s, r) => s + escHoras(r), 0);
  const folgas = dias.filter(escFolga).length, domFolga = dias.filter((r) => escFolga(r) && new Date(r.data + "T12:00").getDay() === 0).length;
  const pendCie = ESC.ciencia.find((c) => c.mes === mes) || ESC.ciencia[0];
  const linha = (r) => {
    const passado = r.data < hoje, ehHoje = r.data === hoje, dom = new Date(r.data + "T12:00").getDay() === 0;
    return `
      <div class="esc-dia ${escFolga(r) ? "folga" : ""} ${passado ? "passado" : ""} ${ehHoje ? "hoje" : ""} ${dom ? "dom" : ""}">
        <div class="esc-dia-data"><b>${esc(escDiaSem(r.data))}</b><span>${escDM(r.data)}</span></div>
        <div class="esc-dia-info">
          ${escFolga(r) ? `<strong>${r.tipo === "FOLGA_DOMINGO" || dom ? "Folga de domingo" : "Folga"}</strong>`
            : `<strong>${esc(escH(r.entrada))} às ${esc(escH(r.saida))} <span class="nota">· ${esc(escNomeLoja(r.loja))}</span></strong>
               <span class="nota">${r.almoco_ini ? `Almoço ${esc(escH(r.almoco_ini))}–${esc(escH(r.almoco_fim))} · ` : ""}${escFmtH(escHoras(r))}</span>`}
          ${r.origem === "gestor" ? `<span class="pill st-rev">ajustado pelo gestor</span>` : r.obs ? `<span class="nota">${esc(r.obs)}</span>` : ""}
        </div>
      </div>`;
  };
  return moldura("escala", "Minha escala", esc(String(estado.perfil?.nome || "").split(" ")[0]), `
    ${ESC.msg ? `<div class="esc-msg">${esc(ESC.msg)}</div>` : ""}
    ${pendCie ? `
      <section class="cartao esc-ciente">
        <strong>${pendCie.ciente_em ? "Sua escala foi alterada" : "Escala publicada"}: ${esc(escNomeMes(pendCie.mes))}</strong>
        <span class="nota">${pendCie.ciente_em ? `Houve mudança em ${hora(pendCie.alterado_em) ? new Date(pendCie.alterado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""} (ajuste do gestor).` : "Confira os seus dias e horários abaixo."} Ao confirmar, fica registrado que você viu a escala.</span>
        <button type="button" class="botao esc-bt-ciente" data-esc-ciente="${pendCie.mes}" ${ESC.salvando ? "disabled" : ""}>Estou ciente</button>
      </section>` : ""}
    ${meses.length > 1 ? `<div class="segmentos" role="group" aria-label="Mês">${meses.map((m) => `<button type="button" data-esc-mes="${m}" aria-pressed="${m === mes}">${esc(escNomeMes(m))}</button>`).join("")}</div>` : ""}
    ${dias.length ? `
      <section class="cartao">
        <div class="linha-base"><h2>${esc(escNomeMes(mes))}</h2><span class="nota">${escFmtH(horas)} · ${folgas} folga${folgas === 1 ? "" : "s"} · ${domFolga} domingo${domFolga === 1 ? "" : "s"} de folga</span></div>
        ${(() => { const pass = dias.filter((r) => r.data < hoje).length;
          const vis = ESC.verPassados ? dias : dias.filter((r) => r.data >= hoje);
          return `${pass ? `<button type="button" class="link" data-esc-passados>${ESC.verPassados ? "Esconder dias que já passaram" : `Ver ${pass} dia${pass > 1 ? "s" : ""} que já passaram`}</button>` : ""}
            <div class="esc-lista">${(vis.length ? vis : dias).map(linha).join("")}</div>`; })()}
      </section>` : `<section class="cartao"><p style="margin:0;font-weight:600">A escala de ${esc(escNomeMes(mes))} ainda não foi publicada.</p></section>`}
    <button type="button" class="botao-sec" data-esc-ver-loja>Ver escala completa da loja</button>
    ${gestor ? `<a class="botao-sec esc-link-gestao" href="#/gestao" data-esc-ir-gestao>Gestão da escala (importar, publicar e ciência)</a>` : ""}`);
}

// ---- escala completa da loja (qualquer colaborador) -----------------------
function escTelaLoja() {
  const loja = ESC.lojaSel ?? (escMinhaDo(escHoje())?.loja || ESC.minha.find((r) => r.loja)?.loja || 1);
  const mes = ESC.mesLoja || ESC.mes || escMesDe(escHoje());
  const chave = `${loja}|${mes}`;
  if (!ESC.lojaDados[chave] && !ESC.carregandoLoja) escCarregarLoja(loja, mes);
  const L = ESC.lojaDados[chave];
  const mesesPub = [...new Set([...ESC.meses.map((p) => String(p.mes).slice(0, 10)), mes])].sort();
  return moldura("escala", `Escala · ${esc(escNomeLoja(loja))}`, esc(escNomeMes(mes)), `
    <button type="button" class="esc-voltar" data-esc-vista="minha">${I.voltar}<span>Voltar para a minha escala</span></button>
    <div class="pop-chips" role="group" aria-label="Loja">${Object.keys(ESC_LOJAS).map((l) => `<button type="button" data-esc-loja="${l}" aria-pressed="${Number(l) === Number(loja)}">${esc(ESC_LOJAS[l])}</button>`).join("")}</div>
    ${mesesPub.length > 1 ? `<div class="segmentos" role="group" aria-label="Mês">${mesesPub.map((m) => `<button type="button" data-esc-mes-loja="${m}" aria-pressed="${m === mes}">${esc(escNomeMes(m))}</button>`).join("")}</div>` : ""}
    ${!L ? `<section class="cartao"><p style="margin:0;font-weight:600">Carregando…</p></section>`
      : !L.length ? `<section class="cartao"><p style="margin:0;font-weight:600">Escala de ${esc(escNomeMes(mes))} ainda não publicada para esta loja.</p></section>`
      : escGrade(L, mes, { destacar: escEu() })}`);
}

// grade por dia, separada por semana (usada pelo colaborador e pelo gestor)
function escGrade(L, mes, { destacar = null, editar = false } = {}) {
  setTimeout(() => document.querySelectorAll(".esc-semanas [aria-pressed=true]").forEach((b) => { const c = b.parentElement; c.scrollLeft = b.offsetLeft - (c.clientWidth - b.offsetWidth) / 2; }), 0);
  const porDia = {};
  L.forEach((r) => { (porDia[r.data] = porDia[r.data] || []).push(r); });
  const dias = Object.keys(porDia).sort();
  const semanas = [];
  dias.forEach((d) => {
    const dt = new Date(d + "T12:00"), seg = new Date(dt); seg.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    const k = escISO(seg);
    let s = semanas.find((x) => x.k === k);
    if (!s) semanas.push((s = { k, dias: [] }));
    s.dias.push(d);
  });
  const iS = Math.min(ESC.semana, Math.max(semanas.length - 1, 0));
  const sem = semanas[iS] || { dias: [] };
  const pessoa = (r) => `<span class="pessoa-escala${String(r.funcao).toUpperCase() === "FARMACEUTICO" ? " farm" : ""}${String(r.funcao).toUpperCase() === "FOLGUISTA" ? " folg" : ""}${r.cod === destacar ? " eu" : ""}" ${editar ? `data-esc-editar="${r.data}|${r.cod}" role="button" tabindex="0"` : ""}>${esc(nomeCurto(r.nome))}${["CAIXA", "ESTAGIARIO"].includes(String(r.funcao).toUpperCase()) ? ` <small>${esc(escFuncao(r.funcao))}</small>` : String(r.funcao).toUpperCase() === "FARMACEUTICO" ? " <small>farm.</small>" : ""}</span>`;
  return `
    <div class="segmentos esc-semanas" role="group" aria-label="Semana">${semanas.map((s, i) => `<button type="button" data-esc-semana="${i}" aria-pressed="${i === iS}">${escDM(s.dias[0])}–${escDM(s.dias[s.dias.length - 1])}</button>`).join("")}</div>
    <section class="cartao">
      ${sem.dias.map((d) => {
        const rs = porDia[d];
        const trab = rs.filter((r) => r.tipo === "TRABALHO").sort((a, b) => String(a.entrada).localeCompare(String(b.entrada)) || String(a.nome).localeCompare(String(b.nome)));
        const turnos = {};
        trab.forEach((r) => { const k = `${escH(r.entrada)}–${escH(r.saida)}`; (turnos[k] = turnos[k] || []).push(r); });
        const folg = rs.filter(escFolga);
        const semBalcao = trab.length && !trab.some((r) => !["CAIXA", "ESTAGIARIO"].includes(String(r.funcao).toUpperCase()));
        return `
          <div class="dia-escala${new Date(d + "T12:00").getDay() === 0 ? " domingo" : ""}${d === escHoje() ? " hoje" : ""}">
            <div class="dia-escala-topo"><strong>${esc(escDiaSem(d))} ${escDM(d)}</strong>${d === escHoje() ? ' <span class="selo">hoje</span>' : ""}${!trab.length ? ' <span class="rotulo">loja fechada</span>' : ""}${semBalcao && editar ? ' <span class="falta-escala">só caixa: falta balcão</span>' : ""}</div>
            ${Object.entries(turnos).map(([k, ps]) => `
              <div class="turno-escala">
                <div class="turno-escala-rot"><span>${esc(k)}</span>${ps[0].almoco_ini ? `<span class="rotulo">almoço a partir de ${esc(escH(ps[0].almoco_ini))}</span>` : ""}</div>
                <div class="turno-escala-pessoas">${ps.map(pessoa).join("")}</div>
              </div>`).join("")}
            ${folg.length ? `<div class="esc-folgas"><span class="rotulo">Folga:</span> ${folg.map(pessoa).join("")}</div>` : ""}
          </div>`;
      }).join("")}
      <p class="nota" style="margin:0">${destacar ? "Seu nome aparece destacado." : ""}${editar ? " Toque num nome para ajustar o dia." : ""}</p>
    </section>`;
}

async function escCarregarLoja(loja, mes) {
  ESC.carregandoLoja = true;
  try {
    ESC.lojaDados[`${loja}|${mes}`] = await escRpc("escala_periodo", { p_de: mes, p_ate: escFimMes(mes), p_loja: Number(loja), p_cod: null }) || [];
  } catch (ex) { ESC.lojaDados[`${loja}|${mes}`] = []; ESC.msg = ex.message; }
  finally { ESC.carregandoLoja = false; render(); }
}

// ---- gestão (Gestão › Escala) ------------------------------------------------
async function escCarregarGestor(renderizar = true) {
  const g = ESC.g;
  g.mes = g.mes || escMesDe(escHoje());
  g.carregando = true;
  try {
    const [rasc, pub, cie] = await Promise.all([
      escRpc("escala_rascunho_mes", { p_mes: g.mes }),
      escRpc("escala_periodo", { p_de: g.mes, p_ate: escFimMes(g.mes), p_loja: null, p_cod: null }),
      escRpc("escala_ciencias", { p_mes: g.mes })]);
    Object.assign(g, { rascunho: rasc || [], publicado: pub || [], ciencias: cie || [], erro: null });
  } catch (ex) { g.erro = ex.falta ? "falta" : ex.message; }
  g.carregando = false;
  if (renderizar) render();
}

function gestaoEscalaPublicada(g0) {
  const g = ESC.g;
  if (!g.publicado && !g.carregando && !g.erro) { if ((g.mes || escMesDe(escHoje())) === escMesDe(escHoje())) ESC.semana = escSemanaDeHoje(); escCarregarGestor(); }
  if (g.erro === "falta" || ESC.falta) return `<section class="cartao"><p style="margin:0;font-weight:600">Para publicar a escala no app, aplique antes o arquivo escala_patch.sql no Supabase.</p></section>`;
  const mes = g.mes || escMesDe(escHoje());
  const pubInfo = ESC.meses.find((p) => String(p.mes).slice(0, 10) === mes);
  const lojaG = g.loja ?? 1;
  const L = (g.publicado || []).filter((r) => Number(r.loja) === Number(lojaG));
  const cie = g.ciencias || [], cieOk = cie.filter((c) => c.em_dia).length;
  const imp = g.imp;
  return `
    <div class="segmentos" role="group" aria-label="Mês">${[escSomaMes(escMesDe(escHoje()), -1), escMesDe(escHoje()), escSomaMes(escMesDe(escHoje()), 1)].map((m) => `<button type="button" data-escg-mes="${m}" aria-pressed="${m === mes}">${esc(escNomeMes(m))}</button>`).join("")}</div>
    ${ESC.msg ? `<div class="esc-msg">${esc(ESC.msg)}</div>` : ""}
    <section class="cartao">
      <div class="linha-base"><h2>${esc(escNomeMes(mes))}</h2>${pubInfo ? `<span class="pill st-ok">Publicada · versão ${pubInfo.versao}</span>` : `<span class="pill st-neutro">Não publicada</span>`}</div>
      ${pubInfo ? `<p class="nota" style="margin:0">Publicada em ${new Date(pubInfo.publicado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} por ${esc(pubInfo.publicado_por || "gestor")}.</p>` : ""}
      ${g.rascunho?.length && !imp ? `<p class="nota" style="margin:0">Há ${g.rascunho.length} linhas importadas aguardando publicação.</p>` : ""}
      <label class="esc-arquivo"><input type="file" id="esc-arquivo" accept=".csv,text/csv"><span>${I.calendario} Importar escala (CSV)</span></label>
      <p class="nota" style="margin:0">Colunas: data; codigo_automatiza; nome; funcao; loja; tipo (TRABALHO, FOLGA, FOLGA_DOMINGO); entrada; almoco_inicio; almoco_fim; saida; observacao.</p>
    </section>
    ${imp ? escPreviaImportacao(imp, mes) : ""}
    ${cie.length ? `
      <section class="cartao">
        <div class="linha-base"><h2>Estou ciente</h2><span class="nota">${cieOk} de ${cie.length} confirmaram a versão atual</span></div>
        ${cie.some((c) => !c.em_dia) ? `<span class="rotulo">Faltam confirmar</span><div class="turno-escala-pessoas">${cie.filter((c) => !c.em_dia).map((c) => `<span class="pessoa-escala esc-pend">${esc(nomeCurto(c.nome))}${c.ciente_em ? " <small>escala mudou</small>" : ""}</span>`).join("")}</div>` : `<strong>Todos confirmaram.</strong>`}
        ${cie.some((c) => c.em_dia) ? `<span class="rotulo">Já confirmaram</span><div class="turno-escala-pessoas">${cie.filter((c) => c.em_dia).map((c) => `<span class="pessoa-escala esc-okc" title="${esc(new Date(c.ciente_em).toLocaleString("pt-BR"))}">${esc(nomeCurto(c.nome))} <small>${new Date(c.ciente_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</small></span>`).join("")}</div>` : ""}
      </section>` : ""}
    ${(g.publicado || []).length ? `
      <div class="pop-chips" role="group" aria-label="Loja">${Object.keys(ESC_LOJAS).map((l) => `<button type="button" data-escg-loja="${l}" aria-pressed="${Number(l) === Number(lojaG)}">${esc(ESC_LOJAS[l])}</button>`).join("")}</div>
      ${L.length ? escGrade(L, mes, { editar: true }) : `<section class="cartao"><p style="margin:0">Nada publicado para esta loja.</p></section>`}` : ""}
    ${g.editar ? escFormEditar(g.editar) : ""}`;
}

function escFormEditar(r) {
  const op = (v, rot) => `<option value="${v}" ${r.tipo === v ? "selected" : ""}>${rot}</option>`;
  return `
    <div class="pop-fundo" role="presentation" data-escg-fechar>
      <section class="pop-dialogo" role="dialog" aria-modal="true" aria-labelledby="esc-ed-tit">
        <span class="pop-sobre">AJUSTAR ESCALA</span>
        <strong id="esc-ed-tit">${esc(r.nome)} · ${esc(escDiaSem(r.data))} ${escDM(r.data)}</strong>
        <label class="pop-sel">Dia<select id="esc-ed-tipo">${op("TRABALHO", "Trabalho")}${op("FOLGA", "Folga")}${op("FOLGA_DOMINGO", "Folga de domingo")}</select></label>
        <label class="pop-sel">Loja<select id="esc-ed-loja">${Object.keys(ESC_LOJAS).map((l) => `<option value="${l}" ${Number(l) === Number(r.loja) ? "selected" : ""}>${esc(ESC_LOJAS[l])}</option>`).join("")}</select></label>
        <div class="esc-horas">
          <label class="pop-sel">Entrada<input type="time" id="esc-ed-ent" value="${esc(escH(r.entrada))}"></label>
          <label class="pop-sel">Almoço<input type="time" id="esc-ed-ai" value="${esc(escH(r.almoco_ini))}"></label>
          <label class="pop-sel">Volta<input type="time" id="esc-ed-af" value="${esc(escH(r.almoco_fim))}"></label>
          <label class="pop-sel">Saída<input type="time" id="esc-ed-sai" value="${esc(escH(r.saida))}"></label>
        </div>
        <label class="pop-label">Observação<textarea id="esc-ed-obs" rows="2" maxlength="200">${esc(r.obs || "")}</textarea></label>
        <p class="nota" style="margin:0">O colaborador vai ver a mudança e precisará confirmar “Estou ciente” de novo.</p>
        <div class="pop-botoes" style="justify-content:flex-end">
          <button type="button" class="pop-bt-depois" data-escg-fechar>Cancelar</button>
          <button type="button" class="botao" style="height:44px;font-size:15px;padding:0 20px" data-escg-salvar-dia ${ESC.salvando ? "disabled" : ""}>Salvar</button>
        </div>
      </section>
    </div>`;
}

// ---- importação do CSV ----------------------------------------------------
function escLerCsv(texto) {
  const linhas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) return { erro: "Arquivo vazio." };
  const sep = (linhas[0].match(/;/g) || []).length >= (linhas[0].match(/,/g) || []).length ? ";" : ",";
  const partir = (l) => { const out = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
  const norm = (s) => semAcento(s).replace(/[^a-z0-9]/g, "");
  const cab = partir(linhas[0]).map(norm);
  const idx = (...nomes) => cab.findIndex((c) => nomes.includes(c));
  const col = { data: idx("data", "dia"), cod: idx("codigoautomatiza", "codigo", "cod"), nome: idx("nome", "colaborador"), funcao: idx("funcao", "cargo"),
    loja: idx("loja", "filial"), tipo: idx("tipo"), entrada: idx("entrada"), ai: idx("almocoinicio", "almocoini", "inicioalmoco"),
    af: idx("almocofim", "fimalmoco", "voltaalmoco"), saida: idx("saida"), obs: idx("observacao", "obs") };
  const faltam = ["data", "cod", "tipo"].filter((k) => col[k] < 0);
  if (faltam.length) return { erro: `Faltam as colunas: ${faltam.join(", ")}.` };
  const hora = (v) => { const m = String(v || "").match(/^(\d{1,2})[:h](\d{2})/); return m ? `${m[1].padStart(2, "0")}:${m[2]}` : ""; };
  const dataISO = (v) => { const s = String(v || ""); let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ""; };
  const tipoN = (v) => { const t = semAcento(v).toUpperCase().replace(/\s+/g, "_"); return t.startsWith("FOLGA_DOM") || t === "FD" ? "FOLGA_DOMINGO" : t.startsWith("FOLGA") || t === "F" ? "FOLGA" : t.startsWith("TRAB") || t === "T" ? "TRABALHO" : t; };
  const regs = linhas.slice(1).map((l, i) => {
    const c = partir(l), v = (k) => (col[k] >= 0 ? c[col[k]] : "");
    return { _linha: i + 2, data: dataISO(v("data")), cod: Number(String(v("cod")).replace(/\D/g, "")) || null, nome: v("nome"), funcao: semAcento(v("funcao")).toUpperCase(),
      loja: Number(String(v("loja")).replace(/\D/g, "")) || null, tipo: tipoN(v("tipo")), entrada: hora(v("entrada")), almoco_ini: hora(v("ai")), almoco_fim: hora(v("af")), saida: hora(v("saida")), obs: v("obs") };
  });
  return { regs };
}

function escValidar(regs, mes) {
  const grupos = new Map(), avisos = [], fim = escFimMes(mes);
  const erro = (r, msg) => { const k = `${r.nome || (r.cod ? "cód. " + r.cod : "sem nome")}: ${msg}`; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r._linha); };
  const vistos = new Set();
  regs.forEach((r) => {
    if (!r.data) erro(r, "data inválida");
    else if (r.data < mes || r.data > fim) erro(r, `data fora de ${escNomeMes(mes)}`);
    if (!r.cod) erro(r, "falta o código do Automatiza");
    if (!["TRABALHO", "FOLGA", "FOLGA_DOMINGO"].includes(r.tipo)) erro(r, `tipo “${r.tipo}” inválido`);
    if (r.tipo === "TRABALHO" && (!r.entrada || !r.saida || !r.loja)) erro(r, "dia de trabalho sem loja, entrada ou saída");
    if (r.tipo === "TRABALHO" && r.entrada && r.saida && escMin(r.saida) <= escMin(r.entrada)) erro(r, "saída antes da entrada");
    const k = `${r.data}|${r.cod}`;
    if (vistos.has(k)) erro(r, "aparece duas vezes no mesmo dia");
    vistos.add(k);
  });
  const linhasTxt = (ls) => ls.length > 6 ? `linhas ${ls.slice(0, 5).join(", ")}… (${ls.length} no total)` : `linha${ls.length > 1 ? "s" : ""} ${ls.join(", ")}`;
  const erros = [...grupos.entries()].map(([k, ls]) => `${k} (${linhasTxt(ls)}).`);
  // horas por semana e domingos de folga
  const sem = {};
  regs.forEach((r) => {
    if (!r.data) return;
    const d = new Date(r.data + "T12:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const k = `${r.cod}|${escISO(d)}`;
    sem[k] = sem[k] || { nome: r.nome || r.cod, ini: escISO(d), h: 0 };
    sem[k].h += escHoras(r);
  });
  Object.values(sem).forEach((s) => {
    if (s.h > 44.01) erros.push(`${s.nome}: ${escFmtH(s.h)} na semana de ${escDM(s.ini)} (acima de 44 horas).`);
    else if (s.h > 42.01) avisos.push(`${s.nome}: ${escFmtH(s.h)} na semana de ${escDM(s.ini)} (acima de 42 horas).`);
  });
  const pessoas = [...new Set(regs.map((r) => r.cod))];
  pessoas.forEach((c) => {
    const rs = regs.filter((r) => r.cod === c), domingos = rs.filter((r) => r.data && new Date(r.data + "T12:00").getDay() === 0);
    if (domingos.length && !domingos.some(escFolga)) avisos.push(`${rs[0].nome || c}: nenhum domingo de folga no mês.`);
  });
  // turno só com caixa
  const porDiaLoja = {};
  regs.filter((r) => r.tipo === "TRABALHO").forEach((r) => { const k = `${r.data}|${r.loja}`; (porDiaLoja[k] = porDiaLoja[k] || []).push(r); });
  Object.entries(porDiaLoja).forEach(([k, rs]) => {
    if (!rs.some((r) => !["CAIXA", "ESTAGIARIO"].includes(r.funcao))) { const [d, l] = k.split("|"); avisos.push(`${escNomeLoja(Number(l))} ${escDM(d)}: só caixa/estagiário escalado.`); }
  });
  return { erros, avisos, pessoas: pessoas.length };
}

function escPreviaImportacao(imp, mes) {
  if (imp.erro) return `<section class="cartao esc-erro"><strong>Não foi possível ler o arquivo</strong><span>${esc(imp.erro)}</span></section>`;
  const v = imp.val;
  const lojaP = imp.loja ?? 1;
  const L = imp.regs.filter((r) => Number(r.loja) === Number(lojaP));
  return `
    <section class="cartao ${v.erros.length ? "esc-erro" : "esc-ok"}">
      <h2>Prévia da importação: ${esc(imp.nomeArquivo)}</h2>
      <span class="nota">${imp.regs.length} linhas · ${v.pessoas} colaboradores · ${esc(escNomeMes(mes))}</span>
      ${v.erros.length ? `<strong>${v.erros.length} erro${v.erros.length > 1 ? "s" : ""} (corrija o arquivo e importe de novo):</strong><ul class="lista-alertas">${v.erros.slice(0, 15).map((e) => `<li>${esc(e)}</li>`).join("")}${v.erros.length > 15 ? `<li>… e mais ${v.erros.length - 15}</li>` : ""}</ul>` : ""}
      ${v.avisos.length ? `<strong>${v.avisos.length} aviso${v.avisos.length > 1 ? "s" : ""} (pode publicar mesmo assim):</strong><ul class="lista-alertas">${v.avisos.slice(0, 12).map((e) => `<li>${esc(e)}</li>`).join("")}${v.avisos.length > 12 ? `<li>… e mais ${v.avisos.length - 12}</li>` : ""}</ul>` : ""}
      ${!v.erros.length && !v.avisos.length ? `<strong>Tudo certo: nenhum problema encontrado.</strong>` : ""}
      <div class="esc-botoes">
        <button type="button" class="botao-sec" data-escg-descartar>Descartar</button>
        <button type="button" class="botao" data-escg-publicar ${v.erros.length || ESC.salvando ? "disabled" : ""}>Publicar</button>
      </div>
      <p class="nota" style="margin:0">Ao publicar, ${ESC.meses.some((p) => String(p.mes).slice(0, 10) === mes) ? "a escala atual do mês é substituída e " : ""}cada colaborador precisará confirmar “Estou ciente”.</p>
    </section>
    <div class="pop-chips" role="group" aria-label="Loja">${Object.keys(ESC_LOJAS).map((l) => `<button type="button" data-escg-imp-loja="${l}" aria-pressed="${Number(l) === Number(lojaP)}">${esc(ESC_LOJAS[l])}</button>`).join("")}</div>
    ${L.length ? escGrade(L, mes) : ""}`;
}

// ---- cliques e campos ------------------------------------------------------
async function escSalvar(acao, ok) {
  ESC.salvando = true; ESC.msg = null; render();
  try { await acao(); ESC.msg = ok; await carregarEscala(); }
  catch (ex) { ESC.msg = ex.message || "Não foi possível concluir."; }
  finally { ESC.salvando = false; render(); }
}

async function clicarEscala(e) {
  const alvo = (s) => e.target.closest(s);
  const manter = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
  let x;
  if (alvo("[data-esc-passados]")) { ESC.verPassados = !ESC.verPassados; manter(); return true; }
  if ((x = alvo("[data-esc-mes]"))) { ESC.mes = x.dataset.escMes; manter(); return true; }
  if (alvo("[data-esc-ver-loja]")) { ESC.vista = "loja"; ESC.semana = escSemanaDeHoje(); ESC.mesLoja = ESC.mes; render(); return true; }
  if ((x = alvo("[data-esc-vista]"))) { ESC.vista = x.dataset.escVista; ESC.msg = null; render(); window.scrollTo(0, 0); return true; }
  if ((x = alvo("[data-esc-loja]"))) { ESC.lojaSel = Number(x.dataset.escLoja); manter(); return true; }
  if ((x = alvo("[data-esc-mes-loja]"))) { ESC.mesLoja = x.dataset.escMesLoja; ESC.semana = 0; manter(); return true; }
  if ((x = alvo("[data-esc-semana]"))) { ESC.semana = Number(x.dataset.escSemana); manter(); return true; }
  if ((x = alvo("[data-esc-ciente]"))) { const m = x.dataset.escCiente; escSalvar(() => escRpc("escala_ciente", { p_mes: m }), "Pronto: ficou registrado que você viu a escala."); return true; }
  if (alvo("[data-esc-ir-gestao]")) { estado.gestaoAba = "escala"; ESC.g.sub = "publicada"; return false; }
  // gestor
  if ((x = alvo("[data-escg-sub]"))) { ESC.g.sub = x.dataset.escgSub; manter(); return true; }
  if ((x = alvo("[data-escg-mes]"))) { ESC.g.mes = x.dataset.escgMes; ESC.g.publicado = null; ESC.g.imp = null; ESC.semana = 0; escCarregarGestor(); manter(); return true; }
  if ((x = alvo("[data-escg-loja]"))) { ESC.g.loja = Number(x.dataset.escgLoja); manter(); return true; }
  if ((x = alvo("[data-escg-imp-loja]"))) { ESC.g.imp.loja = Number(x.dataset.escgImpLoja); manter(); return true; }
  if (alvo("[data-escg-descartar]")) { ESC.g.imp = null; manter(); return true; }
  if (alvo("[data-escg-publicar]")) {
    const g = ESC.g, regs = g.imp.regs.map(({ _linha, ...r }) => r);
    await escSalvar(async () => { await escRpc("escala_importar", { p_mes: g.mes, p_linhas: regs }); await escRpc("escala_publicar", { p_mes: g.mes }); },
      `Escala de ${escNomeMes(g.mes)} publicada. Cada colaborador vai ver e confirmar.`);
    if (!ESC.msg?.startsWith("Escala de")) return true;
    g.imp = null; await escCarregarGestor(); return true;
  }
  if ((x = alvo("[data-esc-editar]")) && estado.perfil?.gestor) {
    const [d, c] = x.dataset.escEditar.split("|");
    const r = (ESC.g.publicado || []).find((y) => y.data === d && String(y.cod) === c);
    if (r) { ESC.g.editar = { ...r }; manter(); }
    return true;
  }
  if (alvo("[data-escg-fechar]") && !alvo(".pop-dialogo")) { ESC.g.editar = null; manter(); return true; }
  if (alvo("button[data-escg-fechar]")) { ESC.g.editar = null; manter(); return true; }
  if (alvo("[data-escg-salvar-dia]")) {
    const r = ESC.g.editar, v = (id) => document.getElementById(id)?.value || null;
    const args = { p_data: r.data, p_cod: r.cod, p_tipo: v("esc-ed-tipo"), p_loja: Number(v("esc-ed-loja")), p_entrada: v("esc-ed-ent"),
      p_almoco_ini: v("esc-ed-ai"), p_almoco_fim: v("esc-ed-af"), p_saida: v("esc-ed-sai"), p_obs: v("esc-ed-obs") };
    await escSalvar(() => escRpc("escala_editar_dia", args), `Dia ${escDM(r.data)} de ${nomeCurto(r.nome)} ajustado.`);
    if (ESC.msg?.startsWith("Dia ")) { ESC.g.editar = null; await escCarregarGestor(); }
    return true;
  }
  return false;
}
const escSemanaDeHoje = () => { const d = new Date(); return Math.max(0, Math.floor((d.getDate() - 1 + ((new Date(d.getFullYear(), d.getMonth(), 1).getDay() + 6) % 7)) / 7)); };

function mudarEscala(e) {
  const id = e.target.id;
  if (id === "esc-arquivo" && e.target.files?.[0]) {
    const f = e.target.files[0];
    f.text().then((txt) => {
      const r = escLerCsv(txt);
      ESC.g.imp = r.erro ? { erro: r.erro, nomeArquivo: f.name } : { regs: r.regs, val: escValidar(r.regs, ESC.g.mes || escMesDe(escHoje())), nomeArquivo: f.name, loja: 1 };
      ESC.semana = 0; render();
    });
    return true;
  }
  return false;
}

// ---- demonstração ----------------------------------------------------------
let ESC_DEMO = null;
function escDemoBase() {
  if (ESC_DEMO) return ESC_DEMO;
  const mes = escMesDe(escHoje()), prox = escSomaMes(mes, 1);
  const meuCod = EXEMPLO.perfil.codigo;
  const equipe = [
    { cod: meuCod, nome: "VENDEDOR EXEMPLO", funcao: "BALCONISTA", loja: 1, ent: "07:30", ai: "12:00", af: "13:00", sai: "16:50", folgas: [1, 3] },
    { cod: 11, nome: "VELSON", funcao: "BALCONISTA", loja: 1, ent: "13:30", ai: "17:00", af: "18:00", sai: "22:00", folgas: [2, 4] },
    { cod: 12, nome: "ISAAC", funcao: "FOLGUISTA", loja: 1, ent: "13:30", ai: "17:00", af: "18:00", sai: "22:00", folgas: [5, 6] },
    { cod: 13, nome: "THAYNA", funcao: "CAIXA", loja: 1, ent: "07:30", ai: "11:30", af: "12:30", sai: "16:50", folgas: [0, 3] },
    { cod: 14, nome: "JANE", funcao: "CAIXA", loja: 1, ent: "13:30", ai: "18:00", af: "19:00", sai: "22:00", folgas: [0, 4] },
    { cod: 20, nome: "SAMANTHA", funcao: "FARMACEUTICO", loja: 3, ent: "07:30", ai: "12:00", af: "13:00", sai: "16:54", folgas: [0, 6] },
    { cod: 21, nome: "MARCELO", funcao: "BALCONISTA", loja: 3, ent: "12:36", ai: "16:00", af: "17:00", sai: "22:00", folgas: [1, 2] },
    { cod: 30, nome: "JAINA", funcao: "FARMACEUTICO", loja: 4, ent: "07:30", ai: "12:00", af: "13:00", sai: "16:54", folgas: [0, 3] },
    { cod: 31, nome: "KELE", funcao: "BALCONISTA", loja: 4, ent: "12:36", ai: "16:00", af: "17:00", sai: "22:00", folgas: [0, 5] },
    { cod: 40, nome: "MARCOS", funcao: "FARMACEUTICO", loja: 6, ent: "07:30", ai: "12:00", af: "13:00", sai: "16:54", folgas: [2, 6] },
    { cod: 41, nome: "MAGNA", funcao: "BALCONISTA", loja: 6, ent: "13:06", ai: "17:00", af: "18:00", sai: "22:30", folgas: [1, 4] },
  ];
  const dias = [];
  for (const m of [mes, prox]) {
    const fim = escFimMes(m);
    for (let d = new Date(m + "T12:00"); escISO(d) <= fim; d.setDate(d.getDate() + 1)) {
      const iso = escISO(d), dow = d.getDay(), semana = Math.floor((d.getDate() - 1) / 7);
      equipe.forEach((p, i) => {
        // folgas fixas na semana + rodízio de domingo (um domingo sim, outro não)
        const folgaDom = dow === 0 && (semana + i) % 2 === 0;
        const folga = p.folgas.includes(dow) || folgaDom;
        dias.push({ data: iso, cod: p.cod, nome: p.nome, funcao: p.funcao, loja: p.loja, tipo: folga ? (dow === 0 ? "FOLGA_DOMINGO" : "FOLGA") : "TRABALHO",
          entrada: folga ? null : p.ent + ":00", almoco_ini: folga ? null : p.ai + ":00", almoco_fim: folga ? null : p.af + ":00", saida: folga ? null : p.sai + ":00",
          obs: null, origem: "publicacao", atualizado_em: new Date(Date.now() - 86400000).toISOString() });
      });
    }
  }
  ESC_DEMO = {
    dias, rascunho: [], meses: [{ mes, versao: 1, publicado_em: new Date(Date.now() - 86400000).toISOString(), publicado_por: "GESTOR EXEMPLO" }],
    ciencia: new URLSearchParams(location.search).has("gestor") ? [] : [],
    cienciaLog: { 12: new Date().toISOString(), 20: new Date().toISOString(), 31: new Date().toISOString() },
  };
  return ESC_DEMO;
}
function escDemoRpc(fn, a) {
  const B = escDemoBase(), eu = escEu();
  const doDia = (d, c) => B.dias.find((r) => r.data === d && r.cod === c);
  switch (fn) {
    case "escala_meses_publicados": return B.meses;
    case "escala_periodo": return B.dias.filter((r) => r.data >= a.p_de && r.data <= a.p_ate && (a.p_loja == null || r.loja === a.p_loja) && (a.p_cod == null || r.cod === a.p_cod));
    case "escala_ciencia_pendente": {
      const meses = [...new Set(B.dias.filter((r) => r.cod === eu).map((r) => escMesDe(r.data)))].filter((m) => B.meses.some((p) => p.mes === m));
      return meses.map((m) => ({ mes: m, alterado_em: Math.max(...B.dias.filter((r) => r.cod === eu && escMesDe(r.data) === m).map((r) => +new Date(r.atualizado_em))), ciente_em: B.cienciaLog[`${eu}|${m}`] || null }))
        .filter((c) => !c.ciente_em || +new Date(c.ciente_em) < c.alterado_em).map((c) => ({ ...c, alterado_em: new Date(c.alterado_em).toISOString() }));
    }
    case "escala_ciente": B.cienciaLog[`${eu}|${a.p_mes}`] = new Date().toISOString(); return null;
    case "escala_rascunho_mes": return B.rascunho.filter((r) => escMesDe(r.data) === a.p_mes);
    case "escala_importar": B.rascunho = a.p_linhas.map((r) => ({ ...r })); return B.rascunho.length;
    case "escala_publicar": {
      B.dias = B.dias.filter((r) => escMesDe(r.data) !== a.p_mes).concat(B.rascunho.map((r) => ({ ...r, entrada: r.entrada || null, saida: r.saida || null, almoco_ini: r.almoco_ini || null, almoco_fim: r.almoco_fim || null, origem: "publicacao", atualizado_em: new Date().toISOString() })));
      B.rascunho = [];
      const p = B.meses.find((x) => x.mes === a.p_mes);
      if (p) { p.versao++; p.publicado_em = new Date().toISOString(); } else B.meses.push({ mes: a.p_mes, versao: 1, publicado_em: new Date().toISOString(), publicado_por: "GESTOR EXEMPLO" });
      return 1;
    }
    case "escala_ciencias": {
      const pessoas = [...new Map(B.dias.filter((r) => escMesDe(r.data) === a.p_mes).map((r) => [r.cod, r.nome])).entries()];
      return pessoas.map(([cod, nome]) => { const em = B.cienciaLog[cod] || B.cienciaLog[`${cod}|${a.p_mes}`] || null; return { cod, nome, ciente_em: em, em_dia: !!em }; })
        .sort((x, y) => Number(x.em_dia) - Number(y.em_dia) || x.nome.localeCompare(y.nome));
    }
    case "escala_editar_dia": {
      const r = doDia(a.p_data, a.p_cod);
      Object.assign(r, { tipo: a.p_tipo, loja: a.p_loja, entrada: a.p_entrada, almoco_ini: a.p_almoco_ini, almoco_fim: a.p_almoco_fim, saida: a.p_saida, obs: a.p_obs, origem: "gestor", atualizado_em: new Date().toISOString() });
      return null;
    }
    default: return null;
  }
}

// ---------------------------------------------------------------------------
const TELAS = { mes: telaMes, indicadores: telaIndicadores, vender: telaVender, premio: telaPremio, ranking: telaRanking, equipe: telaEquipe, gestao: telaGestao, assistente: telaAssistente, popular: telaPopular, escala: telaEscala };
const SO_GESTOR = new Set(["equipe", "gestao", "assistente"]);

function rotaAtual() {
  return (location.hash.replace(/^#\/?/, "") || "").split("?")[0];
}

function render() {
  const rota = rotaAtual();
  if (!estado.logado) {
    app.innerHTML = rota === "primeiro-acesso" ? telaPrimeiroAcesso() : telaLogin(estado.erro || "");
    estado.erro = null;
    return;
  }
  // gestor vendo um vendedor: #/v/<codigo>/<mes|indicadores|premio>
  const m = rota.match(/^v\/(\d+)\/(mes|indicadores|premio)$/);
  VER = m && estado.perfil?.gestor && membro(Number(m[1])) ? Number(m[1]) : null;
  const nome = m && VER != null ? m[2] : rota.split("/")[0];
  const padrao = estado.perfil?.gestor ? TELAS.equipe : TELAS.mes;
  const tela = (SO_GESTOR.has(nome) && !estado.perfil?.gestor) ? TELAS.mes : TELAS[nome] || padrao;
  app.innerHTML = tela();
  // ao entrar numa aba que mostra números da Farmácia Popular, atualiza só esses números
  if (nome !== render.ultima && ["equipe", "gestao", "popular", "mes", "indicadores"].includes(nome)) popAtualizar();
  render.ultima = nome;
  // no assistente, mostra a última mensagem; nas outras telas, o topo
  window.scrollTo(0, nome === "assistente" && estado.chat.length ? document.body.scrollHeight : 0);
}

async function entrar(codigo, senha) {
  if (DEMO) { estado.logado = true; await carregarDados(); popTalvezAviso(); location.hash = estado.perfil?.gestor ? "#/equipe" : "#/mes"; render(); return null; }
  const { error } = await sb.auth.signInWithPassword({ email: emailDo(codigo), password: senha });
  if (error) return traduzErroLogin(error.message);
  estado.logado = true;
  await carregarDados();
  popTalvezAviso();
  location.hash = estado.perfil?.gestor ? "#/equipe" : "#/mes";
  render();
  return null;
}

async function criarAcesso(codigo, cpf, senha) {
  if (DEMO) return entrar(codigo, senha);
  const { data, error } = await sb.auth.signUp({
    email: emailDo(codigo),
    password: senha,
    options: { data: { codigo: Number(codigo), cpf: cpf.replace(/\D/g, "") } },
  });
  if (error) return traduzErroCadastro(error.message);
  if (!data.session) {
    // Supabase exigindo confirmação por e-mail: configuração a corrigir no painel
    return "Acesso criado, mas o servidor pediu confirmação por e-mail. Avise o administrador para desligar “Confirm email” no Supabase.";
  }
  estado.logado = true;
  await carregarDados();
  location.hash = estado.perfil?.gestor ? "#/equipe" : "#/mes";
  render();
  return null;
}

app.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  if (form.id === "form-ia") {
    enviarPergunta(form.querySelector("textarea")?.value);
    return;
  }
  const botao = form.querySelector("button[type=submit]");
  const f = Object.fromEntries(new FormData(form));
  let erro = null;
  if (!/^\d+$/.test(String(f.codigo || "").trim())) erro = "Digite o seu código do Automatiza (só números).";
  else if (form.id === "form-primeiro") {
    if (String(f.cpf || "").replace(/\D/g, "").length !== 11) erro = "Digite o CPF completo (11 números).";
    else if (String(f.senha || "").length < 6) erro = "A senha precisa ter pelo menos 6 caracteres.";
    else if (f.senha !== f.senha2) erro = "As duas senhas não são iguais.";
  } else if (!f.senha) erro = "Digite a sua senha.";

  if (!erro) {
    botao.disabled = true;
    botao.textContent = "Aguarde…";
    try {
      erro = form.id === "form-primeiro"
        ? await criarAcesso(f.codigo.trim(), f.cpf, f.senha)
        : await entrar(f.codigo.trim(), f.senha);
    } catch (ex) {
      console.error(ex);
      estado.logado = false;
      erro = "Algo deu errado. Verifique a internet e tente de novo.";
    }
  }
  if (erro) {
    app.innerHTML = form.id === "form-primeiro" ? telaPrimeiroAcesso(erro) : telaLogin(erro);
    const campo = app.querySelector(form.id === "form-primeiro" ? "#pa-codigo" : "#codigo");
    if (campo) campo.value = f.codigo || "";
  }
});

app.addEventListener("click", async (e) => {
  const sug = e.target.closest("[data-pergunta]");
  if (sug) { enviarPergunta(sug.dataset.pergunta); return; }
  if (e.target.closest("[data-acao=limpar-chat]")) { estado.chat = []; render(); return; }
  if (e.target.closest("[data-acao=todos-venc-preco]")) { estado.verTodosVencPreco = !estado.verTodosVencPreco; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  if (e.target.closest("[data-acao=todos-vencendo]")) {
    estado.verTodosVencendo = !estado.verTodosVencendo;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    return;
  }
  if (e.target.closest("[data-acao=trocar-mes]")) { trocarMes(); return; }
  if (clicarPopular(e)) return;
  if (await clicarEscala(e)) return;
  const calCtl = e.target.closest("[data-cal-mes], [data-cal-loja], [data-cal-dia]");
  if (calCtl) {
    if (calCtl.dataset.calMes) { estado.calMes = calCtl.dataset.calMes; estado.calDia = null; }
    else if (calCtl.dataset.calDia) estado.calDia = estado.calDia === calCtl.dataset.calDia ? null : calCtl.dataset.calDia;
    else if (calCtl.hasAttribute("data-cal-loja")) estado.calLoja = calCtl.dataset.calLoja;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    return;
  }
  const seg = e.target.closest("[data-gestao-aba]");
  if (seg) { estado.gestaoAba = seg.dataset.gestaoAba; render(); return; }
  const semE = e.target.closest("[data-escala-semana]");
  if (semE) { estado.escalaSemana = Number(semE.dataset.escalaSemana); render(); return; }
  const lojaE = e.target.closest("[data-escala-loja]");
  if (lojaE) { estado.escalaLoja = Number(lojaE.dataset.escalaLoja); render(); return; }
  if (e.target.closest("[data-acao=todos-comprar], [data-acao=todos-campanha], [data-acao=todos-sug]")) {
    if (e.target.closest("[data-acao=todos-campanha]")) estado.verTodosCampanha = !estado.verTodosCampanha;
    else if (e.target.closest("[data-acao=todos-sug]")) estado.verTodosSug = !estado.verTodosSug;
    else estado.verTodosComprar = !estado.verTodosComprar;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    return;
  }
  if (e.target.closest("[data-acao=sair]")) {
    if (!DEMO && sb) await sb.auth.signOut();
    Object.assign(estado, { logado: false, perfil: null, dados: null, ranking: [], gestao: null, equipe: [], anterior: false, snapAtual: null, snapAnterior: null });
    Object.assign(POP, { carregado: false, pend: [], pendCarregada: false, equipe: new Map(), alertas: null, faltaResumo: false, lista: null, detalhe: null, aviso: false, busca: "", de: "", ate: "", kpi: "pend", msg: null });
    location.hash = "#/login";
    render();
  }
});

window.addEventListener("hashchange", render);
// busca e datas da tela Farmácia Popular (redesenha mantendo o cursor no campo)
let popTimer = null;
app.addEventListener("input", (e) => {
  if (e.target.id !== "pop-q") return;
  POP.busca = e.target.value; POP.mostrar = 60;
  clearTimeout(popTimer);
  popTimer = setTimeout(() => {
    const pos = e.target.selectionStart;
    render(); window.scrollTo(0, 0);
    const q = document.getElementById("pop-q");
    if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (er) { /* ignora */ } }
  }, 250);
});
app.addEventListener("change", (e) => {
  if (mudarEscala(e)) return;
  if (e.target.id === "pop-vend") {
    const v = e.target.value;
    location.hash = v ? `#/popular?vendedor=${encodeURIComponent(v)}` : "#/popular";
    return;
  }
  if (e.target.id === "pop-de") { POP.de = e.target.value; render(); }
  if (e.target.id === "pop-ate") { POP.ate = e.target.value; render(); }
});
function clicarPopular(e) {
  const alvo = (sel) => e.target.closest(sel);
  const manter = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
  let x;
  if ((x = alvo("[data-pop-kpi]"))) { POP.kpi = x.dataset.popKpi; POP.mostrar = 60; manter(); return true; }
  if ((x = alvo("[data-pop-ordem-data]"))) { POP.ordem = x.dataset.popOrdemData; POP.mostrar = 60; manter(); return true; }
  if ((x = alvo("[data-pop-ordem]"))) { POP.ordemEquipe = x.dataset.popOrdem; manter(); return true; }
  if (alvo("[data-acao=pop-datas]")) { POP.verDatas = !POP.verDatas; manter(); return true; }
  if (alvo("[data-acao=pop-limpar-datas]")) { POP.de = ""; POP.ate = ""; manter(); return true; }
  if (alvo("[data-acao=pop-mais]")) { POP.mostrar += 60; manter(); return true; }
  if (e.target.closest(".pop-dialogo") && !e.target.closest("button, a")) return true; // toque dentro do aviso não fecha
  if (alvo("[data-acao=pop-retorno-ok]")) { popRetornosVistos(); if (!e.target.closest("a")) manter(); return true; }
  if (alvo("[data-acao=pop-aviso-fechar]")) { POP.aviso = false; manter(); return true; }
  if (alvo("[data-acao=pop-aviso-ver]")) { POP.aviso = false; POP.kpi = "pend"; location.hash = "#/popular"; render(); return true; }
  const chaveDet = () => decodeURIComponent(rotaAtual().slice(8));
  if (alvo("[data-acao=pop-revisao]")) {
    const t = (document.getElementById("pop-obs")?.value || "").trim();
    if (!t) { POP.msg = "Explique por que o atendimento não deveria estar pendente."; manter(); return true; }
    popEditar(chaveDet(), { p_situacao: "REVISAO", p_obs: t }, "Pedido de revisão enviado ao gestor.");
    return true;
  }
  if (alvo("[data-acao=pop-cancelar]")) {
    popEditar(chaveDet(), { p_situacao: "PENDENTE", p_obs: "", p_motivo: "Pedido de revisão cancelado pelo colaborador" }, "Pedido cancelado.");
    return true;
  }
  if ((x = alvo("[data-pop-validar]"))) {
    const mot = (document.getElementById("pop-motivo")?.value || "").trim() || "Revisão aceita: atendimento validado pelo gestor.";
    popEditar(x.dataset.popValidar, { p_situacao: "VALIDADO", p_obs: mot, p_motivo: mot }, "Validado. O colaborador vai receber o retorno.");
    return true;
  }
  if ((x = alvo("[data-pop-manter]"))) {
    const mot = (document.getElementById("pop-motivo")?.value || "").trim() || "Revisão recusada: o atendimento continua pendente.";
    popEditar(x.dataset.popManter, { p_situacao: "PENDENTE", p_obs: mot, p_motivo: mot }, "Mantida pendente. O colaborador vai receber o retorno.");
    return true;
  }
  return false;
}
app.addEventListener("keydown", (e) => {
  if (e.target.id === "pergunta-ia" && e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    enviarPergunta(e.target.value);
  }
});

// Atualiza os números ao voltar para o app e a cada 5 minutos
async function atualizar() {
  if (!estado.logado) return;
  try { await carregarDados(); render(); } catch (ex) { console.warn("Falha ao atualizar", ex); }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") atualizar(); });
setInterval(atualizar, 5 * 60 * 1000);

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------
(async function iniciar() {
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  try {
    if (!DEMO) {
      await iniciarSupabase();
      const { data } = await sb.auth.getSession();
      if (data.session) {
        estado.logado = true;
        await carregarDados();
        popTalvezAviso();
      }
    }
  } catch (ex) {
    console.error(ex);
    estado.logado = false;
    estado.erro = "Não foi possível conectar. Verifique a internet e tente de novo.";
  }
  render();
})();
