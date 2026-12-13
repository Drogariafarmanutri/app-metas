// Liberação de versões para a PRODUÇÃO (botão "Liberar" da tela /atendimento/liberar/).
// SÓ funciona no projeto de TESTES (segredo LIBERAR_ATIVO=1); na produção responde 404.
// Cada mudança é um Pull Request aberto para a branch main. "Liberar" = juntar o PR na main (a produção publica sozinha).
// "Desfazer" = o GitHub cria o PR de reversão da mudança e a função o aplica.
// Quem pode: somente gerentes do painel (a função confere o login na PRODUÇÃO com wa_eh_gerente).
// Segredo necessário: GITHUB_TOKEN (token do GitHub criado pelo dono; nunca vai para o navegador).
const ATIVO = Deno.env.get("LIBERAR_ATIVO") === "1";
const GH_TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";
const REPO = "Drogariafarmanutri/app-metas";
const PROD_URL = "https://pfhkysaprroqgfbzrgsr.supabase.co";
const PROD_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBmaGt5c2FwcnJvcWdmYnpyZ3NyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwNTUyNDEsImV4cCI6MjEwODYzMTI0MX0.1qruKa3F6IFEoyjqwLn1UBMNRHOZFtIWxBLFIOIdHVA"; // chave pública (a mesma de config.js)
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function gh(caminho: string, init: RequestInit = {}): Promise<{ status: number; dados: any }> {
  const r = await fetch(`https://api.github.com${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "wa-liberar", ...(init.headers ?? {}) },
  });
  const dados = await r.json().catch(() => ({}));
  return { status: r.status, dados };
}

// Confere o login na PRODUÇÃO e se é gerente. Devolve o e-mail (para o registro) ou null.
async function gerente(auth: string | null): Promise<string | null> {
  if (!auth?.startsWith("Bearer ")) return null;
  const h = { apikey: PROD_ANON, Authorization: auth, "Content-Type": "application/json" };
  const [u, g] = await Promise.all([
    fetch(`${PROD_URL}/auth/v1/user`, { headers: h }),
    fetch(`${PROD_URL}/rest/v1/rpc/wa_eh_gerente`, { method: "POST", headers: h, body: "{}" }),
  ]);
  if (!u.ok || !g.ok || (await g.json()) !== true) return null;
  return (await u.json())?.email ?? "gerente";
}

type Item = { numero: number; titulo: string; descricao: string; ramo: string; autor: string; criado_em: string; emTeste: boolean; arquivos: { nome: string; mais: number; menos: number }[]; conflito: boolean; draft: boolean };

async function pendentes(): Promise<Item[]> {
  const { dados } = await gh(`/repos/${REPO}/pulls?state=open&base=main&per_page=30`);
  if (!Array.isArray(dados)) throw new Error("não consegui ler os PRs do GitHub (confira o GITHUB_TOKEN)");
  return await Promise.all(dados.map(async (p: any): Promise<Item> => {
    const [cmp, files, det] = await Promise.all([
      gh(`/repos/${REPO}/compare/staging...${p.head.sha}`),
      gh(`/repos/${REPO}/pulls/${p.number}/files?per_page=100`),
      gh(`/repos/${REPO}/pulls/${p.number}`),
    ]);
    return {
      numero: p.number, titulo: p.title, descricao: String(p.body ?? "").replace(/🤖.*$/s, "").trim().slice(0, 600), ramo: p.head.ref,
      autor: p.user?.login ?? "", criado_em: p.created_at, draft: !!p.draft,
      emTeste: cmp.status === 200 && cmp.dados.ahead_by === 0,
      arquivos: Array.isArray(files.dados) ? files.dados.map((f: any) => ({ nome: f.filename, mais: f.additions, menos: f.deletions })) : [],
      conflito: det.dados?.mergeable === false,
    };
  }));
}

async function liberadas() {
  const { dados } = await gh(`/repos/${REPO}/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=40`);
  if (!Array.isArray(dados)) return [];
  const fechados = dados.filter((p: any) => p.merged_at);
  const reversoes = fechados.filter((p: any) => String(p.title).startsWith('Revert "'));
  return fechados.filter((p: any) => !String(p.title).startsWith('Revert "')).slice(0, 15).map((p: any) => {
    const rev = reversoes.find((r: any) => r.title === `Revert "${p.title}"` && r.merged_at > p.merged_at);
    return { numero: p.number, titulo: p.title, ramo: p.head.ref, liberada_em: p.merged_at, desfeita: !!rev, reversao: rev?.number ?? null };
  });
}

async function juntar(numero: number, titulo: string) {
  const m = await gh(`/repos/${REPO}/pulls/${numero}/merge`, { method: "PUT", body: JSON.stringify({ merge_method: "squash", commit_title: titulo }) });
  if (m.status === 200) return { ok: true, sha: m.dados.sha };
  if (m.status === 405 || m.status === 409) return { ok: false, erro: "A mudança conflita com o que já está na produção (ou os testes do GitHub ainda não terminaram). Peça ao Claude para atualizar a mudança." };
  return { ok: false, erro: `GitHub recusou (${m.status}): ${m.dados?.message ?? ""}` };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (!ATIVO) return new Response("not found", { status: 404 });
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  if (!GH_TOKEN) return json({ erro: "Falta o segredo GITHUB_TOKEN neste projeto." }, 500);
  const quem = await gerente(req.headers.get("authorization"));
  if (!quem) return json({ erro: "Acesso restrito aos gerentes. Entre de novo." }, 403);
  let b: any;
  try { b = await req.json(); } catch { return json({ erro: "json inválido" }, 400); }

  try {
    if (b.acao === "listar") return json({ pendentes: await pendentes(), liberadas: await liberadas() });

    const numero = Number(b.numero);
    if (!Number.isInteger(numero) || numero <= 0) return json({ erro: "número inválido" }, 400);
    const { status, dados: p } = await gh(`/repos/${REPO}/pulls/${numero}`);
    if (status !== 200 || p.base?.ref !== "main") return json({ erro: "PR não encontrado." }, 404);

    if (b.acao === "liberar") {
      if (p.state !== "open" || p.merged_at) return json({ erro: "Essa mudança já foi liberada ou fechada." }, 409);
      const cmp = await gh(`/repos/${REPO}/compare/staging...${p.head.sha}`);
      if (!(cmp.status === 200 && cmp.dados.ahead_by === 0)) return json({ erro: "Essa mudança ainda não está no ambiente de testes. Teste antes de liberar." }, 409);
      const r = await juntar(numero, `${p.title} (#${numero})`);
      if (r.ok) await gh(`/repos/${REPO}/issues/${numero}/comments`, { method: "POST", body: JSON.stringify({ body: `Liberada para produção por ${quem} pelo painel.` }) });
      return json(r, r.ok ? 200 : 409);
    }

    if (b.acao === "desfazer") {
      if (!p.merged_at) return json({ erro: "Essa mudança não foi liberada." }, 409);
      const jaDesfeita = (await liberadas()).find((x) => x.numero === numero)?.desfeita;
      if (jaDesfeita) return json({ erro: "Essa mudança já foi desfeita." }, 409);
      const q = await fetch("https://api.github.com/graphql", {
        method: "POST", headers: { Authorization: `Bearer ${GH_TOKEN}`, "Content-Type": "application/json", "User-Agent": "wa-liberar" },
        body: JSON.stringify({ query: "mutation($id:ID!,$t:String!){revertPullRequest(input:{pullRequestId:$id,title:$t}){revertPullRequest{number}}}", variables: { id: p.node_id, t: `Revert "${p.title}"` } }),
      });
      const g = await q.json().catch(() => ({}));
      const n = g?.data?.revertPullRequest?.revertPullRequest?.number;
      if (!n) return json({ erro: `Não consegui criar a reversão: ${JSON.stringify(g?.errors ?? g).slice(0, 300)}` }, 502);
      const r = await juntar(n, `Revert "${p.title}" (#${n})`);
      if (r.ok) await gh(`/repos/${REPO}/issues/${numero}/comments`, { method: "POST", body: JSON.stringify({ body: `Desfeita por ${quem} pelo painel (reversão #${n}).` }) });
      return json(r.ok ? { ok: true, reversao: n, sha: r.sha } : { ...r, reversao: n }, r.ok ? 200 : 409);
    }

    if (b.acao === "liberar_de_novo") { // reabre como novo PR uma mudança que foi desfeita
      if (!p.merged_at) return json({ erro: "Essa mudança não foi liberada." }, 409);
      const novo = await gh(`/repos/${REPO}/pulls`, { method: "POST", body: JSON.stringify({ title: p.title, head: p.head.ref, base: "main", body: `${String(p.body ?? "").replace(/🤖.*$/s, "").trim()}\n\n(Reaberta a partir de #${numero}.)` }) });
      if (novo.status !== 201) return json({ erro: `Não consegui reabrir: ${novo.dados?.message ?? novo.status}` }, 409);
      return json({ ok: true, novo: novo.dados.number });
    }
    return json({ erro: "ação desconhecida" }, 400);
  } catch (e) {
    return json({ erro: String((e as Error).message ?? e) }, 500);
  }
});
