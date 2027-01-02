// Data untuk Halaman Game: informasi toko, konten terkait (DLC, trailer, screenshot), berita dan catatan pembaruan.
// Sumber: API publik Steam (tanpa kunci). Game non-Steam dicocokkan lewat nama. Hasil disimpan di cache supaya tetap
// tampil saat offline. Modul ini murni Node (tanpa Electron) supaya mudah diuji.
import fs = require('fs');
import path = require('path');
// Jawaban Steam tidak punya skema resmi, jadi data mentahnya sengaja bertipe any
type Mentah = any;
type Penulis = (berkas: string, isi: string) => void;
interface Entri { info?: ReturnType<typeof normInfo>; tInfo?: number; dlc?: unknown[]; news?: unknown[]; tNews?: number; rev?: unknown; ply?: number | null; t?: number; }
interface Simpanan { v: number; map: Record<string, any>; apps: Record<string, Entri>; }
interface GameToko { id: string | number; name: string; store?: string; appId?: string | number; }

const UA = { 'User-Agent': 'GameLibrary/1.0' };
const TTL_INFO = 24 * 36e5, TTL_NEWS = 36e5, MAX_APPS = 40;
const jget = async (u: string, ms = 15000): Promise<Mentah> => {
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};
const norm = (s: unknown) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// ---------- Teks: BBCode / HTML Steam -> teks polos (selalu ditampilkan lewat textContent, jadi aman) ----------
const ENT: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'", hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const unent = (s: unknown) => String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } catch { return ''; } }
  const v = ENT[e.toLowerCase()]; return v === undefined ? m : v;
});
function plain(s: unknown, max?: number) {
  let t = String(s || '');
  t = t.replace(/\[img\][\s\S]*?\[\/img\]/gi, '').replace(/<img\b[^>]*>/gi, '')
    .replace(/\[previewyoutube=[^\]]*\][\s\S]*?\[\/previewyoutube\]/gi, '').replace(/\[(?:video|youtube|steamvideo)[^\]]*\][\s\S]*?\[\/(?:video|youtube|steamvideo)\]/gi, '')
    .replace(/\[\/?(?:h[1-6])\]/gi, '\n\n').replace(/<\/?h[1-6][^>]*>/gi, '\n\n')
    .replace(/\[\*\]|<li[^>]*>/gi, '\n• ').replace(/\[\/?(?:list|olist)[^\]]*\]|<\/?[uo]l[^>]*>/gi, '\n')
    .replace(/\[\/p\]|<\/p>|<br\s*\/?>|<\/li>|\[\/?hr\]|<hr[^>]*>/gi, '\n')
    .replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, '$1')
    .replace(/\[\/?[a-z0-9*]+(?:=[^\]]*)?\]/gi, '')   // sisa tag BBCode: [b] [i] [u] [quote] [spoiler] [table] ...
    .replace(/<[^>]*>/g, '');
  t = unent(t).replace(/\{STEAM_CLAN_IMAGE\}\S*/g, '').replace(/[ \t\u00a0]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return max && t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t;
}
// Gambar pertama dalam artikel berita (hanya https dari CDN Steam) untuk thumbnail
function firstImg(c: unknown) {
  const s = String(c || '');
  let m = /\[img\]\{STEAM_CLAN_IMAGE\}(\/[^\[\s]+)\[\/img\]/i.exec(s);
  if (m) return 'https://clan.fastly.steamstatic.com/images' + m[1];
  m = /\[img\](https:\/\/[^\[\s]+)\[\/img\]/i.exec(s) || /<img[^>]+src="(https:\/\/[^"]+)"/i.exec(s);
  if (m) { try { const h = new URL(m[1]).hostname; if (/(?:steamstatic\.com|akamaihd\.net|steamusercontent\.com)$/i.test(h)) return m[1]; } catch {} }
  return '';
}
const https = (u: unknown) => { const s = String(u || '').replace(/^http:\/\//i, 'https://'); return /^https:\/\//i.test(s) ? s : ''; };

// ---------- Cache di berkas ----------
let C: Simpanan | null = null, file = '', write: Penulis = () => {};
function init(f: string, writer: Penulis) { file = f; write = writer; }
function cache(): Simpanan {
  if (C) return C;
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); C = j && j.apps ? j : null; } catch { C = null; }
  if (!C) C = { v: 1, map: {}, apps: {} };
  C.map = C.map || {};
  return C;
}
function saveCache() {
  const c = cache(), ids = Object.keys(c.apps);
  if (ids.length > MAX_APPS) ids.sort((a, b) => (c.apps[b].t || 0) - (c.apps[a].t || 0)).slice(MAX_APPS).forEach(k => delete c.apps[k]);
  try { write(file, JSON.stringify(c)); } catch {}
}

// ---------- Cocokkan game ke ID Steam ----------
async function searchSteam(name: string) {   // kandidat game Steam, yang paling mirip di depan
  const q = String(name || '').replace(/[\[(].*?[\])]/g, ' ').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!q) return [];
  const vars = [...new Set([q, q.replace(/[:\u2013\u2014\u2122\u00ae\u00a9]/g, ' ').replace(/\s+/g, ' ').trim(), q.split(/\s*[:\u2013\u2014]\s*/)[0].trim()].filter(x => x.length > 1))];
  for (const v of vars) {
    try {
      const s = await jget(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=ID`);
      const apps = (s.items || []).filter((x: Mentah) => x && x.id && x.type !== 'sub' && x.type !== 'bundle');
      if (apps.length) {
        const n = norm(q), sc = (x: Mentah) => { const m = norm(x.name); return m === n ? 3 : (m.includes(n) || n.includes(m)) && Math.min(m.length, n.length) > 3 ? 2 : 1; };
        return apps.sort((a: Mentah, b: Mentah) => sc(b) - sc(a)).map((x: Mentah) => ({ id: String(x.id), name: String(x.name || ''), score: sc(x) }));
      }
    } catch {}
  }
  return [];
}
// Mengembalikan { appId, via } atau { appId: '' } bila tidak ada kecocokan yang meyakinkan
async function resolve(g: GameToko) {
  const c = cache();
  const man = c.map['g:' + g.id];
  if (man !== undefined) return { appId: man, via: 'manual' };   // '' = sengaja dilepas dari Steam
  if (g.store === 'steam' && /^\d+$/.test(String(g.appId || ''))) return { appId: String(g.appId), via: 'steam' };
  const key = 'n:' + norm(g.name), hit = c.map[key];
  if (hit !== undefined && (hit || Date.now() - (c.map[key + ':t'] || 0) < 7 * 864e5)) return { appId: hit, via: hit ? 'match' : '' };
  const cand = await searchSteam(g.name), best = cand.find((x: { score: number }) => x.score >= 2);   // hanya nama yang sama persis / saling memuat
  c.map[key] = best ? best.id : ''; c.map[key + ':t'] = Date.now(); saveCache();
  return { appId: best ? best.id : '', via: best ? 'match' : '' };
}
function link(gameId: string | number, appId?: string) {
  const c = cache(), id = String(appId || '');
  if (id && !/^\d+$/.test(id)) return false;
  c.map['g:' + gameId] = id;   // '' = jangan cocokkan dengan Steam sama sekali
  saveCache();
  return true;
}
function unlink(gameId: string | number) { const c = cache(); delete c.map['g:' + gameId]; saveCache(); }

// ---------- Ambil dan normalkan data ----------
const strs = (a: unknown) => (Array.isArray(a) ? a : []).map((x: unknown) => String(x || '').trim()).filter(Boolean);
function normInfo(d: Mentah, id: string) {
  const o = d.price_overview, rq = (r: Mentah) => r && (typeof r === 'object' && !Array.isArray(r)) ? { min: plain(r.minimum, 900), rec: plain(r.recommended, 900) } : null;
  const shots = (d.screenshots || []).slice(0, 12).map((s: Mentah) => ({ th: https(s.path_thumbnail), full: https(s.path_full) })).filter((s: { th: string; full: string }) => s.th && s.full);
  const movies = (d.movies || []).slice(0, 5).map((m: Mentah) => {
    const pick = (o: Mentah) => o && (o.max || o['480']);
    return { id: String(m.id), name: plain(m.name, 80), th: https(m.thumbnail), url: https(pick(m.mp4) || pick(m.webm)) };
  }).filter((m: { th: string }) => m.th);
  return {
    id, name: plain(d.name, 120), type: String(d.type || ''),
    short: plain(d.short_description, 600), about: plain(d.about_the_game || d.detailed_description, 2200),
    devs: strs(d.developers).slice(0, 4), pubs: strs(d.publishers).slice(0, 4),
    rel: d.release_date ? { date: String(d.release_date.date || '').slice(0, 40), soon: !!d.release_date.coming_soon } : null,
    genres: (d.genres || []).map((x: Mentah) => plain(x.description, 30)).filter(Boolean).slice(0, 6),
    feats: (d.categories || []).map((x: Mentah) => plain(x.description, 40)).filter(Boolean).slice(0, 10),
    meta: d.metacritic && d.metacritic.score ? { score: +d.metacritic.score, url: https(d.metacritic.url) } : null,
    recs: d.recommendations ? +d.recommendations.total || 0 : 0,
    ach: d.achievements ? +d.achievements.total || 0 : 0,
    header: https(d.header_image), site: https(d.website),
    free: !!d.is_free,
    price: o ? { init: +o.initial || 0, fin: +o.final || 0, disc: +o.discount_percent || 0, txt: plain(o.final_formatted, 30), initTxt: plain(o.initial_formatted, 30) } : null,
    langs: plain(d.supported_languages, 400), plat: d.platforms ? Object.keys(d.platforms).filter((k: string) => d.platforms[k]) : [],
    req: rq(d.pc_requirements), shots, movies,
    dlc: (d.dlc || []).map(String).filter((x: string) => /^\d+$/.test(x)).slice(0, 40)
  };
}
async function fetchInfo(id: string) {
  const j = await jget(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=id&l=indonesian`);
  const e = j && j[id];
  if (!e || !e.success || !e.data) throw new Error('kosong');
  return normInfo(e.data, id);
}
async function fetchDlc(ids: string[]) {   // nama, gambar, dan harga DLC (maksimal 12, beberapa sekaligus)
  const list = ids.slice(0, 12), out = new Array(list.length).fill(null);
  let k = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (k < list.length) {
      const n = k++;
      try {
        const j = await jget(`https://store.steampowered.com/api/appdetails?appids=${list[n]}&cc=id&l=indonesian&filters=basic,price_overview`, 12000);
        const e = j && j[list[n]], d = e && e.success && e.data;
        if (d && d.name) {
          const o = d.price_overview, nm = plain(d.name, 100);
          out[n] = { id: list[n], name: nm, img: https(d.header_image), free: !!d.is_free, price: o ? plain(o.final_formatted, 30) : '', disc: o ? +o.discount_percent || 0 : 0,
            kind: d.type === 'music' || /soundtrack|\bOST\b/i.test(nm) ? 'music' : 'dlc' };
        }
      } catch {}
    }
  }));
  return out.filter(Boolean);
}
const PATCH_RE = /\b(patch|hotfix|hot fix|update|changelog|change log|release notes|fix(es)?|pembaruan|v?\d+\.\d+(\.\d+)?)\b/i;
async function fetchNews(id: string) {
  const base = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${id}&count=25&maxlength=0&format=json`;
  let items: Mentah[] = [];
  try { items = ((await jget(base + '&feeds=steam_community_announcements')).appnews || {}).newsitems || []; } catch {}
  if (!items.length) { try { items = ((await jget(base)).appnews || {}).newsitems || []; } catch {} }
  return items.slice(0, 15).map((n: Mentah) => {
    const tags = Array.isArray(n.tags) ? n.tags.map(String) : [], title = plain(n.title, 160);
    return {
      gid: String(n.gid || ''), title, url: https(n.url), date: (+n.date || 0) * 1000, label: plain(n.feedlabel || '', 40), author: plain(n.author || '', 40),
      patch: tags.includes('patchnotes') || PATCH_RE.test(title), img: firstImg(n.contents), text: plain(n.contents, 3500)
    };
  }).filter((n: { title: string }) => n.title);
}
async function fetchReviews(id: string) {
  const j = await jget(`https://store.steampowered.com/appreviews/${id}?json=1&language=all&purchase_type=all&num_per_page=0`, 12000), q = j && j.query_summary;
  return q && q.total_reviews ? { desc: String(q.review_score_desc || ''), pos: +q.total_positive || 0, neg: +q.total_negative || 0, total: +q.total_reviews || 0 } : null;
}
async function fetchPlayers(id: string) {
  const j = await jget(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${id}`, 10000);
  return j && j.response && j.response.result === 1 ? +j.response.player_count || 0 : null;
}

// Gabungan data satu game. Cache dipakai selama masih segar; kalau jaringan gagal, data lama tetap ditampilkan (stale).
async function get(appId: string, force?: boolean) {
  const c = cache(), now = Date.now();
  let e = c.apps[appId];
  const infoOld = !e || !e.info || now - (e.tInfo || 0) > TTL_INFO, newsOld = !e || now - (e.tNews || 0) > TTL_NEWS;
  if (!force && !infoOld && !newsOld) return { ...e, stale: false };
  e = e || {};
  let failed = 0;
  const tasks: Promise<unknown>[] = [];
  if (force || infoOld) tasks.push(fetchInfo(appId).then(async info => {
    e.info = info; e.tInfo = now;
    e.dlc = info.dlc.length ? await fetchDlc(info.dlc).catch(() => e.dlc || []) : [];
  }).catch(() => { failed++; }));
  if (force || newsOld) {
    tasks.push(fetchNews(appId).then(n => { e.news = n; }).catch(() => { failed++; }));
    tasks.push(fetchReviews(appId).then(r => { e.rev = r; }).catch(() => {}));
    tasks.push(fetchPlayers(appId).then(p => { e.ply = p; }).catch(() => {}));
  }
  await Promise.all(tasks);
  if (!e.info && !(e.news && e.news.length)) throw new Error('gagal');
  if (!failed) e.tNews = now; else if (!e.tNews) e.tNews = 0;
  e.t = now;
  c.apps[appId] = e; saveCache();
  return { ...e, stale: failed > 0 };
}

module.exports = { init, resolve, link, unlink, get, searchSteam, plain };
