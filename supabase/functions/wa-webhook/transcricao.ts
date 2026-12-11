// Transcrição de áudio do cliente (Whisper large-v3 na Groq, plano gratuito). Sem GROQ_API_KEY a função não faz nada.
const DICA = "Conversa por WhatsApp com uma farmácia de Montes Claros. Pedidos de remédios e produtos: dipirona, paracetamol, ibuprofeno, amoxicilina, losartana, omeprazol, dorflex, neosaldina, Sonrisal, Lacto Purga, vitamina C, fralda, protetor solar. Entrega e retirada.";
const MAX_BYTES = 4 * 1024 * 1024; // ~ alguns minutos de áudio do WhatsApp

export async function transcrever(bytes: Uint8Array, mime: string, chave: string, chamar: typeof fetch = fetch): Promise<string | null> {
  if (!chave || !bytes.length || bytes.length > MAX_BYTES) return null;
  const ext = mime.includes("mpeg") ? "mp3" : mime.includes("mp4") ? "m4a" : mime.includes("aac") ? "aac" : mime.includes("amr") ? "amr" : "ogg";
  const f = new FormData();
  f.append("file", new Blob([bytes], { type: mime }), `audio.${ext}`);
  f.append("model", "whisper-large-v3");
  f.append("language", "pt");
  f.append("temperature", "0");
  f.append("response_format", "json");
  f.append("prompt", DICA);
  try {
    const r = await chamar("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${chave}` }, body: f });
    if (!r.ok) { console.error("transcricao", r.status, (await r.text()).slice(0, 200)); return null; }
    const j = await r.json();
    const t = String(j.text ?? "").replace(/\s+/g, " ").trim();
    // o Whisper às vezes "alucina" a própria dica quando o áudio é só ruído/silêncio
    if (!t || t === DICA.slice(0, t.length) || t.length < 2) return null;
    return t.slice(0, 1000);
  } catch (e) { console.error("transcricao erro", String(e)); return null; }
}
