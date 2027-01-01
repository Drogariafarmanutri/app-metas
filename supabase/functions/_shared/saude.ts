// Saúde dos números do WhatsApp na Meta: nomes dos números, tradução dos avisos que a Meta manda pelo webhook
// (violação de política, restrição, conta desativada, foto apagada...) e recado para os gerentes.
//
// Onde fica guardado (tabela wa_config, que só o gerente altera pela tela; sem migração nova):
//   meta_saude:<numero_id>        último retrato do número (nota, situação, envio), em JSON — wa-rotinas/qualidade.ts
//   meta_aviso:<data>:<resumo>    um aviso recebido da Meta, em JSON. A chave é única: se a Meta reenviar o mesmo
//                                 aviso (ela reenvia quando acha que falhou), ele não entra duas vezes.
//   meta_webhook_campos           quais tipos de aviso o app da Meta está configurado para receber
export const NUMEROS: Record<string, { rotulo: string; conta: string }> = {
  "644765092054426": { rotulo: "3212-4433", conta: "983663573907347" },
  "545175952018961": { rotulo: "3216-2700", conta: "1146803436929516" },
  "665029300027668": { rotulo: "3223-1139", conta: "1146803436929516" },
};
const numerosDaConta = (waba: string) => Object.values(NUMEROS).filter((n) => n.conta === waba).map((n) => n.rotulo).join(" e ");

export type Nivel = "grave" | "atencao" | "info";
export type Aviso = { nivel: Nivel; titulo: string; detalhe: string };

const VIOLACOES: Record<string, string> = {
  DRUGS: "venda de medicamentos ou drogas", UNSAFE_SUPPLEMENTS: "suplementos não permitidos", MEDICAL_AND_HEALTHCARE: "produtos médicos e de saúde",
  MEDICAL: "produtos médicos e de saúde", SPAM: "envio de spam", SCAM: "suspeita de golpe", ALCOHOL: "venda de bebida alcoólica", TOBACCO: "venda de cigarro",
  GAMBLING: "jogos de azar", ADULT: "conteúdo adulto", WEAPONS: "venda de armas", ANIMALS: "venda de animais", DIGITAL_SERVICES_PRODUCTS: "produtos digitais não permitidos",
};
const RESTRICOES: Record<string, string> = {
  RESTRICTED_BIZ_INITIATED_MESSAGING: "não pode iniciar conversas com clientes", RESTRICTED_CUSTOMER_INITIATED_MESSAGING: "não pode responder aos clientes",
  RESTRICTED_ADD_PHONE_NUMBER_ACTION: "não pode cadastrar números novos", RESTRICTION_ON_ADD_PHONE_NUMBER_ACTION: "não pode cadastrar números novos",
  RESTRICTED_UTILITY_TEMPLATES: "não pode criar modelos de utilidade", RESTRICTED_DIRECT_SEND_UTILITY_TEMPLATES: "não pode enviar modelos de utilidade direto",
};
const DESLIGAMENTOS: Record<string, string> = {
  ACCOUNT_DISCONNECTED: "a conta foi desconectada", BUSINESS_DOWNGRADE: "o app do celular voltou para o WhatsApp comum", CHANGE_NUMBER: "o número foi trocado no celular",
  COMPANION_INACTIVITY: "aparelho conectado ficou sem uso", PRIMARY_INACTIVITY: "o app do celular ficou muito tempo sem ser aberto", USER_RE_REGISTERED: "o número foi cadastrado de novo em um celular",
};
const dia = (seg: unknown) => {
  const n = Number(seg); if (!Number.isFinite(n) || n <= 0) return "";
  return new Date(n * 1000).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/** Traduz um aviso do webhook. null = não interessa (preço, modelo de mensagem, mensagem comum...). */
export function traduzirAviso(campo: string, waba: string, v: any): Aviso | null {
  const nums = numerosDaConta(waba), onde = nums ? ` (${nums})` : "";
  if (campo === "account_update") {
    const ev = String(v?.event ?? "");
    if (ev === "ACCOUNT_VIOLATION") {
      const t = String(v?.violation_info?.violation_type ?? "");
      return { nivel: "grave", titulo: `A Meta registrou uma violação de política${onde}`, detalhe: `Motivo: ${VIOLACOES[t] ?? (t || "não informado")}. Repetir pode levar a bloqueio.` };
    }
    if (ev === "ACCOUNT_RESTRICTION") {
      const rs = (Array.isArray(v?.restriction_info) ? v.restriction_info : []).map((r: any) => {
        const t = String(r?.restriction_type ?? ""), ate = dia(r?.expiration);
        return `${RESTRICOES[t] ?? t}${ate ? ` até ${ate}` : ""}`;
      }).filter(Boolean);
      return { nivel: "grave", titulo: `A Meta restringiu a conta${onde}`, detalhe: rs.length ? `A conta ${rs.join("; ")}.` : "A Meta não informou os detalhes." };
    }
    if (ev === "DISABLED_UPDATE") {
      const s = String(v?.ban_info?.waba_ban_state ?? ""), d = v?.ban_info?.waba_ban_date ? ` Data informada: ${String(v.ban_info.waba_ban_date)}.` : "";
      if (s === "REINSTATE") return { nivel: "info", titulo: `A Meta reativou a conta${onde}`, detalhe: `O atendimento por esses números foi liberado de novo.${d}` };
      if (s === "SCHEDULE_FOR_DISABLE") return { nivel: "grave", titulo: `A Meta vai desativar a conta${onde}`, detalhe: `Peça revisão antes da data.${d}` };
      return { nivel: "grave", titulo: `A Meta desativou a conta${onde}`, detalhe: `Os números dessa conta não enviam mais mensagens. Peça revisão.${d}` };
    }
    if (ev === "ACCOUNT_DELETED") return { nivel: "grave", titulo: `A conta do WhatsApp foi excluída${onde}`, detalhe: "Confira no Gerenciador do WhatsApp quem fez isso." };
    if (ev === "ACCOUNT_OFFBOARDED") {
      const m = DESLIGAMENTOS[String(v?.disconnection_info?.reason ?? "")];
      return { nivel: "grave", titulo: `O número saiu do BOTFARMANUTRI${onde}`, detalhe: `${m ? `Motivo: ${m}. ` : ""}O robô pode ter parado de receber mensagens.` };
    }
    if (ev === "ACCOUNT_RECONNECTED") return { nivel: "info", titulo: `O número voltou a ficar conectado${onde}`, detalhe: "" };
    if (ev === "PARTNER_ADDED") return { nivel: "atencao", titulo: `Uma empresa parceira ganhou acesso à conta${onde}`, detalhe: "Se não foi você, confira os parceiros nas configurações da Meta." };
    if (ev === "PARTNER_REMOVED") return { nivel: "info", titulo: `Uma empresa parceira perdeu o acesso à conta${onde}`, detalhe: "" };
    return null;
  }
  if (campo === "account_review_update" && String(v?.decision ?? "") === "REJECTED") return { nivel: "grave", titulo: `A Meta reprovou a conta${onde}`, detalhe: "Peça revisão no suporte da Meta." };
  if (campo === "account_alerts" && String(v?.alert_info?.alert_type ?? v?.alert_type ?? "") === "PROFILE_PICTURE_LOST") return { nivel: "atencao", titulo: `A foto do perfil foi apagada${onde}`, detalhe: "Coloque a foto de novo no Gerenciador do WhatsApp." };
  return null;
}

/** Recado interno para cada gerente (aparece na tela de atendimento, com som). Não vai para os vendedores. */
export async function avisarGerentes(db: any, texto: string): Promise<number> {
  const { data } = await db.from("vendedores").select("user_id,bloqueado").eq("gestor", true).not("user_id", "is", null);
  const ids = [...new Set((data ?? []).filter((g: any) => !g.bloqueado).map((g: any) => String(g.user_id)))];
  if (!ids.length) return 0;
  const { error } = await db.from("wa_recados").insert(ids.map((id) => ({ de: id, para: id, texto })));
  if (error) { console.error("recado de saúde não gravou", JSON.stringify(error)); return 0; }
  return ids.length;
}

const CAMPOS = new Set(["account_update", "account_review_update", "account_alerts"]);
/** Guarda o aviso e chama os gerentes. Devolve true se este evento era um aviso da Meta (e não uma mensagem). */
export async function receberAvisoMeta(db: any, waba: string, campo: string, v: any, quando?: number): Promise<boolean> {
  if (!CAMPOS.has(campo)) return false;
  const a = traduzirAviso(campo, waba, v);
  if (!a) { console.log("aviso da Meta sem interesse", campo, String(v?.event ?? v?.alert_info?.alert_type ?? "")); return true; }
  const em = new Date(Number.isFinite(quando) && quando! > 0 ? quando! * 1000 : Date.now()).toISOString();
  const resumo = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${waba}|${campo}|${JSON.stringify(v)}`)))].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
  const { error } = await db.from("wa_config").insert({ chave: `meta_aviso:${em}:${resumo}`, valor: JSON.stringify({ ...a, em, conta: waba }) });
  if (error?.code === "23505") return true;                    // a Meta reenviou o mesmo aviso
  if (error) console.error("aviso da Meta não gravou", JSON.stringify(error)); // mesmo assim chama o gerente
  if (a.nivel !== "info") await avisarGerentes(db, `${a.nivel === "grave" ? "🚨" : "⚠️"} ${a.titulo}. ${a.detalhe} Veja em Configurações › 🛡 Saúde do WhatsApp.`.replace(/\s+/g, " "));
  await db.from("wa_config").delete().eq("chave", "meta_qualidade_checada_em"); // a rotina confere os números já no próximo minuto
  return true;
}
