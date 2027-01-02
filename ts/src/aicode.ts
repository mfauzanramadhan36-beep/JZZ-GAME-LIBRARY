// Penulis kode dengan AI. Kunci API milik pengguna: "sk-ant-..." = Claude (Anthropic), selain itu = Google Gemini.
interface Pesan { role: 'user' | 'assistant'; content: string; }
interface Kode { note: string; lang: string; code: string; }
const RULES = 'Kamu asisten pemrograman. Buat kode lengkap yang langsung bisa dijalankan sesuai perintah, dalam bahasa pemrograman apa pun. '
  + 'Jika diminta membuat web dan bahasanya tidak disebut, buat SATU file HTML berisi CSS dan JavaScript. '
  + 'Jawab dengan penjelasan singkat dalam bahasa pengguna, lalu kode di dalam blok ```bahasa. Utamakan satu blok.';
const GEMINI = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];   // model kedua dipakai kalau yang pertama penuh/tidak tersedia

// Ambil blok kode terbesar dari jawaban
function split(text: string): Kode {
  const re = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g;
  let best: { lang: string; code: string; all: string } | null = null, m: RegExpExecArray | null;
  while ((m = re.exec(text))) if (!best || m[2].length > best.code.length) best = { lang: m[1].toLowerCase(), code: m[2], all: m[0] };
  if (!best) return { note: '', lang: '', code: text.trim() };
  return { note: text.replace(best.all, '').trim(), lang: best.lang, code: best.code };
}

async function ask(key: string, messages: Pesan[], get: typeof fetch = fetch) {
  const sig = () => AbortSignal.timeout(240000);
  const fail = (s: number): Error => new Error(s === 401 || s === 403 ? 'Kunci API ditolak. Periksa lagi kuncinya.' : s === 429 ? 'Batas pemakaian tercapai. Coba lagi nanti.' : 'Layanan AI bermasalah (kode ' + s + ').');
  let out = '', cut = false;
  if (key.startsWith('sk-ant-')) {
    const r = await get('https://api.anthropic.com/v1/messages', { method: 'POST', signal: sig(),
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: 'claude-sonnet-5-6', max_tokens: 16000, system: RULES, messages }) });
    if (!r.ok) throw fail(r.status);
    const d = (await r.json()) as { content?: { text?: string }[]; stop_reason?: string };
    out = (d.content || []).map(c => c.text || '').join(''); cut = d.stop_reason === 'max_tokens';
  } else {
    const body = JSON.stringify({ systemInstruction: { parts: [{ text: RULES }] },
      contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) });
    let r!: Response;
    for (const model of GEMINI) {
      r = await get(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: sig(),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body });
      if (r.ok || ![404, 429, 500, 503].includes(r.status)) break;
    }
    if (!r.ok) throw r.status === 400 ? new Error('Permintaan ditolak. Biasanya kunci API salah.') : fail(r.status);
    interface Kandidat { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string; }
    const c: Kandidat = (((await r.json()) as { candidates?: Kandidat[] }).candidates || [])[0] || {};
    out = (c.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(''); cut = c.finishReason === 'MAX_TOKENS';
  }
  if (!out.trim()) throw new Error('AI tidak memberi jawaban. Coba ubah perintahnya.');
  return { raw: out, cut, ...split(out) };
}
export = { ask, split };
