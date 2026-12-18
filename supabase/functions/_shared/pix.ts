// Regras puras do Pix (sem rede, fáceis de testar): identificador da cobrança, valor em texto e leitura do status do Sicoob.

/** txid aceito pelo Pix: 26 a 35 letras e números. "FARMA" + nº do pedido (7 dígitos) + 18 hexadecimais aleatórios = 30. */
export function novoTxid(pedidoId: number, aleatorio: string = crypto.randomUUID().replace(/-/g, "")): string {
  const id = String(Math.trunc(pedidoId)).replace(/\D/g, "").padStart(7, "0").slice(-7);
  const t = `FARMA${id}${aleatorio.replace(/[^a-zA-Z0-9]/g, "").slice(0, 18).padEnd(18, "0")}`;
  if (!/^[a-zA-Z0-9]{26,35}$/.test(t)) throw new Error("txid_invalido");
  return t;
}

/** Valor em reais como o Pix pede: texto com ponto e duas casas ("45.90"). */
export function valorPix(v: number): string {
  const c = Math.round(Number(v) * 100);
  if (!Number.isFinite(c) || c < 1) throw new Error("valor_invalido");
  return (c / 100).toFixed(2);
}

export type SituacaoCobranca = { situacao: "paga" | "ativa" | "removida" | "desconhecida"; pago?: number; e2e?: string | null };

/** Lê a resposta de "consultar cobrança" do Sicoob. "paga" só quando CONCLUIDA e os Pix recebidos cobrem o valor cobrado. */
export function lerCobranca(j: any, valorCobrado: number): SituacaoCobranca {
  const st = String(j?.status ?? "").toUpperCase();
  const pix = Array.isArray(j?.pix) ? j.pix : [];
  const pagoCent = pix.reduce((a: number, p: any) => a + Math.round(Number(p?.valor) * 100 || 0), 0);
  if (st === "CONCLUIDA" && pagoCent >= Math.round(valorCobrado * 100)) return { situacao: "paga", pago: pagoCent / 100, e2e: pix[0]?.endToEndId ?? null };
  if (st === "ATIVA") return { situacao: "ativa" };
  if (st.startsWith("REMOVIDA")) return { situacao: "removida" };
  return { situacao: "desconhecida" };
}

export const brlPix = (v: number) => "R$ " + Number(v).toFixed(2).replace(".", ",");
export const horaBR = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export const TEXTOS_PIX = {
  cobranca: (p: { pedido: number; total: number; ate: string }) =>
    `💚 Pedido #${p.pedido} conferido! Total: *${brlPix(p.total)}*.\n\nPague pelo *Pix copia e cola* (vale até as ${horaBR(p.ate)}). Toque e segure no código da próxima mensagem para copiar e cole no app do seu banco.\n\nAssim que o pagamento for concluído, seu pedido já vai direto para a separação. 📦`,
  // Mesma cobrança, mas para a mensagem com o botão nativo "Copy Pix code" (não existe "próxima mensagem": o próprio botão copia o código).
  cobrancaBotao: (p: { pedido: number; total: number; ate: string }) =>
    `💚 Pedido #${p.pedido} conferido! Total: *${brlPix(p.total)}*.\n\nToque no botão abaixo para copiar o código Pix (vale até as ${horaBR(p.ate)}) e cole no app do seu banco.\n\nAssim que o pagamento for concluído, seu pedido já vai direto para a separação. 📦`,
  avisoExpirando: (pedido: number) =>
    `⏳ Faltam só 5 minutinhos para o Pix do pedido #${pedido} vencer! Se ainda não pagou, corre lá para não perder o código. 💚`,
  pago: (total: number) => `✅ Recebemos seu Pix de *${brlPix(total)}*! Obrigado. 💚 Estamos enviando seu pedido para a separação.`,
  expirou: (pedido: number) => `⌛ O Pix do pedido #${pedido} venceu e não foi pago. Se ainda quiser, é só avisar aqui que o atendente gera outro. 💚`,
};
