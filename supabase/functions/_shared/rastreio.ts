// Rastreio da entrega (mapa para o cliente): configuração e textos usados por wa-rastreio e pelos avisos do pedido.
export const TEXTO_SAIU = "🛵 {entregador} saiu com o seu pedido!\nToque no botão para acompanhar no mapa.";
export const TEXTO_SAIU_SEM_MAPA = "🛵 {entregador} saiu com o seu pedido e já está a caminho!";
export const TEXTO_PRONTO = "✅ Seu pedido foi finalizado e vai sair para a entrega em breve. Obrigado por comprar na Farmanutri. 💚";
const chaveTel = (tel: string) => { let d = String(tel ?? "").replace(/\D/g, ""); if (/^55\d{10,11}$/.test(d)) d = d.slice(2); return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : d; };
/** desligado (padrão) · teste (só os telefones de teste) · ligado (todos os pedidos do BOTFARMANUTRI). */
export async function modoRastreio(db: any): Promise<{ modo: "desligado" | "teste" | "ligado"; testadores: Set<string> }> {
  const { data } = await db.from("wa_config").select("chave,valor").in("chave", ["rastreio_modo", "rastreio_testadores"]);
  const c = Object.fromEntries((data ?? []).map((x: any) => [x.chave, String(x.valor ?? "").trim()]));
  return { modo: c.rastreio_modo === "ligado" || c.rastreio_modo === "teste" ? c.rastreio_modo : "desligado", testadores: new Set(String(c.rastreio_testadores ?? "").split(",").map(chaveTel).filter((x) => x.length >= 10)) };
}
export async function rastreiaCliente(db: any, telefone: string): Promise<boolean> {
  const m = await modoRastreio(db);
  return m.modo === "ligado" || (m.modo === "teste" && m.testadores.has(chaveTel(telefone)));
}
export async function textoRastreio(db: any, chave: "rastreio_saiu" | "rastreio_pronto"): Promise<string> {
  const { data } = await db.from("wa_textos").select("texto").eq("chave", chave).maybeSingle();
  return String(data?.texto ?? "").trim() || (chave === "rastreio_saiu" ? TEXTO_SAIU : TEXTO_PRONTO);
}
