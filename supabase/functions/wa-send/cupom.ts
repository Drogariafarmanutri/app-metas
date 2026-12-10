// Cupom de desconto do jogo: aplica no pedido o percentual ganho, só nos itens elegíveis.
// O item guarda "pc" (preço antes do cupom) para o cálculo poder ser refeito quando o atendente mexe nas quantidades.
// O robô de pedidos grava no Automatiza o preço de tabela (pt) e o líquido (p): a diferença vira o desconto do pedido.

export const centavos = (v: unknown): number => Math.round(Number(v) * 100);

export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

// Fraldas, leites e fórmulas ficam fora: a palavra precisa aparecer inteira no nome (ex.: "nan" não pega "banana").
export function excluido(titulo: string, palavras: string[]): boolean {
  const t = " " + normalizar(titulo) + " ";
  return palavras.some((p) => { const n = normalizar(p); return n.length > 0 && t.includes(" " + n + " "); });
}

export type Cupom = { id: number; pct: number; venda_minima: number; palavras: string[]; validade: string; status: string; pedido_id: number | null };
export type Item = { id: number; t: string; p: number; q: number; pt?: number; pc?: number; [k: string]: unknown };

export type Resultado = { itens: Item[]; desconto: number; aplicado: boolean; minimoFaltando: number | null };

export function aplicarNosItens(itensEntrada: Item[], cupom: Cupom | null): Resultado {
  // volta tudo para o preço de antes do cupom
  const base = itensEntrada.map((i) => { const { pc, ...resto } = i; return { ...resto, p: pc != null ? pc : i.p } as Item; });
  if (!cupom) return { itens: base, desconto: 0, aplicado: false, minimoFaltando: null };
  const elegivel = (i: Item) => !excluido(i.t, cupom.palavras);
  const somaElegivel = base.filter(elegivel).reduce((a, i) => a + centavos(i.p) * i.q, 0);
  const minimo = centavos(cupom.venda_minima);
  if (somaElegivel < minimo) return { itens: base, desconto: 0, aplicado: false, minimoFaltando: (minimo - somaElegivel) / 100 };
  let descontoCent = 0;
  const itens = base.map((i) => {
    if (!elegivel(i)) return i;
    const novo = Math.round(centavos(i.p) * (1 - Number(cupom.pct) / 100)); // por unidade, em centavos
    descontoCent += (centavos(i.p) - novo) * i.q;
    return { ...i, pc: i.p, p: novo / 100, pt: i.pt ?? i.p };
  });
  return { itens, desconto: descontoCent / 100, aplicado: true, minimoFaltando: null };
}

// Escolhe o cupom do pedido: o que já está reservado nele, senão o disponível que vence primeiro.
export async function cupomDoPedido(db: any, telefone: string | null, pedidoId: number): Promise<Cupom | null> {
  if (!telefone) return null;
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); // data de Brasília
  const { data: res } = await db.from("wa_cupons").select("*").eq("pedido_id", pedidoId).in("status", ["reservado", "usado"]).limit(1);
  if (res?.length) return res[0] as Cupom;
  const { data } = await db.from("wa_cupons").select("*").eq("telefone", telefone).eq("status", "disponivel").gte("validade", hoje).order("validade").order("id").limit(1);
  return (data?.[0] as Cupom) ?? null;
}

// Aplica (ou desfaz) o cupom e registra no banco. Devolve os itens novos e o desconto para o chamador gravar no pedido.
export async function aplicarCupomNoPedido(db: any, telefone: string | null, pedidoId: number, itens: Item[], liberar: boolean): Promise<Resultado & { cupom: Cupom | null }> {
  const cupom = await cupomDoPedido(db, telefone, pedidoId);
  const r = aplicarNosItens(itens, cupom);
  if (cupom) {
    if (r.aplicado) {
      await db.from("wa_cupons").update({ status: liberar ? "usado" : "reservado", pedido_id: pedidoId, ...(liberar ? { usado_em: new Date().toISOString() } : {}) }).eq("id", cupom.id);
    } else {
      await db.from("wa_cupons").update({ status: "disponivel", pedido_id: null, usado_em: null }).eq("id", cupom.id);
    }
  }
  return { ...r, cupom };
}

// Pedido cancelado (ou desfeito): o cupom volta para o cliente enquanto estiver na validade.
export async function devolverCupom(db: any, pedidoIds: number[]) {
  if (!pedidoIds.length) return;
  await db.from("wa_cupons").update({ status: "disponivel", pedido_id: null, usado_em: null }).in("pedido_id", pedidoIds).in("status", ["reservado", "usado"]);
}
