// Sampul lagu otomatis menurut judul (iTunes Search API: gratis, tanpa akun). Murni Node supaya mudah diuji.
interface Lagu { name?: string; artist?: string; }
interface Hasil { trackName?: string; artistName?: string; artworkUrl100?: string; }
const clean = (v: unknown): string => String(v || '')
  .replace(/[\(\[（【][^\)\]）】]*[\)\]）】]/g, ' ')
  .replace(/\b(official|music video|lyric video|lyrics?|lirik|video klip|audio|mv|hd|hq|4k)\b/gi, ' ')
  .replace(/\b(feat|ft|featuring)\b\.?.*$/i, ' ')
  .split('|')[0].replace(/_/g, ' ').replace(/\s{2,}/g, ' ').trim();
const words = (v: unknown): string[] => clean(v).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+/gu) || [];
const inside = (a: string[], set: Set<string>): boolean => a.length > 0 && a.every(w => set.has(w));

// Hasil yang judul (dan artisnya) benar-benar cocok; lebih baik tanpa sampul daripada sampul yang salah
function pick(t: Lagu, results?: Hasil[]): string {
  const all = new Set([...words(t.name), ...words(t.artist)]), artist = words(t.artist), name = words(t.name);
  for (const r of results || []) {
    const rt = words(r.trackName), ra = words(r.artistName);
    if (!r.artworkUrl100 || !inside(rt, all)) continue;
    const artistOk = ra.some(w => all.has(w));
    if (artist.length ? artistOk : artistOk || (name.length >= 2 && inside(name, new Set(rt)))) return r.artworkUrl100.replace('100x100', '600x600');
  }
  return '';
}

// Buffer gambar, atau null kalau tidak ketemu. Melempar kesalahan kalau internet/layanan bermasalah.
async function find(t: Lagu, get: typeof fetch = fetch): Promise<Buffer | null> {
  const term = `${clean(t.artist)} ${clean(t.name)}`.trim();
  if (!term) return null;
  const sig = () => AbortSignal.timeout(9000);
  const r = await get('https://itunes.apple.com/search?media=music&entity=song&limit=10&country=ID&term=' + encodeURIComponent(term), { signal: sig() });
  if (!r.ok) throw new Error('itunes ' + r.status);
  const url = pick(t, ((await r.json()) as { results?: Hasil[] }).results);
  if (!url) return null;
  const img = await get(url, { signal: sig() });
  if (!img.ok) throw new Error('gambar ' + img.status);
  return Buffer.from(await img.arrayBuffer());
}
export = { clean, pick, find };
