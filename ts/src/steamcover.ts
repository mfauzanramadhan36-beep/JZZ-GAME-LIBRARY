// Sampul poster 2:3 dari Steam, dipotong pas ke ukuran kartu game
interface NativeImage { isEmpty(): boolean; getSize(): { width: number; height: number }; resize(o: object): NativeImage; crop(r: object): NativeImage; toDataURL(): string; toJPEG(q: number): Buffer; }
type Pembuat = { createFromBuffer(b: Buffer): NativeImage };
interface Aset { asset_url_format?: string; library_capsule?: string; library_capsule_2x?: string; }
interface Halaman { title: string; index: number; description?: string; thumbnail?: { source: string }; imageinfo?: { url?: string; thumburl?: string }[]; }
const CDN = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const W = 400, H = 600;

// Buffer gambar poster untuk appId Steam, atau null kalau game itu tidak punya poster
async function poster(appId: string | number, get: typeof fetch = fetch): Promise<Buffer | null> {
  const load = async (u: string): Promise<Buffer | null> => { const r = await get(u, { signal: AbortSignal.timeout(15000) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); if (r.status === 404) return null; throw new Error('gambar ' + r.status); };
  const direct = await load(`https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`);
  if (direct) return direct;
  // game baru menyimpan sampulnya di alamat berkode: tanyakan alamatnya ke Steam
  const q = { ids: [{ appid: +appId }], context: { language: 'english', country_code: 'US' }, data_request: { include_assets: true } };
  const r = await get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + encodeURIComponent(JSON.stringify(q)), { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('steam ' + r.status);
  const a = ((await r.json()) as { response?: { store_items?: { assets?: Aset }[] } }).response?.store_items?.[0]?.assets;
  const file = a && (a.library_capsule_2x || a.library_capsule);
  return file ? load(CDN + String(a.asset_url_format).replace('${FILENAME}', file)) : null;
}

// Sumber kedua untuk game di luar Steam: gambar kotak/logo dari artikel Wikipedia tentang game itu
const words = (v: unknown): string[] => String(v || '').replace(/\([^)]*\)/g, ' ').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || [];
async function wiki(name: string, get: typeof fetch = fetch): Promise<Buffer | null> {
  const headers = { 'User-Agent': 'JZZGameLibrary/2.6 (desktop game launcher)' };
  const u = 'https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=6&prop=pageimages%7Cdescription&piprop=thumbnail&pithumbsize=600&pilicense=any&gsrsearch=' + encodeURIComponent(name + ' video game');
  const r = await get(u, { headers, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('wikipedia ' + r.status);
  const want = words(name).join(' ');
  // judul artikel harus sama persis (supaya tidak terpasang sampul sekuel / game lain) dan artikelnya memang tentang game
  const hit = Object.values(((await r.json()) as { query?: { pages?: Record<string, Halaman> } }).query?.pages || {}).sort((a, b) => a.index - b.index)
    .find(p => p.thumbnail && /game|platform/i.test(p.description || '') && words(p.title).join(' ') === want);
  if (!hit) return null;
  const img = await get(hit.thumbnail!.source, { headers, signal: AbortSignal.timeout(15000) });
  if (!img.ok) throw new Error('gambar ' + img.status);
  return Buffer.from(await img.arrayBuffer());
}
// Logo judul (gambar tulisan nama game, latar transparan): Steam dulu, lalu berkas "logo" di artikel Wikipedia
async function logo(appId: string | number | null, name: string, get: typeof fetch = fetch): Promise<Buffer | null> {
  const headers = { 'User-Agent': 'JZZGameLibrary/2.6 (desktop game launcher)' };
  const grab = async (u: string): Promise<Buffer | null> => { const r = await get(u, { headers, signal: AbortSignal.timeout(15000) }); if (r.ok) return Buffer.from(await r.arrayBuffer()); if (r.status === 404) return null; throw new Error('gambar ' + r.status); };
  if (appId) { const b = await grab(`https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/logo.png`); if (b) return b; }
  const u = 'https://en.wikipedia.org/w/api.php?action=query&format=json&generator=images&redirects=1&gimlimit=50&prop=imageinfo&iiprop=url&iiurlwidth=600&titles=' + encodeURIComponent(name);
  const r = await get(u, { headers, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('wikipedia ' + r.status);
  const want = words(name);
  // nama berkas harus memuat semua kata judul DAN kata "logo" (logo Commons, Wikipedia, dsb. tidak ikut)
  const hit = Object.values(((await r.json()) as { query?: { pages?: Record<string, Halaman> } }).query?.pages || {}).find(p => {
    const t = words(String(p.title).replace(/^File:|\.\w+$/g, '')), flat = t.join('');
    return flat.includes('logo') && want.length && want.every(x => flat.includes(x));
  });
  const src = hit && hit.imageinfo && (hit.imageinfo[0]?.thumburl || hit.imageinfo[0]?.url);
  return src ? grab(src) : null;
}
// Singkatan yang umum dipakai sebagai nama game
const ALIAS: Record<string, string> = { gta: 'Grand Theft Auto', rdr: 'Red Dead Redemption', cod: 'Call of Duty' };
const ROMAN: Record<string, string> = { 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI' };
const fullName = (n: unknown): string => String(n).replace(/^(gta|rdr|cod)\b(?:\s+([2-6])\b)?/i, (_: string, a: string, num?: string) => ALIAS[a.toLowerCase()] + (num ? ' ' + ROMAN[num] : ''));
function fitLogo(nativeImage: Pembuat, buf: Buffer): string {
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return '';
  const { width, height } = img.getSize(), k = Math.min(1, 600 / width, 240 / height);
  return img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' }).toDataURL();
}
// Poster dipotong pas 2:3; gambar yang bentuknya jauh berbeda (logo) dibiarkan utuh, aplikasi menampilkannya di atas latar blur
function fit(nativeImage: Pembuat, buf: Buffer): string {
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return '';
  const { width, height } = img.getSize(), ratio = width / height;
  if (ratio < 0.55 || ratio > 0.85) {
    const k = Math.min(1, W / width, H / height);
    return img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' }).toDataURL();
  }
  const cw = Math.min(width, Math.round(height * W / H)), ch = Math.min(height, Math.round(width * H / W));
  const out = img.crop({ x: Math.floor((width - cw) / 2), y: Math.floor((height - ch) / 2), width: cw, height: ch }).resize({ width: W, height: H, quality: 'best' });
  return 'data:image/jpeg;base64,' + out.toJPEG(82).toString('base64');
}
// Hanya hasil pencarian yang namanya cukup persis (lihat skor steamFind)
const sure = (c: { score: number }): boolean => c.score >= 2.6 || (c.score >= 1.75 && c.score < 2);
export = { fullName, logo, fitLogo, poster, wiki, fit, sure, W, H };
