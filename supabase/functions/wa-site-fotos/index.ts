// Leva as fotos dos produtos (bucket wa-produtos, as mesmas que a tela de atendimento usa) para o site da
// Farmanutri (drogariafarmanutri-site), substituindo a fonte de imagens que hoje vem do BotVendas.
// Agendada (pg_cron) a cada 30 minutos — ver migração 20261221_whatsapp_site_fotos.sql.
//
// Não mexe em catalogo.json (estoque/preço): isso continua vindo de onde já vem hoje. Só cuida da pasta img/.
//
// Segredo: GITHUB_TOKEN (fine-grained PAT, só com "Contents: Read and write" no repo do site).
//
// Fluxo por rodada:
//  1) Pega até LOTE fotos de wa_produto_fotos que ainda não foram enviadas ao site (ou mudaram desde o último
//     envio), usando um cursor (wa_config, chave "site_fotos_cursor") para não reler a tabela toda a cada rodada.
//  2) Baixa cada JPEG do Storage, decodifica e reencoda em WebP de verdade (o site só entende .webp).
//  3) Monta um único commit no repositório do site (Git Data API: blobs → tree → commit → atualiza o ref) com
//     todas as fotos da rodada dentro de img/<código>.webp.
//  4) Marca as fotos como enviadas (wa_site_fotos_enviado) e avança o cursor.
//
// Se o commit falhar (por exemplo: outro processo mexeu no repositório ao mesmo tempo), a rodada não marca nada
// como enviado — a próxima tentativa (30 min depois) tenta de novo com o estado atual do repositório.
import { createClient } from "npm:@supabase/supabase-js@2";
import { decode as decodeJpeg } from "npm:@jsquash/jpeg@1.5.0";
import { encode as encodeWebp } from "npm:@jsquash/webp@1.5.0";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";
const DONO = "Drogariafarmanutri";
const REPO = "drogariafarmanutri-site";
const BRANCH = "main";
const LOTE = 15; // fotos por rodada: GitHub Git Data API faz 1 chamada por blob + ~4 chamadas fixas
const CURSOR_CHAVE = "site_fotos_cursor";
// Marca de saúde da rotina (wa_config), lida pela Farmanutri TV via wa-sync-produtos (tv_alerta) pro Vigia dos
// Robôs mostrar alerta se isso ficar falhando ou muito tempo sem rodar com sucesso.
const SAUDE_CHAVE = "site_fotos_saude"; // { ultimo_sucesso, falhas_seguidas, ultimo_erro, ultima_tentativa }

async function registrarSaude(db: any, parcial: Record<string, unknown>) {
  const { data } = await db.from("wa_config").select("valor").eq("chave", SAUDE_CHAVE).maybeSingle();
  let atual: Record<string, unknown> = {};
  try { atual = data?.valor ? JSON.parse(data.valor) : {}; } catch { atual = {}; }
  const novo = { ...atual, ...parcial, ultima_tentativa: new Date().toISOString() };
  await db.from("wa_config").upsert({ chave: SAUDE_CHAVE, valor: JSON.stringify(novo) }, { onConflict: "chave" });
}

const resp = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

async function gh(caminho: string, init?: RequestInit) {
  const r = await fetch(`https://api.github.com/repos/${DONO}/${REPO}${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init?.headers ?? {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`github ${caminho}: ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}

async function falhou(db: any, motivo: string) {
  const { data } = await db.from("wa_config").select("valor").eq("chave", SAUDE_CHAVE).maybeSingle();
  let atual: Record<string, unknown> = {};
  try { atual = data?.valor ? JSON.parse(data.valor) : {}; } catch { atual = {}; }
  const falhas = (Number(atual.falhas_seguidas) || 0) + 1;
  await registrarSaude(db, { falhas_seguidas: falhas, ultimo_erro: motivo });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST" && req.method !== "GET") return resp(405, { erro: "metodo" });
  if (!GITHUB_TOKEN) { await falhou(db, "token_ausente"); return resp(503, { erro: "token_ausente" }); }

  const { data: cfg } = await db.from("wa_config").select("valor").eq("chave", CURSOR_CHAVE).maybeSingle();
  const cursor = cfg?.valor ?? "1970-01-01T00:00:00Z";

  const { data: pendentes, error: erroPendentes } = await db.from("wa_produto_fotos")
    .select("product_id,hash,atualizado_em").gt("atualizado_em", cursor).order("atualizado_em").limit(LOTE);
  if (erroPendentes) { console.error("listar pendentes", erroPendentes.message); await falhou(db, "listar: " + erroPendentes.message); return resp(500, { erro: "listar" }); }
  // Sem fotos pendentes é uma rodada "ok" (nada pra fazer), não uma falha — conta como sinal de vida.
  if (!pendentes?.length) { await registrarSaude(db, { ultimo_sucesso: new Date().toISOString(), falhas_seguidas: 0, ultimo_erro: null }); return resp(200, { ok: true, enviados: 0 }); }

  const itens: { id: number; webp: Uint8Array }[] = [];
  for (const p of pendentes) {
    const baixado = await db.storage.from("wa-produtos").download(`${p.product_id}.jpg`);
    if (baixado.error) { console.error("baixar foto", p.product_id, baixado.error.message); continue; }
    try {
      const bytes = new Uint8Array(await baixado.data.arrayBuffer());
      const img = await decodeJpeg(bytes);
      const webp = new Uint8Array(await encodeWebp(img, { quality: 78 }));
      itens.push({ id: p.product_id, webp });
    } catch (e) { console.error("converter foto", p.product_id, String(e)); }
  }
  if (!itens.length) { await falhou(db, "nenhuma_foto_convertida"); return resp(200, { ok: true, enviados: 0, aviso: "nenhuma_foto_convertida" }); }

  try {
    const ref = await gh(`/git/ref/heads/${BRANCH}`);
    const commitBase = ref.object.sha;
    const commitAtual = await gh(`/git/commits/${commitBase}`);
    const arvoreBase = commitAtual.tree.sha;

    const blobs = [];
    for (const it of itens) {
      let bin = ""; for (let i = 0; i < it.webp.length; i += 0x8000) bin += String.fromCharCode(...it.webp.subarray(i, i + 0x8000));
      const blob = await gh(`/git/blobs`, { method: "POST", body: JSON.stringify({ content: btoa(bin), encoding: "base64" }) });
      blobs.push({ path: `img/${it.id}.webp`, mode: "100644", type: "blob", sha: blob.sha });
    }
    const novaArvore = await gh(`/git/trees`, { method: "POST", body: JSON.stringify({ base_tree: arvoreBase, tree: blobs }) });
    const mensagem = itens.length === 1 ? `Foto do produto ${itens[0].id} (BOTFARMANUTRI)` : `Fotos de ${itens.length} produtos (BOTFARMANUTRI)`;
    const novoCommit = await gh(`/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message: mensagem, tree: novaArvore.sha, parents: [commitBase], committer: { name: "BOTFARMANUTRI", email: "botfarmanutri@users.noreply.github.com" } }),
    });
    await gh(`/git/refs/heads/${BRANCH}`, { method: "PATCH", body: JSON.stringify({ sha: novoCommit.sha }) });
  } catch (e) {
    console.error("commit no github", String(e));
    await falhou(db, "github: " + String(e).slice(0, 200));
    return resp(502, { erro: "github", detalhe: String(e).slice(0, 300) });
  }

  const agora = new Date().toISOString();
  const linhas = pendentes.filter((p) => itens.some((i) => i.id === p.product_id)).map((p) => ({ product_id: p.product_id, hash: p.hash, enviado_em: agora }));
  await db.from("wa_site_fotos_enviado").upsert(linhas, { onConflict: "product_id" });
  const maxAtualizado = pendentes.reduce((a, p) => (p.atualizado_em > a ? p.atualizado_em : a), cursor);
  await db.from("wa_config").upsert({ chave: CURSOR_CHAVE, valor: maxAtualizado }, { onConflict: "chave" });
  await registrarSaude(db, { ultimo_sucesso: agora, falhas_seguidas: 0, ultimo_erro: null });

  return resp(200, { ok: true, enviados: itens.length });
});
