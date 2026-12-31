const { app, session, BrowserWindow, WebContentsView, Tray, desktopCapturer, screen, Notification, globalShortcut, Menu, ipcMain, dialog, shell, nativeImage, nativeTheme } = require('electron');
const { Readable } = require('stream'), { pipeline } = require('stream/promises');
const music = require('./music');
const launchers = require('./launchers');
const roblox = require('./roblox');
const songart = require('./songart');
const gamesize = require('./gamesize');
const steamcover = require('./steamcover');
const aicode = require('./aicode');
const hub = require('./hub');

// Render lebih mulus: raster lewat GPU, salinan tekstur tanpa copy, dan matikan perhitungan oklusi jendela Windows
// (perhitungan itu kadang membuat video/animasi tersendat saat jendela sebagian tertutup)
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const path = require('path'), fs = require('fs'), { spawn, spawnSync, execFile, execFileSync } = require('child_process'), { pathToFileURL, fileURLToPath } = require('url');

const db = () => path.join(app.getPath('userData'), 'games.json');
// Urutan: favorit dulu, lalu yang terakhir dimainkan
// Urutan Beranda: favorit dulu, lalu sesuai pilihan di Pengaturan
const cmpHome = (a, b) => {
  const f = (!!b.fav - !!a.fav);
  if (f) return f;
  if (prefs.sortHome === 'name') return a.name.localeCompare(b.name, 'id');
  if (prefs.sortHome === 'added') return (b.added || 0) - (a.added || 0);
  return (b.last || 0) - (a.last || 0);
};
const miss = {};   // id -> file game hilang (dicek di latar belakang, tidak menahan startup)
let cache = null;
// Tulis lewat berkas sementara lalu ganti nama: kalau aplikasi/komputer mati di tengah penulisan, berkas lama tetap utuh
function writeAtomic(f, data) {
  const t = f + '.tmp';
  fs.writeFileSync(t, data);
  try { fs.renameSync(t, f); }
  catch { try { fs.copyFileSync(t, f); fs.unlinkSync(t); } catch {} }   // Windows kadang menolak rename (antivirus): salin langsung
}
// Baca library. Kalau berkas rusak: simpan salinannya, lalu pulihkan dari .bak atau cadangan harian (jangan langsung dianggap kosong dan ditimpa)
const raw = () => {
  if (cache) return cache;
  const f = db(), rd = p => { try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); return Array.isArray(j) ? j : null; } catch { return null; } };
  let j = rd(f), recovered = false;
  if (!j && fs.existsSync(f)) {
    try { fs.copyFileSync(f, f.replace(/\.json$/, '') + `.rusak-${Date.now()}.json`); } catch {}
    j = rd(f + '.bak');
    if (!j) {
      try {
        const d = backupDir();
        for (const n of fs.readdirSync(d).filter(n => /^library-.*\.json$/.test(n)).sort().reverse()) { j = rd(path.join(d, n)); if (j) break; }
      } catch {}
    }
    recovered = !!j;
  }
  cache = j || [];
  try { if (recovered) writeAtomic(f, JSON.stringify(cache)); else if (j) fs.copyFileSync(f, f + '.bak'); } catch {}   // .bak = salinan sehat terakhir (sekali per sesi)
  return cache;
};
const load = () => raw().slice().sort(cmpHome).map(g => ({ ...g, missing: !!miss[g.id] }));
const save = l => { cache = l.map(({ missing, ...g }) => g); writeAtomic(db(), JSON.stringify(cache)); ghSoon(); };
// Riwayat game yang pernah ditambahkan (juga yang sudah dihapus), ditampilkan di tab Statistik
let GH = null, ghTimer = null;
const gh = () => GH || (GH = require('./gamehistory').create({
  file: path.join(app.getPath('userData'), 'gamehistory.json'),
  backupDirs: () => [path.join(app.getPath('userData'), 'backups')],
  thumb: s => { try { const im = nativeImage.createFromDataURL(s); if (im.isEmpty()) return ''; const z = im.getSize(), k = 96 / Math.max(z.width, z.height, 1); return im.resize({ width: Math.max(1, Math.round(z.width * k)), height: Math.max(1, Math.round(z.height * k)) }).toDataURL(); } catch { return ''; } }
}));
function ghSoon() { clearTimeout(ghTimer); ghTimer = setTimeout(() => { try { gh().note(cache); } catch {} }, 3000); }
// Perkecil cover lama yang terlalu besar, supaya library dimuat lebih cepat
async function shrinkCovers() {
  const up = {};
  for (const g of load()) {
    if (!g.cover || g.cover.length < 150000) continue;
    try {
      const img = nativeImage.createFromDataURL(g.cover), s = img.getSize();
      if (img.isEmpty() || Math.max(s.width, s.height) <= 440) continue;
      const k = 420 / Math.max(s.width, s.height);
      up[g.id] = img.resize({ width: Math.round(s.width * k), height: Math.round(s.height * k) }).toDataURL();
    } catch {}
    await new Promise(r => setTimeout(r, 100));   // beri waktu aplikasi untuk tetap responsif
  }
  if (!Object.keys(up).length) return;
  const l = load();
  l.forEach(g => { if (up[g.id]) g.cover = up[g.id]; });
  save(l);
  if (w && !w.isDestroyed()) w.webContents.send('refresh', load());
}
let lastMissCheck = 0;
async function checkMissing(force) {
  const now = Date.now();
  if (force !== true && now - lastMissCheck < 5000) return;   // jangan periksa ulang tiap kali jendela mendapat fokus
  lastMissCheck = now;
  const l = load();
  const res = await Promise.all(l.map(g => fs.promises.access(g.store && g.dir ? g.dir : g.exe).then(() => false, () => true)));
  let changed = false;
  l.forEach((g, k) => { if (res[k] && isRobloxGame(g) && roblox.findPlayer()) res[k] = false; });   // Roblox pindah folder versi = bukan hilang
  l.forEach((g, k) => { if (!!miss[g.id] !== res[k]) { miss[g.id] = res[k]; changed = true; } });
  if (changed && w && !w.isDestroyed()) w.webContents.send('refresh', load());
}
let w;
// Hanya satu jendela aplikasi: membuka kedua kali cukup membawa jendela yang ada ke depan
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', (_e, argv) => bringFront(Array.isArray(argv) && argv.includes('--hotkey')));   // instans kedua dari shortcut tombol pintasan membawa --hotkey

// Catat error tak terduga ke file (tanpa menampilkan jendela error)
process.on('uncaughtException', err => {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'error.log'), `[${new Date().toISOString()}] ${(err && err.stack) || err}\n`); } catch {}
});

// Logo situs untuk kartu Media: diambil sekali, disimpan di userData/favicons supaya tetap tampil saat offline
const favMime = b => b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : b[0] === 0x47 && b[1] === 0x49 ? 'image/gif' : b[0] === 0x3C ? 'image/svg+xml' : 'image/x-icon';
ipcMain.handle('favIcon', async (_, domain) => {
  try {
    domain = String(domain || '').toLowerCase();
    if (!/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain)) return null;
    const dir = path.join(app.getPath('userData'), 'favicons'), f = path.join(dir, domain + '.img');
    const fromDisk = () => { const b = fs.readFileSync(f); return 'data:' + favMime(b) + ';base64,' + b.toString('base64'); };
    try { if (Date.now() - fs.statSync(f).mtimeMs < 30 * 864e5) return fromDisk(); } catch {}   // masih segar: pakai yang di disk
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
      const r = await require('electron').net.fetch('https://www.google.com/s2/favicons?domain=' + encodeURIComponent(domain) + '&sz=128', { signal: ctl.signal });
      clearTimeout(t);
      if (r.ok) {
        const b = Buffer.from(await r.arrayBuffer());
        if (b.length > 100 && b.length < 300000) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, b); return 'data:' + favMime(b) + ';base64,' + b.toString('base64'); }
      }
    } catch {}
    try { return fromDisk(); } catch {}   // offline: pakai salinan lama walau sudah kedaluwarsa
  } catch {}
  return null;
});
ipcMain.handle('list', () => load());

ipcMain.handle('pickExe', async () => {
  const r = await dialog.showOpenDialog(w, {
    title: 'Pilih file game',
    properties: ['openFile'],
    filters: [{ name: 'Game', extensions: ['exe', 'lnk', 'url', 'bat'] }]
  });
  return r.canceled ? null : r.filePaths[0];
});

async function pickCover() {
  const r = await dialog.showOpenDialog(w, {
    title: 'Pilih gambar cover',
    properties: ['openFile'],
    filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'ico'] }]
  });
  if (r.canceled) return null;
  const img = nativeImage.createFromPath(r.filePaths[0]);
  if (img.isEmpty()) return null;
  const s = img.getSize(), k = Math.min(1, 420 / Math.max(s.width, s.height));
  return img.resize({ width: Math.round(s.width * k), height: Math.round(s.height * k) }).toDataURL();
}
ipcMain.handle('pickImg', () => pickCover());

const SKIP = /unins|setup|redist|dxsetup|dotnet|crash|report|helper|updater|installer|oalinst|physx|easyanticheat|beservice|7z/i;
const SKIPDIR = /^(_?commonredist|redist|directx|vcredist|__installer|_isetup|node_modules)$/i;
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Cari file .exe utama game di dalam folder (maks. 3 level)
// Cara utama: Rust (rust/src/findexe.rs). Kalau gagal, pakai findExeJs di bawah.
function findExe(dir) {
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
  try {
    return execFileSync(bin, ['exe', dir, SKIP.source, SKIPDIR.source], { windowsHide: true, timeout: 20000, encoding: 'utf8' }) || null;
  } catch { return findExeJs(dir); }
}
// Daftar { name, exe } untuk tiap subfolder; Rust memindainya secara paralel
function findGames(root) {
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
  try {
    return execFileSync(bin, ['games', root, SKIP.source, SKIPDIR.source], { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' })
      .split('\n').filter(Boolean).map(l => { const [name, exe] = l.split('\t'); return { name, exe }; });
  } catch {
    return fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
      .map(d => ({ name: d.name, exe: findExe(path.join(root, d.name)) })).filter(g => g.exe);
  }
}
function findExeJs(dir) {
  const found = [];
  (function walk(d, depth) {
    let items; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      const p = path.join(d, it.name);
      if (it.isDirectory()) { if (depth < 3 && !SKIPDIR.test(it.name)) walk(p, depth + 1); }
      else if (/\.exe$/i.test(it.name) && !SKIP.test(it.name)) {
        try { found.push({ p, depth, size: fs.statSync(p).size, base: norm(it.name.replace(/\.exe$/i, '')) }); } catch {}
      }
    }
  })(dir, 0);
  const f = norm(path.basename(dir));
  const score = e => e.size / 1e6 + (f && e.base.length > 2 && (f.includes(e.base) || e.base.includes(f)) ? 1000 : 0) - e.depth * 5;
  found.sort((a, b) => score(b) - score(a));
  return found[0] ? found[0].p : null;
}

const UA = { 'User-Agent': 'GameLibrary/1.0' };
const bgDir = () => { const d = path.join(app.getPath('userData'), 'bg'); fs.mkdirSync(d, { recursive: true }); return d; };
// Permintaan JSON dengan batas waktu dan satu kali ulang (sebelumnya tanpa batas waktu: sambungan macet = pencarian menggantung)
const getJSON = async (u, ms = 12000) => {
  for (let i = 0; ; i++) {
    try { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    catch (e) { if (i >= 1) throw e; await new Promise(r => setTimeout(r, 600)); }
  }
};
// Unduh sebagai aliran ke file sementara (.part) lalu diganti nama: hemat memori dan proses utama tidak tersendat
async function download(u, name) {
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(40000) });
  if (!r.ok || !r.body) throw new Error(r.status);
  const f = path.join(bgDir(), name), tmp = f + '.part';
  try {
    await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(tmp));
    fs.renameSync(tmp, f);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
  return pathToFileURL(f).href;
}


// ===== Cari video latar otomatis: trailer Steam dan trailer YouTube (untuk game di luar Steam) =====
// Hanya host yang dikenal yang boleh diunduh (alamat dikirim dari tampilan, jadi tidak boleh sembarang URL)
const VID_HOSTS = [/\.steamstatic\.com$/i, /^steamcdn-a\.akamaihd\.net$/i, /^player\.vimeo\.com$/i, /\.vimeocdn\.com$/i];
const vidUrlOk = u => { try { const x = new URL(u); return x.protocol === 'https:' && VID_HOSTS.some(r => r.test(x.hostname)); } catch { return false; } };
const toHttps = u => String(u || '').replace(/^http:\/\//i, 'https://');
// Kualitas unduhan video latar: lo = 480/540p (paling ringan), mid = 720p (bawaan, lancar di laptop biasa), hi = 1080p.
// Berkas langsung Steam hanya punya "480" dan "max" (HD): "max" dipakai bila ukurannya wajar (mid <= 70 MB, hi <= 180 MB), kalau tidak pakai "480".
const VID_MB = { mid: 70, hi: 180 }, VID_HARD_MB = 400, VID_H = { lo: 540, mid: 720, hi: 1080 };
const vidQ = q => (q === 'lo' || q === 'hi' || q === 'mid') ? q : 'mid';
const sig = ms => AbortSignal.timeout(ms);
const jfetch = async u => { const r = await fetch(u, { headers: UA, signal: sig(20000) }); if (!r.ok) throw new Error(r.status); return r.json(); };
const tfetch = async u => { const r = await fetch(u, { headers: UA, signal: sig(20000) }); if (!r.ok) throw new Error(r.status); return r.text(); };

// --- Trailer Steam. Format lama: berkas langsung "mp4"/"webm" (kunci "480" dan "max"). Format baru (game terbaru): hanya manifest
// streaming "dash_h264"/"dash_av1"/"hls_h264" tanpa mp4/webm; manifest itu diubah menjadi satu berkas MP4 (hanya gambar, tanpa suara).
function steamMovieUrls(m) {
  const hi = o => o && (o.max || o['1080'] || o['720'] || o['480']), lo = o => o && (o['480'] || o['360'] || o.max);
  const h = hi(m && m.mp4) || hi(m && m.webm), l = lo(m && m.mp4) || lo(m && m.webm);
  return { hi: h ? toHttps(h) : '', lo: l ? toHttps(l) : '' };
}
function steamMovieSources(m) {   // H.264 didahulukan (dekoder perangkat); AV1 hanya cadangan terakhir karena berat tanpa dukungan perangkat keras
  const d = steamMovieUrls(m);
  return { hi: d.hi, lo: d.lo, dash: toHttps((m && m.dash_h264) || ''), hls: toHttps((m && m.hls_h264) || ''), av1: toHttps((m && (m.dash_av1 || m.hls_av1)) || '') };
}
// Pilih berkas langsung (format lama): { url, hd } atau null
async function pickDirect(hi, lo, q) {
  hi = toHttps(hi); lo = toHttps(lo);
  if (!hi && !lo) return null;
  if (!hi || !lo || hi === lo) return { url: hi || lo, hd: !!hi && !lo };
  q = vidQ(q);
  if (q === 'lo') return { url: lo, hd: false };
  const mb = await vidSize(hi);
  if (q === 'hi' ? mb > VID_MB.hi : (mb === 0 || mb > VID_MB.mid)) return { url: lo, hd: false };   // ukuran tidak diketahui: untuk 'mid' pakai versi hemat
  return { url: hi, hd: true };
}
const attr = (s, n) => { const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s || ''); return m ? m[1] : ''; };
function parseXml(src) {   // pengurai XML mini (cukup untuk MPD): pohon {tag, attrs, children, text}
  const root = { tag: '#root', attrs: '', children: [], text: '' }, stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z0-9:_.-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0].startsWith('<!--') || m[0].startsWith('<?')) continue;
    if (m[5] !== undefined) { const t = m[5].trim(); if (t) stack[stack.length - 1].text += t; continue; }
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const el = { tag: m[2].replace(/^\w+:/, ''), attrs: m[3], children: [], text: '' };
    stack[stack.length - 1].children.push(el);
    if (!m[4]) stack.push(el);
  }
  return root;
}
const kids = (e, tag) => e.children.filter(c => c.tag === tag), first = (e, tag) => kids(e, tag)[0];
const isoDur = s => { const m = /^P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(s || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
const fillTpl = (t, v) => t.replace(/\$(\w+)(?:%0(\d+)d)?\$/g, (_, k, w) => { if (v[k] === undefined) return ''; const x = String(v[k]); return w ? x.padStart(+w, '0') : x; }).replace(/\$\$/g, '$');
// Daftar URL (inisialisasi + segmen, atau satu berkas utuh) untuk satu representasi video DASH
function dashRepUrls(as, rp, base, dur) {
  const rb = first(rp, 'BaseURL'), rbase = rb && rb.text ? new URL(rb.text, base).href : base;
  const vars = { RepresentationID: attr(rp.attrs, 'id'), Bandwidth: attr(rp.attrs, 'bandwidth') };
  const st = first(rp, 'SegmentTemplate') || first(as, 'SegmentTemplate'), sl = first(rp, 'SegmentList') || first(as, 'SegmentList');
  const out = [];
  if (st) {
    const ts = +attr(st.attrs, 'timescale') || 1, init = attr(st.attrs, 'initialization'), media = attr(st.attrs, 'media');
    const sn = attr(st.attrs, 'startNumber'), start = sn === '' ? 1 : +sn, tl = first(st, 'SegmentTimeline');
    if (!media) return null;
    if (init) out.push(new URL(fillTpl(init, vars), rbase).href);
    if (tl) {
      let t = 0, n = start;
      for (const S of kids(tl, 'S')) {
        const tt = attr(S.attrs, 't'); if (tt !== '') t = +tt;
        const d = +attr(S.attrs, 'd'), r = +attr(S.attrs, 'r') || 0;
        for (let i = 0; i <= r; i++) { out.push(new URL(fillTpl(media, { ...vars, Number: n, Time: t }), rbase).href); t += d; n++; }
      }
    } else {
      const d = +attr(st.attrs, 'duration');
      if (!d || !dur) return null;
      const cnt = Math.ceil(dur / (d / ts));
      for (let i = 0; i < cnt; i++) out.push(new URL(fillTpl(media, { ...vars, Number: start + i }), rbase).href);
    }
    return out.length ? out : null;
  }
  if (sl) {
    const ini = first(sl, 'Initialization');
    if (ini && attr(ini.attrs, 'sourceURL')) out.push(new URL(attr(ini.attrs, 'sourceURL'), rbase).href);
    for (const u of kids(sl, 'SegmentURL')) { const m = attr(u.attrs, 'media'); if (m) out.push(new URL(m, rbase).href); }
    return out.length ? out : null;
  }
  return rb && rb.text ? [rbase] : null;   // BaseURL tunggal = satu berkas MP4 utuh (profil DASH on-demand)
}
function dashSegments(xml, mpdUrl, maxH) {
  const mpd = first(parseXml(xml), 'MPD');
  if (!mpd) return null;
  const total = isoDur(attr(mpd.attrs, 'mediaPresentationDuration'));
  const mb = first(mpd, 'BaseURL'), base = mb && mb.text ? new URL(mb.text, mpdUrl).href : mpdUrl;
  for (const per of kids(mpd, 'Period')) {
    const pb = first(per, 'BaseURL'), pbase = pb && pb.text ? new URL(pb.text, base).href : base, dur = isoDur(attr(per.attrs, 'duration')) || total;
    const reps = [];
    for (const as of kids(per, 'AdaptationSet')) {
      const ct = attr(as.attrs, 'contentType') || attr(as.attrs, 'mimeType');
      for (const rp of kids(as, 'Representation')) {
        const mime = attr(rp.attrs, 'mimeType') || ct, h = +attr(rp.attrs, 'height') || +attr(as.attrs, 'height') || 0;
        if (/video/i.test(mime) || (!/audio|text/i.test(mime) && h > 0)) reps.push({ as, rp, h, bw: +attr(rp.attrs, 'bandwidth') || 0 });
      }
    }
    if (!reps.length) continue;
    // tinggi terbesar yang tidak melebihi batas; kalau semuanya lebih tinggi, ambil yang terkecil
    const pick = reps.filter(r => r.h <= maxH).sort((a, b) => b.h - a.h || b.bw - a.bw)[0] || reps.slice().sort((a, b) => a.h - b.h)[0];
    const urls = dashRepUrls(pick.as, pick.rp, pbase, dur);
    if (urls && urls.length) return { urls, h: pick.h };
  }
  return null;
}
async function hlsSegments(masterUrl, maxH, getText) {
  const txt = await getText(masterUrl);
  if (!/#EXTM3U/.test(txt)) return null;
  let mediaUrl = masterUrl, mtxt = txt;
  if (/#EXT-X-STREAM-INF/.test(txt)) {
    const lines = txt.split(/\r?\n/), vs = [];
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
      const res = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i]), bw = /(?:^|[:,])BANDWIDTH=(\d+)/.exec(lines[i]);
      let j = i + 1; while (j < lines.length && (!lines[j].trim() || lines[j].startsWith('#'))) j++;
      if (lines[j]) vs.push({ h: res ? +res[2] : 0, bw: bw ? +bw[1] : 0, u: new URL(lines[j].trim(), masterUrl).href });
    }
    if (!vs.length) return null;
    const ok = vs.filter(v => v.h <= maxH).sort((a, b) => b.h - a.h || b.bw - a.bw)[0] || vs.slice().sort((a, b) => a.h - b.h)[0];
    mediaUrl = ok.u; mtxt = await getText(mediaUrl);
  }
  const urls = []; let ts = false;
  for (const l of mtxt.split(/\r?\n/)) {
    const mp = /^#EXT-X-MAP:.*URI="([^"]+)"/.exec(l);
    if (mp) { urls.push(new URL(mp[1], mediaUrl).href); continue; }
    if (l.trim() && !l.startsWith('#')) { if (/\.ts(\?|$)/i.test(l)) ts = true; urls.push(new URL(l.trim(), mediaUrl).href); }
  }
  if (ts || !urls.length) return null;   // MPEG-TS tidak bisa diputar langsung
  const uniq = [...new Set(urls)];
  return uniq.length === 1 ? uniq : urls;   // satu berkas (byte-range) cukup diunduh sekali
}
// Manifest -> daftar URL segmen untuk digabung menjadi satu MP4. DASH didahulukan, HLS sebagai cadangan.
// Catatan teknis (vid-debug.log di folder data aplikasi) bila manifest tidak bisa dibaca, supaya penyebabnya mudah dilacak
function vidLog(msg) {
  try {
    const f = path.join(path.dirname(bgDir()), 'vid-debug.log'); let old = '';
    try { old = fs.readFileSync(f, 'utf8'); } catch {}
    fs.writeFileSync(f, (old + `[${new Date().toISOString()}] ${msg}\n`).slice(-60000));
  } catch {}
}
async function steamResolve(src, q) {
  const maxH = VID_H[vidQ(q === false ? 'lo' : q === true ? 'mid' : q)], log = [];
  if (src.dash && vidUrlOk(src.dash)) {
    try { const x = await tfetch(src.dash), r = dashSegments(x, src.dash, maxH); if (r) return r; log.push(`DASH tidak dikenali: ${src.dash}\n${x.slice(0, 600)}`); }
    catch (e) { log.push(`DASH gagal diambil: ${src.dash} (${e && e.message})`); }
  }
  if (src.hls && vidUrlOk(src.hls)) {
    try { const urls = await hlsSegments(src.hls, maxH, tfetch); if (urls) return { urls, h: maxH }; log.push(`HLS tidak dikenali (mungkin MPEG-TS): ${src.hls}`); }
    catch (e) { log.push(`HLS gagal diambil: ${src.hls} (${e && e.message})`); }
  }
  if (src.av1 && vidUrlOk(src.av1)) {   // cadangan terakhir: AV1
    try { const x = await tfetch(src.av1), r = dashSegments(x, src.av1, maxH); if (r) return r; log.push(`AV1 tidak dikenali: ${src.av1}\n${x.slice(0, 600)}`); }
    catch (e) { log.push(`AV1 gagal diambil: ${src.av1} (${e && e.message})`); }
  }
  if (log.length) vidLog(log.join('\n'));
  return null;
}
async function vidSize(u) {   // ukuran berkas (MB) lewat HEAD; 0 bila server tidak memberi tahu
  try { const r = await fetch(u, { method: 'HEAD', headers: UA, signal: sig(15000) }); const n = +r.headers.get('content-length'); return n > 0 ? n / 1048576 : 0; } catch { return 0; }
}
const cleanQ = s => String(s || '').replace(/[\[(].*?[\])]/g, ' ').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
// Variasi kata kunci: "Mafia: The Old Country" -> tanpa tanda baca -> sebelum titik dua -> tanpa "The"
const qVariants = q => [...new Set([q, q.replace(/[:\u2013\u2014\u2122\u00ae\u00a9]/g, ' ').replace(/\s+/g, ' ').trim(), q.split(/\s*[:\u2013\u2014]\s*/)[0].trim(), q.replace(/^the\s+/i, '').trim()].filter(x => x.length > 1))];
const simScore = (name, q) => { const a = norm(String(name || '')), b = norm(q); return a === b ? 3 : (a.includes(b) || b.includes(a)) && Math.min(a.length, b.length) > 2 ? 2 : 1; };
let ytI = null;
const ytGet = () => ytI || (ytI = require('./youtube').create({ dir: path.join(app.getPath('userData'), 'tools'), log: vidLog }));
async function vidSearch(q, src, key) {
  q = cleanQ(q);
  if (!q) return { items: [], error: 'Isi kata kunci dulu.' };
  const items = [];
  if (src === 'youtube') {
    // Trailer YouTube: dicari lewat yt-dlp memakai nama game + "official trailer", lalu hanya judul yang memuat nama game yang dipakai
    try {
      const items = await ytGet().search(q, 12);
      if (!items.length) return { items, note: 'Tidak ada trailer YouTube yang cocok dengan nama game itu. Coba tulis nama game lebih lengkap atau dalam bahasa Inggris.' };
      return { items: items.slice(0, 18) };
    } catch (e) { return { items: [], error: (e && e.ytMsg) || 'Pencarian YouTube gagal. Cek koneksi internet.' }; }
  }
  // Steam: coba beberapa variasi kata kunci sampai ada hasil, urutkan yang paling mirip, lalu ambil semua trailernya
  let apps = [];
  for (const v of qVariants(q)) {
    const s = await jfetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=US`);
    apps = (s.items || []).filter(x => x && x.id && x.type !== 'sub' && x.type !== 'bundle');
    if (apps.length) break;
  }
  // Hanya game yang namanya benar-benar cocok (supaya game non-Steam tidak mendapat trailer game lain yang namanya cuma mirip)
  apps = apps.filter(a => simScore(a.name, q) >= 2 || jac(a.name, q) >= 0.6).sort((a, b) => simScore(b.name, q) - simScore(a.name, q)).slice(0, 5);
  if (!apps.length) return { items: [], note: 'Game tidak ditemukan di Steam. Coba tab YouTube, atau tulis nama game dalam bahasa Inggris.' };
  const det = await Promise.all(apps.map(a => jfetch(`https://store.steampowered.com/api/appdetails?appids=${a.id}&l=english`).then(o => (o[a.id] || {}).data || null).catch(() => null)));
  const fmts = new Set(); let anyMovie = false;
  det.forEach((d, k) => {
    if (!d) return;
    for (const m of (d.movies || []).slice(0, 4)) {
      anyMovie = true;
      Object.keys(m || {}).forEach(x => { if (!['id', 'name', 'thumbnail', 'highlight'].includes(x)) fmts.add(x); });
      const u = steamMovieSources(m);
      if (!u.hi && !u.lo && !u.dash && !u.hls && !u.av1) continue;
      items.push({ id: `st${apps[k].id}-${m.id}`, title: d.name || apps[k].name, sub: m.name || 'Trailer', thumb: toHttps(m.thumbnail || d.header_image || ''), hi: u.hi, lo: u.lo || u.hi, dash: u.dash, hls: u.hls, av1: u.av1, src: 'steam' });
    }
  });
  if (!items.length) {
    return { items, note: anyMovie
      ? `Game ditemukan di Steam, tetapi format trailernya belum didukung (${[...fmts].join(', ') || 'tidak dikenal'}).`
      : `Game ditemukan di Steam (${apps[0].name}), tetapi Steam tidak menyimpan trailer untuk game ini.` };
  }
  return { items: items.slice(0, 18) };
}
// Unduh satu berkas dengan laporan progres; dihentikan bila lebih besar dari batas
async function vidDownload(u, name, onP) {
  if (!vidUrlOk(u)) throw new Error('url');
  const ac = new AbortController();
  let idle = setTimeout(() => ac.abort(), 20000);                                   // server tidak menjawab
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), 25000); };   // unduhan macet tanpa data
  const f = path.join(bgDir(), name), tmp = f + '.part';
  let got = 0, last = -1;
  try {
    const r = await fetch(u, { headers: UA, signal: ac.signal });
    if (!r.ok || !r.body) throw new Error(r.status);
    const total = +r.headers.get('content-length') || 0;
    if (total > VID_HARD_MB * 1048576) throw new Error('besar');
    poke();
    const rs = Readable.fromWeb(r.body);
    rs.on('data', c => {
      poke();
      got += c.length;
      if (got > VID_HARD_MB * 1048576) rs.destroy(new Error('besar'));
      const p = total ? Math.min(99, Math.round(got / total * 100)) : 0;
      if (onP && p !== last) { last = p; onP(p, got, total); }
    });
    await pipeline(rs, fs.createWriteStream(tmp));
    fs.renameSync(tmp, f);
  } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
  finally { clearTimeout(idle); }
  return pathToFileURL(f).href;
}
// Unduh daftar segmen berurutan dan gabungkan jadi satu berkas MP4
async function vidDownloadSegs(urls, name, onP) {
  if (urls.length === 1) return vidDownload(urls[0], name, onP);   // satu berkas utuh: cukup diunduh sebagai aliran
  const f = path.join(bgDir(), name), tmp = f + '.part', ws = fs.createWriteStream(tmp);
  ws.on('error', () => {});
  let got = 0;
  const grab = async u => {
    if (!vidUrlOk(u)) throw new Error('url');
    for (let k = 0; ; k++) {
      try { const r = await fetch(u, { headers: UA, signal: sig(60000) }); if (!r.ok) throw new Error(r.status); return Buffer.from(await r.arrayBuffer()); }
      catch (e) { if (k >= 1) throw e; }
    }
  };
  try {
    for (let i = 0; i < urls.length; i += 4) {   // 4 segmen diunduh bersamaan, ditulis berurutan (jauh lebih cepat daripada satu-satu)
      const bufs = await Promise.all(urls.slice(i, i + 4).map(grab));
      for (const b of bufs) {
        got += b.length;
        if (got > VID_HARD_MB * 1048576) throw new Error('besar');
        if (!ws.write(b)) await new Promise(res => ws.once('drain', res));
      }
      if (onP) onP(Math.min(99, Math.round(Math.min(i + 4, urls.length) / urls.length * 100)), got, 0);
    }
    await new Promise((res, rej) => { ws.once('error', rej); ws.end(res); });
    fs.renameSync(tmp, f);
  } catch (e) { try { ws.destroy(); } catch {} try { fs.unlinkSync(tmp); } catch {} throw e; }
  return pathToFileURL(f).href;
}
// Unduh trailer Steam apa pun formatnya (berkas langsung atau manifest) -> file:// URL, atau null kalau tidak bisa
async function steamMovieDownload(m, base, q) {
  const s = steamMovieSources(m);
  let pk = null; try { pk = await pickDirect(s.hi, s.lo, q); } catch {}
  if (pk) {
    try { return await vidDownload(pk.url, `${base}${pk.url.includes('.webm') ? '.webm' : '.mp4'}`); }
    catch (e) { vidLog(`Berkas langsung gagal: ${pk.url} (${e && e.message})`); if (!s.dash && !s.hls && !s.av1) return null; }
  }
  const r = await steamResolve(s, q);
  if (!r) return null;
  try { return await vidDownloadSegs(r.urls, `${base}.mp4`); }
  catch (e) { vidLog(`Unduh segmen gagal (${r.urls.length} segmen): ${e && e.message}`); return null; }
}
ipcMain.handle('vidSearch', async (_, q, src, key) => {
  try { return await vidSearch(q, src, key); } catch { return { items: [], error: 'Tidak bisa terhubung. Cek koneksi internet.' }; }
});
let vidBusy = false;
ipcMain.handle('vidGet', async (_, o) => {
  o = o || {};
  if (vidBusy) return { error: 'Masih mengunduh video lain.' };
  vidBusy = true;
  try {
    const onP = (p, got, total) => { if (w && !w.isDestroyed()) w.webContents.send('vidProg', { id: o.id, pct: p, mb: Math.round(got / 1048576), total: Math.round(total / 1048576) }); };
    const tag = o.gameId ? String(o.gameId).replace(/[^\w-]/g, '') : 'music', stamp = Date.now();
    const q = o.q ? vidQ(o.q) : (o.hq === false ? 'lo' : 'mid');
    let url = null, usedHi = true;
    if (o.ytid) {   // trailer YouTube: unduh lewat yt-dlp, laporan progres sama seperti unduhan lain
      const base = `${tag}-vid-${stamp}`;
      const f = await ytGet().download(String(o.ytid), bgDir(), base, VID_H[q], VID_HARD_MB, (p, msg, got, total) => {
        if (w && !w.isDestroyed()) w.webContents.send('vidProg', { id: o.id, pct: p, msg: msg || '', mb: Math.round((got || 0) / 1048576), total: Math.round((total || 0) / 1048576) });
      });
      url = pathToFileURL(f).href;
    }
    const pk = o.ytid ? null : await pickDirect(o.hi, o.lo, q);
    if (pk) {
      if (!vidUrlOk(pk.url)) return { error: 'Alamat video tidak dikenali.' };
      usedHi = pk.hd || !(o.hi && o.lo && toHttps(o.hi) !== toHttps(o.lo));   // false hanya bila HD sebenarnya ada tetapi diganti versi hemat
      try { url = await vidDownload(pk.url, `${tag}-vid-${stamp}${/\.webm(\?|$)/i.test(pk.url) ? '.webm' : '.mp4'}`, onP); }
      catch (e) { if ((e && e.message === 'besar') || !(o.dash || o.hls || o.av1)) throw e; }   // berkas langsung gagal -> coba manifest
    }
    if (!url && !o.ytid) {
      const r = await steamResolve({ dash: toHttps(o.dash), hls: toHttps(o.hls), av1: toHttps(o.av1) }, q);
      if (!r) return { error: 'Format trailer ini belum bisa diunduh. Pilih trailer lain. (Catatan teknis: vid-debug.log di folder data aplikasi.)' };
      usedHi = r.h >= 720 || q === 'lo';
      url = await vidDownloadSegs(r.urls, `${tag}-vid-${stamp}.mp4`, onP);
    }
    // hapus video lama yang digantikan (hanya bila berada di folder latar aplikasi)
    const rm = x => { try { const f = fileURLToPath(String(x)); if (path.dirname(path.resolve(f)).toLowerCase() === path.resolve(bgDir()).toLowerCase()) fs.unlinkSync(f); } catch {} };
    if (o.gameId) {
      const l = load(), g = l.find(x => x.id == o.gameId);
      if (!g) { rm(url); return { error: 'Game tidak ditemukan.' }; }
      if (g.vid) rm(g.vid);
      g.vid = url; save(l);
      return { ok: true, url, usedHi, list: load() };
    }
    if (o.replace) rm(o.replace);
    return { ok: true, url, usedHi };
  } catch (e) {
    return { error: e && e.ytMsg ? e.ytMsg : e && e.message === 'besar' ? 'Videonya terlalu besar. Pilih yang lain.' : 'Gagal mengunduh video. Coba lagi atau pilih yang lain.' };
  } finally { vidBusy = false; }
});

// Cari latar otomatis: 1) Steam (gambar hero + trailer video)  2) Wallhaven (wallpaper)
// Gambar + info game disimpan DULU dan langsung tampil; trailer video diunduh di latar belakang (antrean sendiri) lalu dipasang otomatis.
const wordSet = s => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && w !== 'the'));
const jac = (a, b) => { const A = wordSet(a), B = wordSet(b); let n = 0; A.forEach(x => { if (B.has(x)) n++; }); const u = A.size + B.size - n; return u ? n / u : 0; };
const rmOwn = x => { try { if (!x) return; const f = fileURLToPath(String(x)); if (path.dirname(path.resolve(f)).toLowerCase() === path.resolve(bgDir()).toLowerCase()) fs.unlinkSync(f); } catch {} };
// Cari game di Steam dengan beberapa variasi kata kunci; hasilnya sampai 3 kandidat terbaik (nama persis > mengandung > kata mirip)
async function steamFind(q) {
  const n = norm(q), seen = new Set(), cand = [];
  for (const v of qVariants(q)) {
    let s; try { s = await getJSON(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=US`, 10000); } catch { continue; }
    for (const x of s.items || []) {
      if (!x || !x.id || x.type === 'sub' || x.type === 'bundle' || seen.has(x.id)) continue;
      seen.add(x.id);
      const m = norm(x.name), inc = Math.min(m.length, n.length) > 3 && (m.includes(n) || n.includes(m)), j = jac(x.name, q);
      if (inc || j >= 0.6) cand.push({ id: x.id, score: (m === n ? 3 : inc ? 2 : 1) + j });
    }
    if (cand.length) break;
  }
  return cand.sort((a, b) => b.score - a.score).slice(0, 3);
}
const steamDetails = async appId => { try { return ((await getJSON(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=english&cc=us`, 12000))[appId] || {}).data || null; } catch { return null; } };

// Antrean unduh trailer (satu per satu, terpisah dari antrean gambar supaya gambar tidak menunggu video)
let trlQ = Promise.resolve(); const trlBusy = new Set();
function queueTrailer(id, movies, base) {
  if (trlBusy.has(id)) return;
  trlBusy.add(id);
  const before = (load().find(x => x.id == id) || {}).vid || '';   // untuk tahu apakah pengguna mengganti video selagi trailer diunduh
  const run = async () => {
    let url = '';
    for (const m of movies) {   // coba semua trailer game itu sampai ada yang berhasil (dulu hanya trailer pertama)
      try { url = await steamMovieDownload(m, base); } catch (e) { vidLog(`Trailer ${m && m.id} gagal: ${e && e.message}`); }
      if (url) break;
    }
    if (!url) { vidLog(`Semua trailer gagal untuk game ${id}`); return; }
    const l = load(), g = l.find(x => x.id == id);
    if (!g || (g.vid || '') !== before) { rmOwn(url); return; }   // video pilihan pengguna tidak ditimpa
    if (g.vid && g.vid !== url) rmOwn(g.vid);
    g.vid = url; save(l);
    if (w && !w.isDestroyed()) w.webContents.send('refresh', load());
  };
  trlQ = trlQ.then(run, run).catch(() => {}).finally(() => trlBusy.delete(id));
}

// Hasil: false = tidak ketemu, true = latar terpasang, 'vid' = latar terpasang + trailer sedang diunduh
async function fetchArt(id, term, opts) {
  opts = opts || {};   // appId: ID Steam yang sudah diketahui (lewati pencarian nama); noVid: jangan unduh trailer
  const q = (term || '').replace(/[\[(].*?[\])]/g, ' ').replace(/[_.]+/g, ' ').trim();
  if (!q) return false;
  const out = {}, t = Date.now(); let movies = [];
  try {
    let hitId = opts.appId || '', d = null;
    if (hitId) d = await steamDetails(hitId);
    else for (const c of await steamFind(q)) { d = await steamDetails(c.id); if (d) { hitId = c.id; break; } }
    if (d) {
      if (d.short_description) out.desc = String(d.short_description).replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
      const heroes = [`https://cdn.cloudflare.steamstatic.com/steam/apps/${hitId}/library_hero.jpg`];
      const sc = d.screenshots && d.screenshots[0] && d.screenshots[0].path_full; if (sc) heroes.push(toHttps(sc));
      if (d.header_image) heroes.push(toHttps(d.header_image));
      for (const u of heroes) { try { out.bg = await download(u, `${id}-${t}.jpg`); break; } catch {} }
      if (d.genres && d.genres[0]) out.cat = String(d.genres[0].description).slice(0, 40);
      if (d.developers && d.developers.length) out.dev = d.developers.join(', ').slice(0, 120);
      if (d.release_date && d.release_date.date) out.rel = String(d.release_date.date).slice(0, 40);
      if (d.metacritic && d.metacritic.score) out.meta = +d.metacritic.score;
      if (!opts.noVid) movies = (d.movies || []).filter(Boolean).slice(0, 4);
    }
  } catch {}
  if (!out.bg) {
    try {
      const j = await getJSON(`https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(q)}&categories=111&purity=100&atleast=1920x1080&ratios=16x9&sorting=relevance`);
      const u = j.data && j.data[0] && j.data[0].path;
      if (u) out.bg = await download(u, `${id}-${t}${path.extname(u)}`);
    } catch {}
  }
  if (!out.bg && !movies.length) return false;
  const l = load(), g = l.find(x => x.id == id);
  if (!g) return false;
  if (out.bg) g.bg = out.bg;
  /* video yang sudah ada tidak pernah dihapus hanya karena pencarian tidak menemukan trailer */   // tidak ada trailer baru: video lama (game lain / hasil pencarian sebelumnya) dilepas; kalau ada trailer, video lama dipertahankan sampai yang baru siap
  if (out.desc) g.desc = out.desc;
  if (out.dev) g.dev = out.dev;
  if (out.rel) g.rel = out.rel;
  if (out.meta) g.meta = out.meta;
  if (out.cat && !g.cat) g.cat = out.cat;
  save(l);
  if (movies.length) { queueTrailer(id, movies, `${id}-${t}`); return 'vid'; }
  return true;
}

ipcMain.handle('autoBg', async (_, id, term) => { const r = await fetchArt(id, term); return { ok: !!r, vid: r === 'vid', list: load() }; });

ipcMain.handle('pickBg', async (_, id) => {
  const r = await dialog.showOpenDialog(w, {
    title: 'Pilih gambar atau video latar', properties: ['openFile'],
    filters: [{ name: 'Gambar / Video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] }]
  });
  if (r.canceled) return null;
  const ext = path.extname(r.filePaths[0]).toLowerCase(), f = path.join(bgDir(), `${id}-${Date.now()}${ext}`);
  try { fs.copyFileSync(r.filePaths[0], f); } catch { return null; }   // gagal menyalin (disk penuh / file dipakai)
  const l = load(), g = l.find(x => x.id == id), u = pathToFileURL(f).href;
  if (g) { if (/\.(mp4|webm)$/.test(ext)) g.vid = u; else { g.bg = u; g.vid = ''; } }
  save(l);
  return l;
});

// Pengambilan latar otomatis diantre satu per satu (memindai folder berisi banyak game tidak lagi memulai puluhan unduhan serentak)
let artQ = Promise.resolve();
function queueArt(id, name, opts) {
  const p = artQ.then(() => fetchArt(id, name, opts), () => fetchArt(id, name, opts));
  artQ = p.catch(() => {});
  return p;
}
// Sampul otomatis: hanya mengganti ikon .exe, tidak pernah mengganti sampul pilihan pengguna
const needsCover = g => {
  if (g.coverTried2 && Date.now() - g.coverTried2 < 7 * 864e5) return false;
  if (!g.cover || g.icon) return true;
  if (g.icon === false) return false;
  try { return nativeImage.createFromDataURL(g.cover).getSize().width <= 64; } catch { return false; }
};
let coverQ = Promise.resolve();
function queueCover(id) {
  coverQ = coverQ.then(async () => {
    let g = load().find(x => x.id == id);
    if (!g || !needsCover(g)) return;
    let appId = g.store === 'steam' ? g.appId : '';
    const title = g.name.replace(/[\[(].*?[\])]/g, ' ').replace(/[_]+/g, ' ').trim();
    if (!appId) appId = ((await steamFind(title)).find(steamcover.sure) || {}).id;
    const buf = (appId ? await steamcover.poster(appId) : null) || await steamcover.wiki(title);
    const cover = buf ? steamcover.fit(nativeImage, buf) : '';
    const l = load(); g = l.find(x => x.id == id);
    if (!g || !needsCover(g)) return;   // diubah pengguna selagi mengunduh
    if (cover) { g.cover = cover; g.icon = false; } else g.coverTried2 = Date.now();
    save(l);
    if (cover && w && !w.isDestroyed()) w.webContents.send('refresh', load());
  }).catch(() => {});   // tanpa internet: dicoba lagi saat aplikasi dibuka berikutnya
}
let logoQ = Promise.resolve();
function queueLogo(id) {
  return logoQ = logoQ.then(async () => {
    const need = g => g && !g.logo && !g.logoOff && !(g.logoTried && Date.now() - g.logoTried < 7 * 864e5);
    let g = load().find(x => x.id == id);
    if (!need(g)) return;
    const title = steamcover.fullName(g.name.replace(/[\[(].*?[\])]/g, ' ').replace(/[_]+/g, ' ').trim());
    const appId = g.store === 'steam' ? g.appId : ((await steamFind(title)).find(steamcover.sure) || {}).id;
    const buf = await steamcover.logo(appId, title);
    const logo = buf ? steamcover.fitLogo(nativeImage, buf) : '';
    const l = load(); g = l.find(x => x.id == id);
    if (!need(g)) return;
    if (logo) g.logo = logo; else g.logoTried = Date.now();
    save(l);
    if (logo && w && !w.isDestroyed()) w.webContents.send('refresh', load());
  }).catch(() => {});
}
ipcMain.handle('titleLogo', async (_, id, mode) => {
  const edit = f => { const l = load(), g = l.find(x => x.id == id); if (g) { f(g); save(l); } return g; };
  if (mode === 'off') { edit(g => { g.logo = ''; g.logoOff = true; }); return { logo: '', msg: 'Memakai tulisan biasa.' }; }
  if (mode === 'pick') {
    const r = await dialog.showOpenDialog(w, { title: 'Pilih logo judul (PNG transparan paling bagus)', properties: ['openFile'], filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (r.canceled) return { cancel: true };
    let logo = '';
    try { logo = steamcover.fitLogo(nativeImage, fs.readFileSync(r.filePaths[0])); } catch {}
    if (!logo) return null;
    edit(g => { g.logo = logo; g.logoOff = false; });
    return { logo, msg: 'Logo judul dipasang.' };
  }
  edit(g => { delete g.logoTried; g.logo = ''; g.logoOff = false; });
  await queueLogo(id);
  const g = load().find(x => x.id == id) || {};
  return { logo: g.logo || '', msg: g.logo ? 'Logo judul dipasang.' : 'Logo tidak ditemukan. Pakai "pilih gambar sendiri".' };
});
ipcMain.handle('logoOff', (_, id) => { const l = load(), g = l.find(x => x.id == id); if (g) { g.logo = ''; g.logoOff = true; save(l); } return l; });
app.whenReady().then(() => setTimeout(() => load().forEach(g => { queueCover(g.id); queueLogo(g.id); }), 8000));
async function addOne(g) {
  if (load().some(x => x.exe.toLowerCase() === g.exe.toLowerCase())) return load();  // sudah ada
  let cover = g.cover || '', icon = false;
  if (!cover) {
    try { cover = (await app.getFileIcon(g.exe, { size: 'large' })).toDataURL(); icon = true; } catch {}
  }
  const l = load();
  const id = Date.now().toString(36) + l.length;
  l.push({ id, name: g.name, exe: g.exe, cover, icon, added: Date.now() });
  save(l);
  queueCover(id);
  queueLogo(id);
  queueArt(id, g.name).then(ok => ok && w && !w.isDestroyed() && w.webContents.send('refresh', load())).catch(() => {});
  return l;
}

ipcMain.handle('add', (_, g) => addOne(g));
// Riwayat game (Statistik): daftar semua game yang pernah ditambahkan; tambahkan lagi yang terhapus; lupakan catatan
ipcMain.handle('gameHistory', () => { try { return gh().list(load()); } catch { return []; } });
ipcMain.handle('ghReadd', async (_, key) => {
  const e = gh().get(key);
  if (!e || !e.exe) return { games: load(), list: gh().list(load()) };
  await addOne({ name: e.name, exe: e.exe });
  {   // kembalikan waktu main, jumlah dibuka, dan riwayat sesinya
    const l = load(), ng = l.find(x => x.exe.toLowerCase() === e.exe.toLowerCase());
    if (ng && !ng.ms && !ng.plays) { ng.ms = e.ms || 0; ng.plays = e.plays || 0; ng.last = e.last || 0; if (e.log) ng.log = e.log; if (e.hist) ng.hist = e.hist; if (e.cat && !ng.cat) ng.cat = e.cat; save(l); }
  }
  try { gh().note(load()); } catch {}
  return { games: load(), list: gh().list(load()) };
});
ipcMain.handle('statGhosts', () => { try { return gh().ghosts(load()); } catch { return []; } });
ipcMain.handle('ghForget', (_, key) => { try { gh().forget(key); } catch {} return gh().list(load()); });

// Ganti logo game (reset = kembali ke ikon asli .exe)
ipcMain.handle('setCover', async (_, id, reset) => {
  const l = load(), g = l.find(x => x.id == id);
  if (!g) return null;
  if (reset) {
    try { g.cover = (await app.getFileIcon(g.exe, { size: 'large' })).toDataURL(); g.icon = true; } catch { return null; }
  } else {
    const c = await pickCover();
    if (!c) return null;
    g.cover = c; g.icon = false;
  }
  save(l);
  return l;
});

// Statistik main: ms == null -> catat 1x main; selain itu tambah durasi
const parseArgs = s => ((s || '').match(/"[^"]*"|\S+/g) || []).map(x => x.replace(/^"|"$/g, ''));
function touch(id, ms) {
  const l = load(), g = l.find(x => x.id == id);
  if (!g) return;
  if (ms == null) { g.last = Date.now(); g.plays = (g.plays || 0) + 1; } else {
    g.ms = (g.ms || 0) + ms;
    const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    (g.log = g.log || {})[d] = (g.log[d] || 0) + ms;  // catatan harian untuk statistik
  }
  save(l);
}
ipcMain.handle('fav', (_, id) => { const l = load(), g = l.find(x => x.id == id); if (g) g.fav = !g.fav; save(l); return load(); });
ipcMain.on('openDir', (_, id) => {
  const g = load().find(x => x.id == id);
  if (!g) return;
  if (g.store && g.dir && fs.existsSync(g.dir)) shell.openPath(g.dir); else shell.showItemInFolder(g.exe);
});

ipcMain.handle('rename', (_, id, name, args, cat, desc, direct) => {
  const l = load(), g = l.find(x => x.id == id);
  if (g && name) g.name = name;
  if (g && typeof args === 'string') g.args = args;
  if (g && typeof cat === 'string') g.cat = cat;
  if (g && typeof desc === 'string') g.desc = desc;
  if (g && g.store && typeof direct === 'boolean') { if (direct) g.direct = true; else delete g.direct; }   // true = jalankan .exe langsung, bukan lewat Steam/Epic
  save(l);
  return l;
});


// ===== Opsi peluncuran per game: mode kompatibilitas dan administrator (Windows) =====
// Mode kompatibilitas ditulis ke registri yang sama dengan tab "Kompatibilitas" di Properties .exe (HKCU, tanpa hak admin).
// Penanda lain yang sudah ada di sana (misalnya yang Anda atur sendiri) dipertahankan.
const COMPAT_KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers';
const COMPAT_OS = { win95: 'WIN95', win98: 'WIN98', xp: 'WINXPSP3', vista: 'VISTASP2', win7: 'WIN7RTM', win8: 'WIN8RTM' };
const COMPAT_OWN = new Set([...Object.values(COMPAT_OS), 'DISABLEDXMAXIMIZEDWINDOWEDMODE', 'HIGHDPIAWARE', '640X480', '~']);
const regRun = args => new Promise(res => execFile('reg.exe', args, { windowsHide: true, timeout: 6000 }, (err, out) => res(err ? null : String(out))));
function compatFlags(c) {
  if (!c) return [];
  const f = [];
  if (c.os && Object.hasOwn(COMPAT_OS, c.os)) f.push(COMPAT_OS[c.os]);
  if (c.nofs) f.push('DISABLEDXMAXIMIZEDWINDOWEDMODE');
  if (c.dpi) f.push('HIGHDPIAWARE');
  if (c.res) f.push('640X480');
  return f;
}
async function compatApply(g, clearing) {
  if (process.platform !== 'win32' || !g.exe || !/\.exe$/i.test(g.exe)) return;
  const own = compatFlags(g.compat);
  if (!own.length && !clearing) return;
  const q = await regRun(['query', COMPAT_KEY, '/v', g.exe]);
  const m = q && q.match(/REG_SZ\s+(.*)/);
  const keep = m ? m[1].trim().split(/\s+/).filter(t => t && !COMPAT_OWN.has(t)) : [];
  const all = [...keep, ...own];
  if (all.length) await regRun(['add', COMPAT_KEY, '/v', g.exe, '/t', 'REG_SZ', '/d', '~ ' + all.join(' '), '/f']);
  else if (q) await regRun(['delete', COMPAT_KEY, '/v', g.exe, '/f']);
}
ipcMain.handle('launchOpts', async (_, id, o) => {
  const l = load(), g = l.find(x => x.id == id);
  if (!g || !o) return l;
  const prev = g.compat;
  if (o.admin) g.admin = true; else delete g.admin;
  const c = o.compat || {}, n = {};
  if (c.os && Object.hasOwn(COMPAT_OS, c.os)) n.os = c.os;
  if (c.nofs) n.nofs = true;
  if (c.dpi) n.dpi = true;
  if (c.res) n.res = true;
  if (Object.keys(n).length) g.compat = n; else delete g.compat;
  save(l);
  if (compatFlags(g.compat).length || compatFlags(prev).length) await compatApply(g, true);
  return l;
});
// Administrator: Windows meminta persetujuan (UAC) lewat PowerShell Start-Process -Verb RunAs.
// PID game dibaca dari keluaran, lalu proses PowerShell menunggu sampai game ditutup sehingga waktu main tetap tercatat.
async function launchAdmin(g, res) {
  if (compatFlags(g.compat).length) { try { await compatApply(g, false); } catch {} }
  const script = "$ErrorActionPreference='Stop';try{$a=@{FilePath=$env:JZZ_EXE;WorkingDirectory=$env:JZZ_DIR;Verb='RunAs';PassThru=$true};if($env:JZZ_ARGS){$a.ArgumentList=$env:JZZ_ARGS};$p=Start-Process @a;[Console]::Out.WriteLine($p.Id);[Console]::Out.Flush();while(Get-Process -Id $p.Id -ErrorAction SilentlyContinue){Start-Sleep -Seconds 2}}catch{exit 1}";
  const fail = 'Game tidak jadi dijalankan sebagai administrator (persetujuan Windows dibatalkan atau gagal).';
  let c, done = false, exited = 0;
  try {
    c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      env: { ...process.env, JZZ_EXE: g.exe, JZZ_DIR: path.dirname(g.exe), JZZ_ARGS: (g.args || '').trim() },
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch { return res(fail); }
  c.on('error', () => { if (!done) { done = true; res(fail); } });
  c.stdout.once('data', d => {
    if (done) return;
    done = true;
    touch(g.id);
    watchProcs(g, parseInt(String(d), 10) || 0, () => exited);   // PID game dari keluaran PowerShell; sesi dipantau seperti game biasa
    res('ok'); startBreak(g.name); gmUpdate();
  });
  c.on('close', () => {
    exited = Date.now();
    if (!done) { done = true; return res(fail); }
  });
}

// Notifikasi laptop sebagai notifikasi Windows: hanya saat jendela launcher tidak terlihat (misalnya saat game berjalan),
// karena kalau jendelanya di depan notifikasi dalam aplikasi sudah cukup.
ipcMain.on('osNote', (_, title, body) => {
  if (w && !w.isDestroyed() && w.isVisible() && w.isFocused()) return;
  try { if (Notification.isSupported()) new Notification({ title: String(title || 'JZZ Game Library').slice(0, 80), body: String(body || '').slice(0, 200), silent: true }).show(); } catch {}
});

// Equalizer dan crossfade memakai Web Audio. Elemen audio dengan sumber file:// dianggap lintas-origin dan keluarannya jadi hening,
// jadi saat grafik audio aktif, lagu dibaca di sini lalu diputar dari Blob (sama-origin).
ipcMain.handle('mRead', async (_, p) => {
  try {
    p = String(p || '');
    if (/^file:/i.test(p)) p = fileURLToPath(p);
    if (!/\.(mp3|flac|wav|ogg|oga|opus|m4a|aac|mp4|webm|wma)$/i.test(p)) return null;
    const st = await fs.promises.stat(p);
    if (!st.isFile() || st.size > 400 * 1024 * 1024) return null;
    return await fs.promises.readFile(p);
  } catch { return null; }
});

// ===== Galeri screenshot per game =====
// Gambar disalin ke userData\shots\<id game>\ (beserta thumbnail), jadi tidak bergantung pada file aslinya.
// Sumber: tambah manual / seret-lepas, impor otomatis (Steam, Xbox Game Bar, folder Videos\<nama game>), dan hotkey Ctrl+Alt+S saat game berjalan.
const IMG_RE = /\.(jpe?g|png|webp|bmp|gif)$/i;
const shotPath = id => path.join(app.getPath('userData'), 'shots', String(id).replace(/[^\w-]/g, '_'));
const shotDir = id => { const d = shotPath(id); fs.mkdirSync(d, { recursive: true }); return d; };
const shotFile = (g, s, thumb) => path.join(shotPath(g.id), thumb ? s.th : s.f);
const shotList = g => (g.shots || []).filter(s => fs.existsSync(shotFile(g, s)))
  .map(s => ({ id: s.id, url: pathToFileURL(shotFile(g, s)).href, th: pathToFileURL(fs.existsSync(shotFile(g, s, true)) ? shotFile(g, s, true) : shotFile(g, s)).href, t: s.t, src: s.src }));
function shotRm(g, s) { for (const n of new Set([s.f, s.th])) { try { fs.unlinkSync(path.join(shotPath(g.id), n)); } catch {} } }
function shotStore(g, src, kind, t, orig) {   // src: path file (disalin) atau Buffer JPEG
  try {
    const base = `${t}-${Math.random().toString(36).slice(2, 7)}`, dir = shotDir(g.id);
    const f = base + (Buffer.isBuffer(src) ? '.jpg' : path.extname(src).toLowerCase()), th = 't_' + base + '.jpg';
    if (Buffer.isBuffer(src)) fs.writeFileSync(path.join(dir, f), src); else fs.copyFileSync(src, path.join(dir, f));
    const img = nativeImage.createFromPath(path.join(dir, f));
    if (img.isEmpty()) {   // nativeImage hanya membaca PNG/JPEG; webp, gif, bmp dipakai apa adanya tanpa thumbnail
      if (/\.(webp|gif|bmp)$/.test(f)) return { id: base, f, th: f, t, src: kind, ...(orig ? { o: orig } : {}) };
      fs.unlinkSync(path.join(dir, f)); return null;
    }
    const sz = img.getSize();
    fs.writeFileSync(path.join(dir, th), img.resize({ width: Math.min(480, sz.width), quality: 'good' }).toJPEG(80));
    return { id: base, f, th, t, src: kind, ...(orig ? { o: orig } : {}) };
  } catch { return null; }
}
function shotAddTo(g, entries) {   // terbaru di depan, maksimal 300 per game
  g.shots = [...(g.shots || []), ...entries].sort((a, b) => b.t - a.t);
  while (g.shots.length > 300) shotRm(g, g.shots.pop());
}
const imgTime = p => { try { return Math.round(fs.statSync(p).mtimeMs); } catch { return Date.now(); } };
function shotImport(id, paths, kind) {
  const l = load(), g = l.find(x => x.id == id);
  if (!g) return { n: 0, list: [] };
  const have = new Set((g.shots || []).map(s => s.o).filter(Boolean)), add = [];
  for (const p of paths) {
    if (!IMG_RE.test(p) || have.has(p)) continue;
    have.add(p);
    const e = shotStore(g, p, kind, imgTime(p), p);
    if (e) add.push(e);
  }
  if (add.length) { shotAddTo(g, add); save(l); }
  return { n: add.length, list: shotList(g) };
}
// Cara utama: Rust (rust/src/shots.rs). Kalau gagal, pakai shotCandidatesJs.
async function shotCandidates(g) {
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
  try {
    const args = ['shots', path.join(os.homedir(), 'Videos'), String(g.name || '')];
    if (g.store === 'steam' && g.appId) {
      const root = await launchers.steamRoot();
      if (root) args.push(root, String(g.appId));
    }
    const out = await new Promise((ok, fail) => require('child_process').execFile(bin, args,
      { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (e, o) => e ? fail(e) : ok(o)));
    return String(out).split('\n').filter(Boolean);
  } catch { return shotCandidatesJs(g); }
}
async function shotCandidatesJs(g) {
  const out = [], seen = new Set();
  const push = p => { if (!seen.has(p) && IMG_RE.test(p)) { seen.add(p); out.push(p); } };
  const ls = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  if (g.store === 'steam' && g.appId) {   // userdata\<akun>\760\remote\<appid>\screenshots
    const root = await launchers.steamRoot();
    if (root) for (const u of ls(path.join(root, 'userdata'))) {
      if (!u.isDirectory()) continue;
      const d = path.join(root, 'userdata', u.name, '760', 'remote', String(g.appId), 'screenshots');
      for (const f of ls(d)) if (f.isFile()) push(path.join(d, f.name));
    }
  }
  const name = String(g.name || '').toLowerCase().trim();
  if (name.length >= 3) {
    const vids = path.join(os.homedir(), 'Videos'), cap = path.join(vids, 'Captures');
    for (const f of ls(cap)) {   // Xbox Game Bar: "Nama Game 2026-11-24 20-15-30.png"
      const a = f.name.toLowerCase();
      // setelah nama harus ada tanggal atau kata "Screenshot", supaya "Hades II" tidak dikira "Hades"
      if (f.isFile() && a.startsWith(name) && /^[\s_.-]*(screenshot\b|\d{4}[-._]\d{2}|\d{8})/.test(a.slice(name.length))) push(path.join(cap, f.name));
    }
    const nn = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const d of ls(vids)) {   // NVIDIA dan sejenisnya: Videos\<Nama Game>\*.png
      if (!d.isDirectory() || nn(d.name) !== nn(name)) continue;
      const dd = path.join(vids, d.name);
      for (const f of ls(dd)) if (f.isFile()) push(path.join(dd, f.name));
    }
  }
  return out.slice(0, 150);
}
ipcMain.handle('shotList', (_, id) => { const g = load().find(x => x.id == id); return g ? shotList(g) : []; });
ipcMain.handle('shotPick', async (_, id) => {
  const r = await dialog.showOpenDialog(w, { title: 'Tambah gambar ke galeri', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
  return r.canceled ? null : shotImport(id, r.filePaths, 'manual');
});
ipcMain.handle('shotAdd', (_, id, paths) => shotImport(id, Array.isArray(paths) ? paths.map(String) : [], 'manual'));
ipcMain.handle('shotScan', async (_, id) => {
  const g = load().find(x => x.id == id);
  if (!g) return { n: 0, list: [] };
  return shotImport(id, await shotCandidates(g), 'impor');
});
ipcMain.handle('shotDel', (_, id, sid) => {
  const l = load(), g = l.find(x => x.id == id);
  if (!g) return [];
  const s = (g.shots || []).find(x => x.id === sid);
  if (s) { shotRm(g, s); g.shots = g.shots.filter(x => x !== s); save(l); }
  return shotList(g);
});
ipcMain.handle('shotBg', (_, id, sid) => {   // jadikan latar game: disalin ke folder latar supaya aman kalau screenshot-nya dihapus
  const l = load(), g = l.find(x => x.id == id), s = g && (g.shots || []).find(x => x.id === sid);
  if (!s) return null;
  try {
    const f = path.join(bgDir(), `${id}-${Date.now()}${path.extname(s.f).toLowerCase()}`);
    fs.copyFileSync(shotFile(g, s), f);
    g.bg = pathToFileURL(f).href; g.vid = '';
    save(l);
    return l;
  } catch { return null; }
});
function shotNotify(msg, id) {
  try { if (w && !w.isDestroyed()) w.webContents.send('shotMsg', msg, id || null); } catch {}
  try {
    if (!(w && !w.isDestroyed() && w.isVisible() && w.isFocused()) && Notification.isSupported())
      new Notification({ title: 'Screenshot', body: msg, silent: true }).show();   // jendela tidak di depan (sedang main): beri tahu lewat Windows
  } catch {}
}
let shotBusy = 0;
async function captureShot() {   // Ctrl+Alt+S: tangkap layar dan simpan ke galeri game yang sedang berjalan
  if (Date.now() - shotBusy < 1200) return;
  shotBusy = Date.now();
  let best = null;
  for (const s of sessions.values()) if (!best || s.t0 > best.t0) best = s;
  if (!best) return shotNotify('Tidak ada game yang sedang berjalan.');
  const l = load(), g = l.find(x => x.id == best.id);
  if (!g) return;
  try {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const s = srcs.find(x => x.display_id === String(d.id)) || srcs[0];
    if (!s || s.thumbnail.isEmpty()) return shotNotify('Screenshot gagal diambil.');
    const e = shotStore(g, s.thumbnail.toJPEG(92), 'tangkap', Date.now(), null);
    if (!e) return shotNotify('Screenshot gagal disimpan.');
    shotAddTo(g, [e]); save(l);
    shotNotify('Screenshot disimpan ke galeri ' + g.name, g.id);
  } catch { shotNotify('Screenshot gagal diambil.'); }
}

// ===== Harga dan diskon Steam untuk daftar keinginan =====
// Harga dalam rupiah dari toko Steam Indonesia (cc=id). Satu permintaan bisa memuat banyak game sekaligus.
ipcMain.handle('steamFind', async (_, name) => {   // kandidat game Steam untuk sebuah nama, yang paling mirip di depan
  const q = String(name || '').slice(0, 80).trim();
  if (!q) return [];
  try {
    let apps = [];
    for (const v of qVariants(q)) {
      const s = await jfetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=ID`);
      apps = (s.items || []).filter(x => x && x.id && x.type !== 'sub' && x.type !== 'bundle');
      if (apps.length) break;
    }
    return apps.sort((a, b) => simScore(b.name, q) - simScore(a.name, q)).slice(0, 5).map(x => ({ id: String(x.id), name: String(x.name || '') }));
  } catch { return []; }
});
ipcMain.handle('steamPrices', async (_, ids) => {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(x => /^\d+$/.test(x)))].slice(0, 200), out = {};
  for (let k = 0; k < list.length; k += 40) {
    const part = list.slice(k, k + 40);
    try {
      const j = await jfetch(`https://store.steampowered.com/api/appdetails?appids=${part.join(',')}&cc=id&filters=price_overview`);
      for (const id of part) {
        const e = j && j[id], po = e && e.success && e.data && e.data.price_overview;
        out[id] = po ? { init: +po.initial || 0, fin: +po.final || 0, disc: +po.discount_percent || 0 } : (e && e.success ? { none: true } : null);
      }
    } catch {}   // gagal (batas permintaan / jaringan): game ini dilewati, dicoba lagi pada pemeriksaan berikutnya
  }
  return out;
});

// ===== Halaman Game =====
// Informasi toko, konten terkait (DLC, trailer, screenshot), berita/catatan pembaruan, dan info pemasangan lokal untuk satu game.
// Data Steam dicache di hub-cache.json (tetap tampil saat offline). Game non-Steam dicocokkan lewat nama; bisa diganti manual.
let hubReady = false;
const hubInit = () => { if (!hubReady) { hub.init(path.join(app.getPath('userData'), 'hub-cache.json'), writeAtomic); hubReady = true; } };
ipcMain.handle('hubInfo', async (_, id, force) => {
  hubInit();
  const g = load().find(x => x.id == id);
  if (!g) return { ok: false, error: 'Game tidak ditemukan.' };
  const local = launchers.installInfo(g);
  try {
    const r = await hub.resolve(g);
    if (!r.appId) return { ok: true, none: true, via: r.via, local };
    const d = await hub.get(r.appId, !!force);
    return { ok: true, appId: r.appId, via: r.via, info: d.info || null, dlc: d.dlc || [], news: d.news || [], rev: d.rev || null, ply: d.ply == null ? null : d.ply, t: d.t || 0, stale: !!d.stale, local };
  } catch { return { ok: false, offline: true, local, error: 'Tidak bisa mengambil data dari Steam. Periksa koneksi internet, lalu coba lagi.' }; }
});
ipcMain.handle('hubLink', (_, id, appId) => { hubInit(); return hub.link(String(id), appId); });
ipcMain.handle('hubUnlink', (_, id) => { hubInit(); hub.unlink(String(id)); return true; });
ipcMain.handle('hubSearch', async (_, name) => { try { return (await hub.searchSteam(name)).slice(0, 6).map(x => ({ id: x.id, name: x.name })); } catch { return []; } });
ipcMain.on('hubOpen', (_, url) => { try { const u = new URL(String(url)); if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href); } catch {} });

// ===== Mode Game =====
// Selama ada game berjalan: rencana daya Windows ke Performa tinggi (dikembalikan setelah selesai), musik dikecilkan,
// video latar dan animasi berhenti (dua yang terakhir dikerjakan di jendela utama lewat peristiwa 'gameMode').
// Rencana daya asli dicatat di prefs, jadi kalau aplikasi sempat tertutup paksa, pada pembukaan berikutnya tetap dikembalikan.
const GM_HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', GM_ULT = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
const GUID_RE = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i;
const pcfg = args => new Promise(res => execFile('powercfg', args, { windowsHide: true, timeout: 6000 }, (err, out) => res(err ? null : String(out))));
const pcfgSync = args => { try { return String(execFileSync('powercfg', args, { windowsHide: true, timeout: 5000 })); } catch { return null; } };
const gmGuid = out => { const m = out && out.match(GUID_RE); return m ? m[1].toLowerCase() : ''; };
let gmOn = false, gmQ = Promise.resolve(), hkAt = 0;
async function gmPowerOn() {
  if (process.platform !== 'win32' || prefs.gmPower === false || prefs.gmPrev) return;   // gmPrev terisi = sudah aktif
  const cur = gmGuid(await pcfg(['/getactivescheme']));
  if (!cur || cur === GM_HIGH || cur === GM_ULT) return;   // sudah performa tinggi: tidak ada yang diubah dan tidak ada yang perlu dikembalikan
  const list = ((await pcfg(['/list'])) || '').toLowerCase();
  let target = list.includes(GM_HIGH) ? GM_HIGH : list.includes(GM_ULT) ? GM_ULT : '', temp = '';
  if (!target) {   // sebagian laptop menyembunyikan rencana ini: dibuatkan salinannya, dihapus lagi setelah selesai
    const dup = gmGuid(await pcfg(['/duplicatescheme', GM_HIGH]));
    if (dup) { target = dup; temp = dup; }
  }
  if (!target) return;
  prefPut({ gmPrev: cur, gmTarget: target, gmTemp: temp });
  await pcfg(['/setactive', target]);
}
function gmPowerOff() {   // sinkron supaya aman dipanggil juga saat aplikasi keluar
  const { gmPrev, gmTarget, gmTemp } = prefs;
  if (!gmPrev) return;
  const cur = gmGuid(pcfgSync(['/getactivescheme']));
  if (cur === gmTarget) pcfgSync(['/setactive', gmPrev]);   // kalau Anda sendiri sudah mengganti rencana daya saat main, pilihan Anda tidak ditimpa
  if (gmTemp) pcfgSync(['/delete', gmTemp]);
  prefPut({ gmPrev: '', gmTarget: '', gmTemp: '' });
}
function gmUpdate() {   // dipanggil setiap sesi dimulai atau berakhir, dan saat pengaturan berubah
  const want = prefs.gm !== false && sessions.size > 0;
  if (want === gmOn) return;
  gmOn = want;
  try { if (w && !w.isDestroyed()) w.webContents.send('gameMode', { on: want }); } catch {}
  trayRefresh();
  gmQ = gmQ.then(() => want ? gmPowerOn() : gmPowerOff()).catch(() => {});
}
app.on('before-quit', () => { try { if (prefs.gmPrev) gmPowerOff(); } catch {} });

ipcMain.handle('pickFolder', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih folder game', properties: ['openDirectory'] });
  if (r.canceled) return null;
  const dir = r.filePaths[0];
  return { dir, exe: findExe(dir), name: path.basename(dir) };
});

// Seret folder atau .exe ke jendela
ipcMain.handle('drop', async (_, paths) => {
  for (const p of paths) {
    let isDir = false;
    try { isDir = fs.statSync(p).isDirectory(); } catch { continue; }
    const exe = isDir ? findExe(p) : (/\.(exe|lnk|url|bat)$/i.test(p) ? p : null);
    if (!exe) continue;
    await addOne({ name: isDir ? path.basename(p) : path.basename(p).replace(/\.[^.]+$/, ''), exe });
  }
  return load();
});

// Ganti file .exe sebuah game. Data lain (waktu main, sampul, trofi, latar) tetap karena id-nya sama.
// 5 berkas terbesar di folder game, dihitung oleh Rust (rust/src/biggest.rs)
// Periksa semua .exe game, dikerjakan oleh Rust (rust/src/health.rs)
// Sisa ruang tiap drive, dibaca oleh C++ (cpp/disk.hpp)
ipcMain.handle('disks', () => {
  const show = detail => dialog.showMessageBox(w, { title: 'Ruang disk', message: 'Sisa ruang penyimpanan', detail, buttons: ['Tutup'] });
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', 'jzz-proc.exe');
  require('child_process').execFile(bin, ['--disk'], { windowsHide: true, timeout: 10000 }, (err, out) => {
    if (err) return show('jzz-proc.exe tidak bisa dijalankan.');
    const gb = b => (b / 1073741824).toFixed(1) + ' GB';
    show(String(out).trim().split(/\r?\n/).filter(Boolean).map(l => {
      const [d, free, total] = l.split('|');
      return 'Drive ' + d + ':  kosong ' + gb(+free) + ' dari ' + gb(+total);
    }).join('\n') || 'Tidak ada drive yang terbaca.');
  });
});

ipcMain.handle('health', () => {
  const list = load().filter(g => g.exe && !(g.store && !g.direct));   // game toko dijalankan lewat Steam/Epic
  const show = detail => dialog.showMessageBox(w, { title: 'Kesehatan game', message: 'Diperiksa: ' + list.length + ' game', detail, buttons: ['Tutup'] });
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', 'jzz-core.exe');
  const child = require('child_process').execFile(bin, ['health'], { windowsHide: true, timeout: 60000 }, (err, out) => {
    if (err) return show('jzz-core.exe tidak bisa dijalankan.');
    const bad = String(out).split('\n').filter(Boolean).map(l => { const [i, why] = l.split('\t'); return list[+i].name + ': ' + why; });
    show(bad.length ? bad.join('\n') + '\n\nPakai "Ganti file .exe" untuk memperbaikinya.' : 'Semua sehat.');
  });
  child.stdin.on('error', () => {});
  child.stdin.end(list.map(g => g.exe).join('\n'));
});

ipcMain.handle('bigFiles', async (_, id) => {
  const g = load().find(x => x.id == id);
  if (!g) return;
  const show = detail => dialog.showMessageBox(w, { title: 'Berkas terbesar', message: g.name, detail, buttons: ['Tutup'] });
  const dir = g.dir || require('./gamesize').folderOf(g.exe);
  if (!dir) return show('Folder game tidak bisa ditentukan.');
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', 'jzz-core.exe');
  require('child_process').execFile(bin, ['biggest', dir], { windowsHide: true, timeout: 60000 }, (err, out) => {
    if (err) return show('Gagal membaca folder, atau jzz-core.exe tidak bisa dijalankan.');
    show(String(out).split('\n').filter(Boolean).map(l => {
      const [size, file] = l.split('\t');
      return (size / 1048576).toFixed(1) + ' MB  -  ' + path.relative(dir, file);
    }).join('\n') || 'Folder kosong.');
  });
});

ipcMain.handle('setExe', async (_, id) => {
  const g = load().find(x => x.id == id);
  if (!g) return null;
  const dir = path.dirname(g.exe || '');
  const r = await dialog.showOpenDialog(w, { title: 'Pilih file .exe baru untuk ' + g.name, defaultPath: fs.existsSync(dir) ? dir : undefined,
    properties: ['openFile'], filters: [{ name: 'Aplikasi', extensions: ['exe', 'bat', 'lnk', 'url'] }, { name: 'Semua file', extensions: ['*'] }] });
  if (r.canceled) return null;
  const exe = r.filePaths[0], l = load(), ng = l.find(x => x.id == id);
  if (!ng) return null;
  const twin = l.find(x => x.id != id && x.exe.toLowerCase() === exe.toLowerCase());
  if (twin) return { error: 'File itu sudah dipakai oleh ' + twin.name };
  const oldExe = ng.exe;
  if (ng.compat) await compatApply({ ...ng, compat: undefined }, true);   // cabut mode kompatibilitas dari .exe lama
  ng.exe = exe;
  if (ng.store) ng.direct = true;   // game Steam/Epic: jalankan .exe yang dipilih
  if (ng.icon) { try { ng.cover = (await app.getFileIcon(exe, { size: 'large' })).toDataURL(); } catch {} }
  try { gh().moved(oldExe, ng); } catch {}
  save(l);
  if (ng.compat) await compatApply(ng, false);
  return { list: load() };
});

ipcMain.handle('remove', (_, id) => {
  const g = load().find(x => x.id == id);
  try { if (g) gh().removed(g); } catch {}   // catat dulu di riwayat sebelum game benar-benar hilang
  if (g) for (const u of [g.bg, g.vid]) { try { if (u) fs.unlinkSync(fileURLToPath(u)); } catch {} }  // bersihkan file latar
  const l = load().filter(x => x.id != id);
  save(l);
  return l;
});

// Sesi main berjalan: waktu dicatat tiap menit (bukan hanya saat game selesai) supaya tidak hilang kalau aplikasi ditutup/crash
// dan sesi yang melewati tengah malam terbagi ke hari yang benar. Selisih besar (komputer tidur) dianggap 1 menit.
const sessions = new Map();   // pid -> { id, t0, last }
function sessionTick(pid, final, at) {   // at: waktu akhir sesi bila sudah diketahui (game ditutup sebelum terdeteksi)
  const s = sessions.get(pid);
  if (!s) return -1;
  const now = Math.min(at || Date.now(), Date.now()), d = Math.min(now - s.last, now - s.last > 90000 ? 60000 : 90000);
  if (d > 0) { touch(s.id, d); s.last = now; }
  if (final) sessions.delete(pid);
  return now - s.t0;
}
setInterval(() => { for (const pid of [...sessions.keys()]) sessionTick(pid); }, 60000);
// Riwayat sesi: waktu mulai dan lama tiap sesi main (maksimal 60 terakhir per game; sesi di bawah 30 detik diabaikan)
function recordSession(id, t0, ms) {
  if (!(ms >= 30000)) return;
  const l = load(), g = l.find(x => x.id == id);
  if (!g) return;
  if (g.hist && g.hist[0] && Math.abs(g.hist[0].s - t0) < 15000) return;   // jangan tercatat dua kali
  g.hist = [{ s: t0, ms }, ...(g.hist || [])].slice(0, 60);
  save(l);
}
app.on('before-quit', () => { for (const pid of [...sessions.keys()]) { const s = sessions.get(pid), ms = sessionTick(pid, true); if (s && ms >= 0) recordSession(s.id, s.t0, ms); } });
// Akhir sesi main (dipakai game .exe langsung maupun game yang dibuka lewat Steam/Epic)
function sessionEnded(g, ms, at) {
  recordSession(g.id, (at || Date.now()) - ms, ms);
  gmUpdate();
  if (ms > 120000) stopBreak();
  if (w && !w.isDestroyed()) {
    w.webContents.send('refresh', load());
    if (ms >= 60000) w.webContents.send('session', { name: g.name, ms });   // ringkasan sesi main
  }
}
// Game yang dibuka lewat Steam/Epic: launcher tidak memberi PID, jadi cukup pantau apakah game-nya sedang berjalan
const STORE = { steam: { name: 'Steam', scheme: 'steam' }, epic: { name: 'Epic Games Launcher', scheme: 'com.epicgames.launcher' } };
// ----- Buat kode dengan AI. Kunci disimpan terenkripsi (safeStorage) dan tidak pernah dikirim balik ke halaman -----
const aiKeyFile = () => path.join(app.getPath('userData'), 'ai-key.bin');
const aiKey = () => { try { const b = fs.readFileSync(aiKeyFile()), { safeStorage } = require('electron'); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString(); } catch { return ''; } };
ipcMain.handle('aiHasKey', () => !!aiKey());
ipcMain.handle('aiSetKey', (_, k) => {
  k = String(k || '').trim();
  if (!k || k.length > 400) return false;
  try { const { safeStorage } = require('electron'); fs.writeFileSync(aiKeyFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(k) : k); return true; } catch { return false; }
});
ipcMain.handle('aiCode', async (_, messages) => {
  const key = aiKey();
  if (!key) return { error: 'Masukkan API key dulu.', needKey: true };
  try { return await aicode.ask(key, messages); }
  catch (e) { return { error: /fetch failed|abort|timeout/i.test(e.message + e.name) ? 'Tidak bisa terhubung atau terlalu lama. Periksa internet.' : e.message }; }
});
ipcMain.handle('aiSave', async (_, code, lang, view) => {
  const ext = { html: 'html', css: 'css', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', python: 'py', py: 'py', java: 'java', php: 'php', cpp: 'cpp', 'c++': 'cpp', c: 'c', csharp: 'cs', 'c#': 'cs', lua: 'lua', sql: 'sql', json: 'json', kotlin: 'kt', go: 'go', rust: 'rs', dart: 'dart', swift: 'swift', ruby: 'rb' }[lang] || 'txt';
  try {
    if (view && ext === 'html') {   // halaman buatan AI dibuka di browser, terpisah dari aplikasi
      const f = path.join(app.getPath('temp'), 'jzz-ai-web.html');
      fs.writeFileSync(f, String(code));
      return (await shell.openPath(f)) ? 'Gagal membuka browser' : '';
    }
    const r = await dialog.showSaveDialog(w, { defaultPath: (ext === 'html' ? 'index' : 'kode') + '.' + ext });
    if (r.canceled) return '';
    fs.writeFileSync(r.filePath, String(code));
    return 'File disimpan';
  } catch { return 'Gagal menyimpan file'; }
});
// ukuran folder satu game (untuk tab Statistik)
ipcMain.handle('gameSize', async (_, id) => {
  const g = load().find(x => x.id == id);
  if (!g) return { why: 'game tidak ada' };
  try {
    let dir = g.store && g.dir ? g.dir : '';
    if (!dir && isRobloxGame(g) && process.env.LOCALAPPDATA) dir = path.join(process.env.LOCALAPPDATA, 'Roblox');
    if (!dir) {
      let exe = g.exe;
      if (/\.lnk$/i.test(exe)) exe = shell.readShortcutLink(exe).target;
      if (!/\.(exe|bat|cmd)$/i.test(exe)) return { why: 'pintasan, lokasi game tidak diketahui' };
      dir = gamesize.folderOf(exe);
    }
    if (!dir) return { why: 'exe ada di folder umum' };
    return { dir, ...(await gamesize.sizeOf(dir)) };
  } catch { return { why: 'folder tidak ditemukan' }; }
});
ipcMain.handle('diagSesi', () => [...sessions.values()].map(s => (load().find(x => x.id == s.id) || {}).name || s.id));
const watchers = new Set();   // id game yang sesinya sedang dipantau
function watchStore(g) {
  const key = 'st:' + g.id, t0 = Date.now();
  const step = launchers.createTracker([g.dir], 0, t0);   // proses di folder game (dan turunannya) ikut dihitung, jadi game yang punya launcher sendiri tetap terdeteksi
  let started = false, miss = 0, busy = false, alive = t0;
  watchers.add(g.id);
  const stop = () => { clearInterval(iv); watchers.delete(g.id); };
  const iv = setInterval(async () => {
    if (busy) return;
    busy = true;
    let run = null;
    try { run = await launchers.isRunning(g, step); } catch {}
    busy = false;
    if (run === null) return;   // daftar proses gagal dibaca: jangan anggap game sudah ditutup
    if (run) {
      miss = 0; alive = Date.now();
      if (!started) { started = true; sessions.set(key, { id: g.id, t0: Date.now(), last: Date.now() }); startBreak(g.name); gmUpdate(); }
    } else if (started) {
      if (++miss >= 3) { stop(); const ms = sessionTick(key, true, alive); if (ms >= 0) sessionEnded(g, ms, alive); }   // 3x berturut-turut tidak terdeteksi = game sudah ditutup
    } else if (Date.now() - t0 > 15 * 60000) stop();   // game tidak pernah muncul (dibatalkan, atau launcher masih memperbarui)
  }, g.store === 'steam' ? 5000 : 8000);
}
// Game .exe langsung (termasuk yang exe-nya hanya launcher): pantau proses yang dibuka, semua proses turunannya, dan proses lain
// dari folder game. Sesi baru berakhir kalau semuanya sudah tertutup, jadi launcher yang membuka game lalu menutup dirinya
// tidak lagi dianggap "game sudah selesai".
function watchProcs(g, rootPid, exitedAt) {   // exitedAt(): waktu proses awal berhenti (0 = masih berjalan)
  if (isRobloxGame(g)) return;   // Roblox punya pemantau sendiri (watchRoblox), supaya tidak terhitung dua kali
  if (watchers.has(g.id)) return;   // game ini sudah dipantau (misalnya tombol Main ditekan dua kali)
  const key = 'pr:' + g.id, t0 = Date.now();
  const step = launchers.createTracker([path.dirname(g.exe), g.dir], rootPid, t0);
  let miss = 0, fails = 0, seen = false, alive = t0, timer;
  watchers.add(g.id);
  sessions.set(key, { id: g.id, t0, last: t0 });
  const finish = at => { clearTimeout(timer); watchers.delete(g.id); const ms = sessionTick(key, true, at); if (ms >= 0) sessionEnded(g, ms, at); };
  const tick = async () => {
    let procs = null;
    try { procs = await launchers.listProcs(); } catch {}
    if (!procs) {
      // daftar proses tidak bisa dibaca (PowerShell diblokir, dll): setelah beberapa kali gagal, pakai waktu berhentinya proses awal
      const ex = exitedAt();
      if (++fails >= 3 && ex) return finish(ex);
    } else {
      fails = 0;
      const r = step(procs);
      if (r.total > 1) seen = true;
      if (r.alive > 0) { miss = 0; alive = Date.now(); }
      else {
        // exe awal yang langsung berhenti tanpa ada proses lain = kemungkinan launcher yang menyerahkan ke game: beri waktu lebih lama
        const grace = (seen || Date.now() - t0 > 30000) ? 3 : 12;
        if (++miss >= grace) return finish(alive);
      }
    }
    timer = setTimeout(tick, 5000);
  };
  timer = setTimeout(tick, 1500);
}
// ===== Roblox: dipantau terus, dibuka dari mana pun (kartu game, pintasan desktop, atau tombol Play di website) =====
const linkTarget = f => /\.lnk$/i.test(f) ? (l => `${l.target} ${l.args}`)(shell.readShortcutLink(f)) : fs.readFileSync(f, 'utf8');
const isRobloxGame = g => roblox.isRoblox(g, linkTarget);
let rbx = null, rbxBusy = false;   // { g, key, miss, alive } selama Roblox berjalan
async function watchRoblox() {
  if (rbxBusy || process.platform !== 'win32') return;
  rbxBusy = true;
  try {
    // kalau ada beberapa entri Roblox, waktu masuk ke yang terakhir dibuka
    const g = rbx ? rbx.g : load().filter(isRobloxGame).sort((a, b) => (b.last || 0) - (a.last || 0))[0];
    if (!g) return;
    const run = await roblox.isRunning();
    if (run === null) return;
    if (run) {
      if (!rbx) {
        if (Date.now() - (g.last || 0) > 3 * 60000) touch(g.id);   // dibuka dari luar aplikasi: hitung sebagai satu kali main
        rbx = { g, key: 'rbx:' + g.id, miss: 0, alive: Date.now() };
        sessions.set(rbx.key, { id: g.id, t0: Date.now(), last: Date.now() });
        startBreak(g.name); gmUpdate();
      }
      rbx.miss = 0; rbx.alive = Date.now();
    } else if (rbx && ++rbx.miss >= 3) {
      const { key, alive } = rbx; rbx = null;
      const ms = sessionTick(key, true, alive);
      if (ms >= 0) sessionEnded(g, ms, alive);
    }
  } finally { rbxBusy = false; }
}
setInterval(() => { watchRoblox().catch(() => {}); }, 5000);
async function playViaStore(g) {
  const st = STORE[g.store] || { name: 'launcher', scheme: '' };
  if (!g.dir || !fs.existsSync(g.dir)) return `Folder game tidak ditemukan. Mungkin sudah dihapus dari ${st.name}.`;
  const none = `${st.name} tidak ditemukan di komputer ini. Pasang ${st.name}, atau buka Edit game lalu matikan "Buka lewat ${st.name}" supaya game dibuka langsung dari file .exe.`;
  if (!(await launchers.hasProtocol(st.scheme))) return none;
  try { await shell.openExternal(g.uri); } catch { return none; }
  if (!watchers.has(g.id)) { touch(g.id); watchStore(g); }
  return 'ok';
}
ipcMain.handle('play', (_, id) => new Promise(res => {
  const g = load().find(x => x.id == id);
  if (g && g.store && g.uri && !g.direct) return res(playViaStore(g));
  if (g && !fs.existsSync(g.exe) && isRobloxGame(g)) {   // Roblox baru diperbarui: folder versinya berganti
    const exe = roblox.findPlayer();
    if (exe) { touch(id); return res(shell.openPath(exe).then(e => e ? 'Roblox tidak bisa dibuka.' : 'ok')); }
  }
  if (!g || !fs.existsSync(g.exe)) return res('File game tidak ditemukan. Mungkin sudah dipindah atau dihapus.');
  if (g.admin && process.platform === 'win32' && /\.exe$/i.test(g.exe)) return launchAdmin(g, res);
  touch(id);
  const t0 = Date.now();
  const blocked = 'Windows memblokir game ini (file .exe belum bertanda tangan digital, jadi Smart App Control / SmartScreen menahannya).\nCoba: Klik kanan file .exe game > Properties > centang \"Unblock\" > OK. Atau matikan Smart App Control: Windows Security > App & browser control > Smart App Control settings > Off. Lalu coba lagi.';
  const open = () => shell.openPath(g.exe).then(e => res(e ? blocked : 'ok'), () => res(blocked));
  if (!/\.exe$/i.test(g.exe)) return open();
  // hapus tanda \"diunduh dari internet\" (Zone.Identifier) supaya SmartScreen tidak menahan file
  const unblock = () => new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Unblock-File -LiteralPath $env:JZZ_F'], { windowsHide: true, timeout: 8000, env: { ...process.env, JZZ_F: g.exe } }, () => r()));
  const run = retried => {
    let c, done = false, exited = 0;
    const failed = async () => {
      if (done) return; done = true;
      if (!retried) { await unblock(); return run(true); }
      open();   // terakhir: coba lewat shell Windows; kalau masih ditolak, tampilkan penjelasan yang jelas
    };
    try { c = spawn(g.exe, parseArgs(g.args), { cwd: path.dirname(g.exe), detached: true, stdio: 'ignore' }); }
    catch { return failed(); }
    c.on('error', failed);
    // Proses awal berhenti belum tentu game selesai (bisa launcher yang membuka game lalu menutup dirinya); watchProcs yang menentukan.
    c.on('exit', () => { exited = Date.now(); });
    c.on('spawn', () => { done = true; c.unref(); watchProcs(g, c.pid, () => exited); res('ok'); startBreak(g.name); gmUpdate(); });
  };
  if (compatFlags(g.compat).length) compatApply(g, false).then(() => run(false), () => run(false)); else run(false);   // mode kompatibilitas ditulis dulu, baru game dibuka
}));

// Wi-Fi: baca nama jaringan + kekuatan sinyal (Windows)
ipcMain.handle('wifi', () => new Promise(res => {
  execFile('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, timeout: 4000 }, (err, out) => {
    if (err) return res(null);
    const ssid = /^\s*SSID\s*:\s*(.+?)\s*$/m.exec(out), sig = /(\d+)%/.exec(out);
    res(ssid ? { ssid: ssid[1], signal: sig ? +sig[1] : 0 } : null);
  });
}));
ipcMain.on('wifiSettings', () => shell.openExternal('ms-settings:network-wifi'));
ipcMain.on('quit', () => app.quit());
ipcMain.on('power', (_, k) => {
  if (k === 'sleep') { spawn('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return; }
  if (k === 'lock') { spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return; }
  if (k !== 'shutdown' && k !== 'restart') return;
  spawn('shutdown', [k === 'restart' ? '/r' : '/s', '/t', '5'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
});

// Cari ulang file game yang dipindah / dihapus
ipcMain.handle('relink', async (_, id) => {
  const r = await dialog.showOpenDialog(w, { title: 'Cari file game', properties: ['openFile'], filters: [{ name: 'Game', extensions: ['exe', 'lnk', 'url', 'bat'] }] });
  if (r.canceled) return null;
  const l = load(), g = l.find(x => x.id == id);
  if (g) { g.exe = r.filePaths[0]; delete miss[id]; }
  save(l);
  return load();
});

// Pindai satu folder yang berisi banyak game (tiap sub-folder = 1 game)
ipcMain.handle('scan', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih folder yang berisi banyak game', properties: ['openDirectory'] });
  if (r.canceled) return null;
  prefs.lastScan = r.filePaths[0];
  try { writeAtomic(prefFile(), JSON.stringify(prefs)); } catch {}
  const before = load().length;
  try {
    for (const g of findGames(r.filePaths[0])) await addOne(g);
  } catch {}
  const list = load();
  return { list, added: list.length - before };
});

// Impor otomatis dari Steam dan Epic Games: baca daftar game terpasang, lalu buka lewat launcher aslinya.
// Game yang sudah ada di library (misalnya dari "pindai folder") dan filenya berada di folder game Steam/Epic yang sama
// tidak ditambah dua kali: entri lama itu dihubungkan ke launcher (nama, cover, latar, dan waktu mainnya tetap).
const inDir = (f, dir) => { const a = path.resolve(f).toLowerCase(), b = path.resolve(dir).toLowerCase().replace(/[\\/]+$/, ''); return a === b || a.startsWith(b + path.sep); };
ipcMain.handle('importStores', async () => {
  const d = await launchers.discover();
  const l = load(), fresh = [];
  let added = 0, linked = 0;
  for (const s of [...d.steam.games, ...d.epic.games]) {
    const same = l.find(x => x.store === s.store && x.appId === s.appId);
    if (same) { same.dir = s.dir; same.uri = s.uri; continue; }   // sudah diimpor: cukup segarkan lokasinya
    const mine = l.filter(x => !x.store && x.exe && inDir(x.exe, s.dir));
    if (mine.length) {
      // Satu entri lama di folder itu: hubungkan. Beberapa entri (mis. game + editor-nya): hubungkan hanya yang file utamanya.
      const hit = mine.length === 1 ? mine[0] : mine.find(x => x.exe.toLowerCase() === (findExe(s.dir) || '').toLowerCase());
      if (hit) { Object.assign(hit, { store: s.store, appId: s.appId, uri: s.uri, dir: s.dir }); linked++; }
      continue;
    }
    const exe = (s.exe && fs.existsSync(s.exe)) ? s.exe : (findExe(s.dir) || s.dir);
    let cover = '';
    try { cover = (await app.getFileIcon(exe, { size: 'large' })).toDataURL(); } catch {}
    const id = Date.now().toString(36) + l.length;
    const g = { id, name: s.name, exe, cover, icon: !!cover, added: Date.now(), store: s.store, appId: s.appId, uri: s.uri, dir: s.dir };
    l.push(g); fresh.push(g); added++;
    await new Promise(r => setTimeout(r, 0));   // beri napas ke aplikasi saat daftar game panjang
  }
  save(l);
  // Latar otomatis diambil satu per satu; trailer video tidak ikut diunduh saat impor massal (bisa puluhan MB per game)
  for (const g of fresh) { queueCover(g.id); queueLogo(g.id); }
  for (const g of fresh) queueArt(g.id, g.name, { appId: g.store === 'steam' ? g.appId : null, noVid: true }).then(ok => ok && w && !w.isDestroyed() && w.webContents.send('refresh', load())).catch(() => {});
  return {
    list: load(), added, linked,
    steam: { found: d.steam.found, n: d.steam.games.length },
    epic: { found: d.epic.found, n: d.epic.games.length }
  };
});

// Cadangan library
const fileOk = u => { try { return !!u && fs.existsSync(fileURLToPath(u)); } catch { return false; } };
ipcMain.handle('exportLib', async () => {
  const r = await dialog.showSaveDialog(w, { title: 'Simpan cadangan library', defaultPath: 'library-game.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return false;
  try { fs.writeFileSync(r.filePath, JSON.stringify(load().map(({ missing, ...g }) => g))); } catch { return false; }
  return true;
});
ipcMain.handle('importLib', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih file cadangan', defaultPath: backupDir(), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return null;
  return libMergeFile(r.filePaths[0]);
});
// Gabungkan file cadangan ke library: hanya menambah game yang belum ada (berdasarkan exe), tidak menimpa apa pun
function libMergeFile(p) {
  try {
    const inc = JSON.parse(fs.readFileSync(p, 'utf8')), l = load();
    if (!Array.isArray(inc)) return { error: true };
    let n = 0;
    for (const g of inc) {
      if (!g || !g.exe || !g.name || l.some(x => x.exe.toLowerCase() === g.exe.toLowerCase())) continue;
      l.push({ ...g, id: Date.now().toString(36) + l.length, bg: fileOk(g.bg) ? g.bg : '', vid: fileOk(g.vid) ? g.vid : '' });
      n++;
    }
    save(l);
    return { list: load(), added: n };
  } catch { return { error: true }; }
}

// ===== Media (YouTube, TikTok, dll) di dalam aplikasi =====
const BAR = 56;   // tinggi bar atas milik aplikasi
let mv = null, mFull = false, mWasFs = false;
function layout() {
  if (!mv || w.isDestroyed()) return;
  const [cw, ch] = w.getContentSize();
  mv.setBounds(mFull ? { x: 0, y: 0, width: cw, height: ch } : { x: 0, y: BAR, width: cw, height: ch - BAR });
}
function closeMedia() {
  if (!mv) return;
  try { w.contentView.removeChildView(mv); mv.webContents.close(); } catch {}
  mv = null;
  if (mFull) { mFull = false; if (!mWasFs) w.setFullScreen(false); }
}
// Pemblokir iklan tampilan Media: permintaan ke jaringan iklan dibatalkan (lapis 1; lapis 2 dan 3 ada di adblock-preload.js).
const AD_URLS = [
  '*://*.doubleclick.net/*', '*://*.googlesyndication.com/*', '*://*.googleadservices.com/*', '*://*.google-analytics.com/*', '*://adservice.google.com/*', '*://adservice.google.co.id/*',
  '*://imasdk.googleapis.com/*', '*://*.2mdn.net/*', '*://*.google.com/pagead/*', '*://*.google.co.id/pagead/*',
  '*://*.youtube.com/pagead/*', '*://*.youtube.com/api/stats/ads*', '*://*.youtube.com/ptracking*', '*://*.youtube.com/get_midroll_*', '*://*.youtube.com/api/stats/qoe*adformat*',
  '*://*.adnxs.com/*', '*://*.taboola.com/*', '*://*.outbrain.com/*', '*://*.criteo.com/*', '*://*.criteo.net/*', '*://*.adsrvr.org/*', '*://*.amazon-adsystem.com/*',
  '*://*.pubmatic.com/*', '*://*.rubiconproject.com/*', '*://*.openx.net/*', '*://*.moatads.com/*', '*://*.scorecardresearch.com/*', '*://*.adform.net/*', '*://*.casalemedia.com/*'
];
let adInit = false;
function adblockInit() {
  if (adInit) return; adInit = true;
  try { session.fromPartition('persist:media').webRequest.onBeforeRequest({ urls: AD_URLS }, (d, cb) => cb({ cancel: prefs.adblock !== false })); } catch {}
}
// Buka hasil pertama otomatis setelah halaman pencarian termuat (perintah suara: "buka lagu X di YouTube").
const AUTO_JS = {
  yt: `(async()=>{for(let i=0;i<48;i++){const a=document.querySelector('ytd-video-renderer a#video-title');const h=a&&a.getAttribute('href');if(h&&h.startsWith('/watch'))return new URL(h,location.origin).href;await new Promise(r=>setTimeout(r,250))}return ''})()`,
  g: `(async()=>{for(let i=0;i<32;i++){const a=[...document.querySelectorAll('#search a, #rso a')].find(x=>x.querySelector('h3')&&/^https?:/.test(x.href)&&!/\\.google\\./.test(x.hostname));if(a)return a.href;await new Promise(r=>setTimeout(r,250))}return ''})()`,
  tt: `(async()=>{for(let i=0;i<40;i++){const a=document.querySelector('a[href*="/video/"]');if(a)return a.href;await new Promise(r=>setTimeout(r,250))}return ''})()`,
  sp: `(async()=>{for(let i=0;i<40;i++){const b=document.querySelector('button[data-testid="play-button"]');if(b){b.click();return ''}await new Promise(r=>setTimeout(r,250))}return ''})()`
};
ipcMain.on('mediaOpen', (_, url, auto) => {
  if (!/^https?:\/\//i.test(url)) return;
  closeMedia();
  adblockInit();
  mv = new WebContentsView({ webPreferences: { partition: 'persist:media', autoplayPolicy: 'no-user-gesture-required', preload: path.join(__dirname, 'adblock-preload.js'), additionalArguments: prefs.adblock !== false ? ['--jzz-adblock=1'] : [] } });   // login tersimpan; video boleh langsung main; iklan diblokir
  const wc = mv.webContents;
  wc.setUserAgent(wc.getUserAgent().replace(/\s(game-library|Electron)\/\S+/g, ''));
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) wc.loadURL(url); return { action: 'deny' }; });
  wc.on('enter-html-full-screen', () => { mFull = true; mWasFs = w.isFullScreen(); w.setFullScreen(true); layout(); });
  wc.on('leave-html-full-screen', () => { mFull = false; if (!mWasFs) w.setFullScreen(false); layout(); });
  wc.on('before-input-event', (e, inp) => {
    if (inp.type === 'keyDown' && inp.key === 'F10') {
      e.preventDefault(); closeMedia();
      if (!w.isDestroyed()) { w.webContents.send('mediaClosed'); w.webContents.focus(); }
    }
  });
  w.contentView.addChildView(mv);
  layout();
  if (auto && AUTO_JS[auto]) wc.once('did-finish-load', () => {
    wc.executeJavaScript(AUTO_JS[auto]).then(h => { if (h && /^https?:\/\//i.test(h) && mv && mv.webContents === wc && !wc.isDestroyed()) wc.loadURL(h); }).catch(() => {});
  });
  wc.loadURL(url);
});
ipcMain.on('mediaClose', closeMedia);
ipcMain.on('mediaNav', (_, a) => {
  if (!mv) return;
  const wc = mv.webContents;
  if (a === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  if (a === 'reload') wc.reload();
});

// Data tambahan per game: rating (0-5), catatan, status
ipcMain.handle('setField', (_, id, k, v) => {
  if (!['rating', 'note', 'status', 'cat'].includes(k)) return load();
  const l = load(), g = l.find(x => x.id == id);
  if (g) g[k] = k === 'rating' ? Math.max(0, Math.min(5, +v || 0)) : String(v || '').slice(0, 500);
  save(l);
  return load();
});

// Cadangan otomatis library (1 file per hari, simpan 7 terakhir)
const backupDir = () => path.join(app.getPath('userData'), 'backups');
function backup() {
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
    const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const f = path.join(backupDir(), `library-${d}.json`);
    if (!fs.existsSync(f) && fs.existsSync(db())) fs.copyFileSync(db(), f);
    fs.readdirSync(backupDir()).filter(n => /^library-.*\.json$/.test(n)).sort().slice(0, -7).forEach(n => fs.unlinkSync(path.join(backupDir(), n)));
  } catch {}
}
ipcMain.on('openBackups', () => { try { fs.mkdirSync(backupDir(), { recursive: true }); shell.openPath(backupDir()); } catch {} });

// ===== Cadangan ke folder cloud (OneDrive / Google Drive / Dropbox) =====
// Aplikasi hanya menyalin berkas ke folder yang disinkronkan aplikasi cloud Anda; sinkronisasinya dikerjakan aplikasi cloud itu.
// Isi: library per hari (14 terakhir) dan settings.json terbaru. Gambar latar dan galeri screenshot tidak ikut (ukurannya besar).
const CLOUD_SUB = 'JZZ Game Library';
const cloudRoot = () => path.join(prefs.cloudDir, CLOUD_SUB);
const prefPut = o => { prefs = { ...prefs, ...o }; try { writeAtomic(prefFile(), JSON.stringify(prefs)); } catch {} };
const dayStr = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
function cloudBackup(force) {   // sinkron dan cepat, jadi bisa dipanggil juga saat aplikasi akan keluar
  if (!prefs.cloudDir || (prefs.cloudOn === false && !force)) return { ok: false, off: true };
  try {
    const lib = load();
    if (!lib.length) return { ok: false, empty: true };   // jangan menimpa cadangan yang baik dengan library kosong
    if (!fs.existsSync(prefs.cloudDir)) { const e = new Error('folder cloud tidak ada'); e.code = 'ENOENT'; throw e; }   // jangan membuat ulang folder sinkronisasi yang hilang (misalnya Drive belum terpasang)
    const root = cloudRoot();
    fs.mkdirSync(root, { recursive: true });
    const put = (name, data) => {
      const f = path.join(root, name);
      let same = false; try { same = fs.readFileSync(f, 'utf8') === data; } catch {}
      if (!same) writeAtomic(f, data);   // tidak ditulis ulang kalau isinya sama, supaya aplikasi cloud tidak sibuk menyinkronkan
    };
    const name = `library-${dayStr()}.json`;
    put(name, JSON.stringify(lib.map(({ missing, ...g }) => g)));
    try { if (Object.keys(settings).length) { flushSettings(); put('settings.json', fs.readFileSync(settingsPath(), 'utf8')); } } catch {}   // pengaturan kosong tidak dicadangkan (supaya tidak menimpa yang baik)
    fs.readdirSync(root).filter(n => /^library-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(0, -14).forEach(n => { try { fs.unlinkSync(path.join(root, n)); } catch {} });
    prefPut({ cloudLast: Date.now(), cloudErr: '' });
    return { ok: true, name, n: lib.length };
  } catch (e) {
    const msg = e && e.code === 'ENOENT' ? 'Folder cloud tidak ditemukan. Apakah aplikasi cloud sedang berjalan?' : 'Tidak bisa menulis ke folder cloud.';
    prefPut({ cloudErr: msg });
    return { ok: false, error: msg };
  }
}
let cloudWarned = false;
function cloudAuto() {
  const r = cloudBackup(false);
  if (r.error && !cloudWarned) {   // beri tahu sekali per sesi, selanjutnya cukup terlihat di dialog cadangan cloud
    cloudWarned = true;
    try { if (w && !w.isDestroyed()) w.webContents.send('infoMsg', 'Cadangan cloud gagal: ' + r.error); } catch {}
  }
}
app.on('before-quit', () => { try { cloudBackup(false); } catch {} });
const dirOk = p => Promise.race([fs.promises.stat(p).then(s => s.isDirectory(), () => false), new Promise(r => setTimeout(() => r(false), 800))]);
async function cloudCandidates() {   // folder sinkronisasi yang umum; huruf drive dicek paralel dengan batas waktu supaya drive jaringan yang putus tidak membuat macet
  const home = os.homedir(), c = [];
  const add = (label, p) => { if (p) c.push({ label, dir: path.resolve(p) }); };
  add('OneDrive', process.env.OneDrive); add('OneDrive', process.env.OneDriveConsumer); add('OneDrive (kantor/sekolah)', process.env.OneDriveCommercial);
  try { for (const n of fs.readdirSync(home)) if (/^OneDrive/i.test(n)) add(n, path.join(home, n)); } catch {}
  add('Dropbox', path.join(home, 'Dropbox')); add('Google Drive', path.join(home, 'Google Drive'));
  for (const L of 'DEFGHIJKLMNOPQRSTUVWXYZ') for (const n of ['My Drive', 'Drive Saya']) add('Google Drive', `${L}:\\${n}`);
  const seen = new Set(), uniq = c.filter(x => { const k = x.dir.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const ok = await Promise.all(uniq.map(x => dirOk(x.dir)));
  return uniq.filter((_, k) => ok[k]);
}
function cloudFiles() {
  if (!prefs.cloudDir) return [];
  const root = cloudRoot(), out = [];
  try {
    for (const n of fs.readdirSync(root).filter(n => /^library-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse()) {
      let cnt = 0, size = 0;
      try { const f = path.join(root, n); size = fs.statSync(f).size; const j = JSON.parse(fs.readFileSync(f, 'utf8')); cnt = Array.isArray(j) ? j.length : 0; } catch {}
      out.push({ name: n, date: n.slice(8, 18), size, n: cnt });
    }
  } catch {}
  return out;
}
ipcMain.handle('cloudInfo', async () => ({
  dir: prefs.cloudDir || '', on: prefs.cloudOn !== false, last: prefs.cloudLast || 0, err: prefs.cloudErr || '',
  hasSettings: !!prefs.cloudDir && fs.existsSync(path.join(cloudRoot(), 'settings.json')),
  cands: await cloudCandidates(), files: cloudFiles()
}));
ipcMain.handle('cloudUse', async (_, dir) => {
  dir = String(dir || '');
  if (!(await dirOk(dir))) return { ok: false, error: 'Folder tidak ditemukan.' };
  prefPut({ cloudDir: dir, cloudOn: true, cloudErr: '' });
  return cloudBackup(true);
});
ipcMain.handle('cloudPick', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih folder cloud (OneDrive, Google Drive, dll.)', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  prefPut({ cloudDir: r.filePaths[0], cloudOn: true, cloudErr: '' });
  return cloudBackup(true);
});
ipcMain.handle('cloudOn', (_, on) => { prefPut({ cloudOn: !!on }); return on ? cloudBackup(false) : { ok: false, off: true }; });
ipcMain.handle('cloudNow', () => cloudBackup(true));
ipcMain.handle('cloudClear', () => { prefPut({ cloudDir: '', cloudErr: '' }); return true; });
ipcMain.on('cloudOpen', () => { try { if (prefs.cloudDir) { fs.mkdirSync(cloudRoot(), { recursive: true }); shell.openPath(cloudRoot()); } } catch {} });
ipcMain.handle('cloudRestore', (_, name) => {
  if (!prefs.cloudDir || !/^library-\d{4}-\d{2}-\d{2}\.json$/.test(String(name))) return { error: true };
  return libMergeFile(path.join(cloudRoot(), String(name)));
});
ipcMain.handle('cloudSettings', () => {   // pulihkan pengaturan dari cloud, lalu mulai ulang supaya semuanya terbaca
  try {
    const j = JSON.parse(fs.readFileSync(path.join(cloudRoot(), 'settings.json'), 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j)) return false;
    settings = j; flushSettings();
    app.relaunch(); setTimeout(() => app.exit(0), 300);
    return true;
  } catch { return false; }
});


// Pengingat istirahat saat bermain
let breakTimer = null, breakStart = 0;
function stopBreak() { if (breakTimer) clearInterval(breakTimer); breakTimer = null; }
function startBreak(name) {
  stopBreak();
  const min = +prefs.breakMin || 0;
  if (!min) return;
  breakStart = Date.now();
  breakTimer = setInterval(() => {
    const m = Math.round((Date.now() - breakStart) / 60000);
    if (Notification.isSupported()) new Notification({ title: 'Waktunya istirahat sebentar', body: `Kamu sudah bermain ${name} sekitar ${m} menit.` }).show();
  }, min * 60000);
}

ipcMain.handle('pickMusic', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih lagu', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'] }] });
  if (r.canceled) return [];
  return r.filePaths.map(p => ({ name: path.basename(p).replace(/\.[^.]+$/, ''), url: pathToFileURL(p).href }));
});


// ===== Musik: perpustakaan lagu, playlist, sampul album =====
// Disimpan di music.json (folder data aplikasi); sampul album sebagai file kecil di music-art/ (bukan di localStorage)
const mdbf = () => path.join(app.getPath('userData'), 'music.json');
const artDir = () => { const d = path.join(app.getPath('userData'), 'music-art'); fs.mkdirSync(d, { recursive: true }); return d; };
let mcache = null;
const mlib = () => {
  if (!mcache) {
    try { mcache = JSON.parse(fs.readFileSync(mdbf(), 'utf8')); } catch { mcache = {}; }
    if (!mcache || typeof mcache !== 'object') mcache = {};
    if (!Array.isArray(mcache.tracks)) mcache.tracks = [];
    if (!Array.isArray(mcache.playlists)) mcache.playlists = [];
  }
  return mcache;
};
const msave = () => { try { const f = mdbf(), t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(mlib())); fs.renameSync(t, f); } catch {} };
const mid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const artCols = new Map();
const sniffImg = b => {   // kenali format gambar dari byte awal
  if (b.length < 12) return '';
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpg';
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b[0] === 0x42 && b[1] === 0x4D) return 'bmp';
  return '';
};
// strict = gambar pilihan pengguna: harus benar-benar gambar. Sampul tertanam di file lagu diterima apa adanya.
function saveArt(buf, strict) {   // -> { url, col:[r,g,b] | null }
  try {
    const h = require('crypto').createHash('md5').update(buf).digest('hex'), base = path.join(artDir(), h), fj = base + '.jpg';
    if (artCols.has(h) && fs.existsSync(fj)) return { url: pathToFileURL(fj).href, col: artCols.get(h) };
    let out = null, col = null;
    try {
      const img = nativeImage.createFromBuffer(buf), sz = img.getSize();
      if (!img.isEmpty()) {
        const k = Math.min(1, 420 / Math.max(sz.width, sz.height));
        const small = k < 1 ? img.resize({ width: Math.round(sz.width * k), height: Math.round(sz.height * k), quality: 'best' }) : img;
        out = small.toJPEG(88);
        const bm = img.resize({ width: 8, height: 8 }).toBitmap();   // warna rata-rata untuk latar gradasi di UI
        let r = 0, g = 0, bl = 0, n = 0;
        for (let i = 0; i + 3 < bm.length; i += 4) { const l = bm[i] + bm[i + 1] + bm[i + 2]; if (l < 60 || l > 690) continue; bl += bm[i]; g += bm[i + 1]; r += bm[i + 2]; n++; }
        if (n) col = [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
      }
    } catch {}
    let ext = 'jpg';
    if (!(out && out.length)) {
      if (strict) { ext = sniffImg(buf); if (!ext) return { url: '', col: null }; }   // WebP/GIF/BMP disimpan apa adanya
    }
    const f = base + '.' + ext;
    if (!fs.existsSync(f)) fs.writeFileSync(f, out && out.length ? out : buf);
    artCols.set(h, col);
    return { url: pathToFileURL(f).href, col };
  } catch { return { url: '', col: null }; }
}
const IMG_EXT = /\.(jpe?g|png|webp|gif|bmp)$/i;
function artFromFile(f) {
  try {
    if (!IMG_EXT.test(f)) return { error: 'Format gambar tidak didukung. Pakai JPG, PNG, WebP, GIF, atau BMP.' };
    if (fs.statSync(f).size > 25 * 1024 * 1024) return { error: 'Gambar terlalu besar (maksimal 25 MB).' };
    const a = saveArt(fs.readFileSync(f), true);
    return a.url ? { art: a.url, col: a.col } : { error: 'Gambar ini tidak bisa dibaca.' };
  } catch { return { error: 'Gambar ini tidak bisa dibaca.' }; }
}
async function addTracks(files) {   // -> { n: jumlah baru, ids: id semua lagu yang dipilih (baru maupun sudah ada) }
  const lib = mlib(), byPath = new Map(lib.tracks.map(t => [t.path.toLowerCase(), t]));
  let n = 0; const ids = [];
  for (const f of files) {
    const old = byPath.get(f.toLowerCase());
    if (old) { ids.push(old.id); continue; }
    let tg = {}; try { tg = music.readTags(f) || {}; } catch {}
    const nm = music.titleFromName(f), art = tg.art ? saveArt(tg.art) : { url: '', col: null };
    const t = { id: mid(), path: f, url: pathToFileURL(f).href, name: tg.title || nm.title, artist: tg.artist || nm.artist || '', album: tg.album || '',
      art: art.url, col: art.col, dur: 0, added: Date.now(), plays: 0, like: false };
    lib.tracks.push(t); byPath.set(f.toLowerCase(), t); ids.push(t.id); n++;
    if (n % 15 === 0) await new Promise(r => setImmediate(r));   // beri waktu aplikasi tetap responsif saat memindai banyak lagu
  }
  if (n) { msave(); setTimeout(autoArt, 1500); }
  return { n, ids };
}
const expandPaths = ps => {
  const out = [];
  for (const p of ps) {
    try { if (fs.statSync(p).isDirectory()) out.push(...music.scanDir(p)); else if (music.AUDIO.test(p)) out.push(p); } catch {}
  }
  return out;
};
const AUDIO_FILTER = [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'opus', 'm4a', 'flac', 'aac'] }];
// Lagu tanpa sampul dicarikan sampulnya satu per satu di latar belakang
let artBusy = false;
async function autoArt() {
  if (artBusy) return;
  artBusy = true;
  try {
    for (;;) {
      const t = mlib().tracks.find(x => !x.art && !(x.artTried === 'off' || Date.now() - x.artTried < 30 * 864e5));
      if (!t) break;
      const buf = await songart.find(t);
      if (!mlib().tracks.includes(t) || t.art || t.artTried === 'off') continue;   // dihapus atau diubah pengguna selagi mencari
      const a = buf ? saveArt(buf) : { url: '', col: null };
      t.art = a.url; t.col = a.col; t.artTried = Date.now(); msave();
      if (a.url && w && !w.isDestroyed()) w.webContents.send('musicArt', { id: t.id, art: a.url, col: a.col });
      await new Promise(r => setTimeout(r, 3500));   // layanan membatasi sekitar 20 pencarian per menit
    }
  } catch {} finally { artBusy = false; }   // tanpa internet: dicoba lagi saat menu Musik dimuat berikutnya
}
ipcMain.handle('mList', () => { setTimeout(autoArt, 1500); return mlib(); });
ipcMain.handle('mPick', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih lagu', properties: ['openFile', 'multiSelections'], filters: AUDIO_FILTER });
  if (r.canceled) return null;
  const x = await addTracks(r.filePaths);
  return { lib: mlib(), added: x.n, ids: x.ids };
});
ipcMain.handle('mFolder', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih folder berisi lagu', properties: ['openDirectory'] });
  if (r.canceled) return null;
  const x = await addTracks(music.scanDir(r.filePaths[0]));
  return { lib: mlib(), added: x.n, ids: x.ids };
});
ipcMain.handle('mDrop', async (_, ps) => { const x = await addTracks(expandPaths(ps || [])); return { lib: mlib(), added: x.n, ids: x.ids }; });
ipcMain.handle('mImport', async (_, list) => {   // pindahan dari daftar lagu versi lama (hanya nama + url)
  const files = [];
  for (const x of Array.isArray(list) ? list : []) { try { files.push(fileURLToPath(x.url)); } catch {} }
  await addTracks(files);
  return mlib();
});
ipcMain.handle('mRemove', (_, ids) => {
  const L = mlib(), gone = new Set(ids || []);
  L.tracks = L.tracks.filter(t => !gone.has(t.id));
  L.playlists.forEach(p => { p.ids = p.ids.filter(id => !gone.has(id)); });
  msave();
  return L;
});
ipcMain.handle('mLike', (_, id) => { const t = mlib().tracks.find(x => x.id === id); if (t) t.like = !t.like; msave(); return !!(t && t.like); });
ipcMain.handle('mTouch', (_, id) => { const t = mlib().tracks.find(x => x.id === id); if (t) { t.plays = (t.plays || 0) + 1; t.last = Date.now(); msave(); } return true; });
ipcMain.handle('mDur', (_, map) => {
  const L = mlib();
  for (const [id, d] of Object.entries(map || {})) { const t = L.tracks.find(x => x.id === id); if (t && isFinite(+d)) t.dur = +d; }
  msave();
  return true;
});
ipcMain.handle('mPickArt', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih gambar sampul', properties: ['openFile'], filters: [{ name: 'Gambar', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return artFromFile(r.filePaths[0]);
});
ipcMain.handle('mArtFile', (_, f) => artFromFile(String(f || '')));   // gambar yang diseret ke jendela
// Sampul album sebagai data URL untuk kontrol media Windows (Chromium menolak alamat file:// pada MediaMetadata.artwork)
ipcMain.handle('mArtData', (_, u) => {
  try {
    const f = fileURLToPath(String(u || ''));
    if (path.resolve(path.dirname(f)).toLowerCase() !== path.resolve(artDir()).toLowerCase()) return '';   // hanya gambar di folder music-art
    const b = fs.readFileSync(f);
    if (b.length > 2 * 1024 * 1024) return '';
    const ext = path.extname(f).slice(1).toLowerCase().replace('jpg', 'jpeg') || 'jpeg';
    return `data:image/${ext};base64,${b.toString('base64')}`;
  } catch { return ''; }
});
ipcMain.handle('mArtReset', (_, id) => {   // kembalikan sampul asli dari file lagu (atau cover.jpg di foldernya)
  const t = mlib().tracks.find(x => x.id === id);
  if (!t) return { art: '', col: null };
  let tg = {}; try { tg = music.readTags(t.path) || {}; } catch {}
  const a = tg.art ? saveArt(tg.art) : { url: '', col: null };
  return { art: a.url, col: a.col };
});
// ----- Lirik (.lrc / .txt di samping file lagu) dan data audio untuk visualizer -----
const readText = f => {
  const b = fs.readFileSync(f);
  if (b.length > 1024 * 1024) return '';
  let t;
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) t = b.toString('utf8', 3);
  else if (b[0] === 0xFF && b[1] === 0xFE) t = b.toString('utf16le', 2);
  else if (b[0] === 0xFE && b[1] === 0xFF) t = Buffer.from(b.subarray(2)).swap16().toString('utf16le');
  else { t = b.toString('utf8'); if (t.includes('\uFFFD')) t = b.toString('latin1'); }
  return t.replace(/\r\n?/g, '\n');
};
function findLyrics(t) {   // file pilihan pengguna dulu, lalu nama-yang-sama.lrc, lalu .txt
  const base = String(t.path).replace(/\.[^./\\]+$/, '');
  for (const f of [t.lrc, base + '.lrc', base + '.txt']) {
    try { if (f && fs.existsSync(f)) { const text = readText(f); if (text.trim()) return { text, name: path.basename(f) }; } } catch {}
  }
  return null;
}
// Lirik otomatis dari internet (LRCLIB: gratis, tanpa akun/kunci, lirik tersinkron). Hasil disimpan di userData/lyrics supaya berikutnya tanpa internet.
const lyDir = () => { const d = path.join(app.getPath('userData'), 'lyrics'); fs.mkdirSync(d, { recursive: true }); return d; };
const lyClean = v => String(v || '')
  .replace(/[\(\[（【][^\)\]）】]*[\)\]）】]/g, m => /official|lyric|lirik|video|audio|\bmv\b|\bhd\b|\bhq\b|4k|remaster|karaoke|visualizer|live|full|terjemahan|explicit|clean|mp3|download|slowed|reverb|sped|bass|ost\b/i.test(m) ? ' ' : m)
  .replace(/^\s*\d{1,3}\s*[.\-)]\s+/, '')
  .replace(/\s*-\s*topic\s*$/i, '').replace(/_/g, ' ').replace(/\s{2,}/g, ' ').trim();
const lyNoFeat = v => lyClean(v).replace(/\s*[\(\[]?\s*(feat\.?|ft\.?|featuring)\s.*$/i, '').trim();
const lyFresh = (f, days) => { try { return Date.now() - fs.statSync(f).mtimeMs < days * 864e5; } catch { return false; } };
function lyCands(t) {   // beberapa kemungkinan (judul, artis) dari tag dan nama file, supaya lagu dengan tag berantakan tetap ketemu
  const out = [], seen = new Set();
  const add = (title, artist) => {
    title = lyClean(title); artist = lyClean(artist); if (!title) return;
    const k = (artist + '|' + title).toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push({ title, artist });
  };
  const fnm = path.basename(String(t.path || '')).replace(/\.[^.]+$/, '');
  add(t.name, t.artist); add(lyNoFeat(t.name), lyNoFeat(t.artist));
  const first = String(t.artist || '').split(/\s*(?:,|&|;|\/|\sx\s|feat\.?|ft\.?)\s*/i)[0];
  if (first && first !== t.artist) { add(t.name, first); add(lyNoFeat(t.name), first); }
  for (const src of [lyClean(t.name), lyClean(fnm)]) {   // "Artis - Judul" atau "Judul - Artis"
    const m = /^(.{1,80}?)\s+[-–—]\s+(.+)$/.exec(src);
    if (m) { add(m[2], m[1]); add(m[1], m[2]); }
  }
  add(t.name, ''); add(fnm, '');
  return out.slice(0, 7);
}
// Hasil: { text, synced } (synced = format .lrc dengan penanda waktu) atau null. Melempar error hanya jika jaringan gagal total.
async function webLyrics(t, dur) {
  const cands = lyCands(t); if (!cands.length) return null;
  const base = 'https://lrclib.net/api/', d = Math.round(dur) || 0, t0 = Date.now();
  let okc = 0, errc = 0, plain = null;
  const getJ = async u => {
    try { const r = await fetch(u, { headers: UA, signal: sig(9000) }); okc++; if (r.status === 404) return null; if (!r.ok) return null; return await r.json(); }
    catch { errc++; return null; }
  };
  const byDur = (x, y) => Math.abs((x.duration || d) - d) - Math.abs((y.duration || d) - d);
  const best = arr => {
    const L = (Array.isArray(arr) ? arr : [arr]).filter(r => r && !r.instrumental);
    const ok = (r, tol) => !d || !r.duration || Math.abs(r.duration - d) <= tol;
    for (const tol of [8, 18]) { const s = L.filter(r => r.syncedLyrics && ok(r, tol)).sort(byDur)[0]; if (s) return { text: s.syncedLyrics, synced: true }; }
    const p = L.filter(r => r.plainLyrics && ok(r, 35)).sort(byDur)[0] || (d ? null : L.find(r => r.plainLyrics));
    return p ? { text: p.plainLyrics, synced: false } : null;
  };
  const keep = h => { if (h && h.synced) return h; if (h && !plain) plain = h; return null; };
  for (let i = 0; i < cands.length; i++) {
    if (Date.now() - t0 > 40000) break;
    const { title, artist } = cands[i];
    if (artist) {
      const q = new URLSearchParams({ track_name: title, artist_name: artist });
      if (t.album) q.set('album_name', clean2(t.album)); if (d) q.set('duration', String(d));
      const r1 = keep(best(await getJ(base + 'get?' + q))); if (r1) return r1;
    }
    const r2 = keep(best(await getJ(base + 'search?' + new URLSearchParams(artist ? { track_name: title, artist_name: artist } : { track_name: title })))); if (r2) return r2;
    if (i < 3) { const r3 = keep(best(await getJ(base + 'search?' + new URLSearchParams({ q: (artist + ' ' + title).trim() })))); if (r3) return r3; }
  }
  if (!plain) {   // sumber cadangan: lirik biasa dari lyrics.ovh
    for (const { title, artist } of cands.filter(c => c.artist).slice(0, 3)) {
      const o = await getJ('https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(title));
      if (o && typeof o.lyrics === 'string' && o.lyrics.trim().length > 20) { plain = { text: o.lyrics.replace(/\r\n?/g, '\n'), synced: false }; break; }
    }
  }
  if (plain) return plain;
  if (!okc && errc) throw new Error('network');
  return null;
}
function clean2(v) { return String(v || '').slice(0, 120); }
const lyEmb = new Map();
function embLyrics(t) {   // lirik yang tertanam di file lagu (tag USLT / LYRICS / ©lyr)
  if (lyEmb.has(t.id)) return lyEmb.get(t.id);
  let r = ''; try { const tg = music.readTags(t.path) || {}; r = String(tg.lyrics || '').replace(/\r\n?/g, '\n').trim(); } catch {}
  lyEmb.set(t.id, r); return r;
}
const lyKey = t => path.join(lyDir(), String(t.id).replace(/[^\w.-]/g, '_'));
ipcMain.handle('mLyrics', async (_, id, dur, web, force) => {
  const t = mlib().tracks.find(x => x.id === id); if (!t) return null;
  const loc = findLyrics(t); if (loc) return loc;
  const emb = embLyrics(t);
  if (emb && /^\s*\[\d{1,3}:\d{2}/m.test(emb)) return { text: emb, name: 'Tag lagu' };
  const cf = lyKey(t), hit = cf + '.lrc', hitP = cf + '.txt', none = cf + '.none';
  if (!force) {
    try { if (fs.existsSync(hit)) { const text = readText(hit); if (text.trim()) return { text, name: 'LRCLIB (tersimpan)' }; } } catch {}
    try { if (fs.existsSync(hitP)) { const text = readText(hitP); if (text.trim()) return { text, name: 'Lirik (tersimpan)' }; } } catch {}
  }
  if (web === false || (!force && lyFresh(none, 1))) return emb ? { text: emb, name: 'Tag lagu' } : null;
  try {
    const r = await webLyrics(t, +dur || +t.dur || 0);
    if (r && r.text.trim()) { try { fs.writeFileSync(r.synced ? hit : hitP, r.text); fs.rmSync(none, { force: true }); } catch {} return { text: r.text, name: r.synced ? 'LRCLIB' : 'Lirik online' }; }
    try { fs.writeFileSync(none, ''); } catch {}   // belum ketemu: jangan tanya lagi selama 1 hari (kecuali pengguna klik cari ulang)
  } catch {}   // gagal jaringan: coba lagi lain kali
  return emb ? { text: emb, name: 'Tag lagu' } : null;
});
// Unduh lirik semua lagu di perpustakaan di latar belakang (pelan, satu per satu) supaya saat diputar sudah siap, bahkan tanpa internet.
let lyBusy = false;
ipcMain.handle('mLyricsAll', async () => {
  if (lyBusy) return 0; lyBusy = true; let n = 0;
  try {
    for (const t of mlib().tracks.slice()) {
      const cf = lyKey(t);
      if (fs.existsSync(cf + '.lrc') || fs.existsSync(cf + '.txt') || lyFresh(cf + '.none', 1) || findLyrics(t)) continue;
      try {
        const r = await webLyrics(t, +t.dur || 0);
        if (r && r.text.trim()) { fs.writeFileSync(r.synced ? cf + '.lrc' : cf + '.txt', r.text); n++; } else fs.writeFileSync(cf + '.none', '');
      } catch { break; }   // jaringan mati: berhenti, coba lagi nanti
      await new Promise(res => setTimeout(res, 450));
    }
  } finally { lyBusy = false; }
  return n;
});
ipcMain.handle('mPickLyrics', async (_, id) => {
  const t = mlib().tracks.find(x => x.id === id);
  if (!t) return null;
  const r = await dialog.showOpenDialog(w, { title: 'Pilih file lirik', properties: ['openFile'], filters: [{ name: 'Lirik', extensions: ['lrc', 'txt'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    const text = readText(r.filePaths[0]);
    if (!text.trim()) return { error: 'File lirik kosong atau terlalu besar.' };
    t.lrc = r.filePaths[0]; msave();
    return { text, name: path.basename(r.filePaths[0]) };
  } catch { return { error: 'File lirik tidak bisa dibaca.' }; }
});
// Edit info lagu (judul, artis, album, sampul). Hanya tersimpan di perpustakaan aplikasi; file lagunya tidak diubah.
const clip = (v, n = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
ipcMain.handle('mEdit', (_, ids, patch) => {
  const L = mlib(), set = new Set([].concat(ids)), p = patch || {};
  for (const t of L.tracks) {
    if (!set.has(t.id)) continue;
    if ('name' in p && clip(p.name)) t.name = clip(p.name);   // judul tidak boleh kosong
    if ('artist' in p) t.artist = clip(p.artist);
    if ('album' in p) t.album = clip(p.album);
    if ('art' in p) {
      const u = String(p.art || '');
      if (!u) { t.art = ''; t.col = null; t.artTried = 'off'; }   // sampul sengaja dibuang: jangan dipasang lagi otomatis
      else {
        try {   // hanya gambar yang sudah diproses ke folder music-art yang boleh dipakai
          const f = fileURLToPath(u);
          if (path.resolve(path.dirname(f)).toLowerCase() === path.resolve(artDir()).toLowerCase() && fs.existsSync(f)) {
            t.art = pathToFileURL(f).href;
            t.col = Array.isArray(p.col) && p.col.length === 3 ? p.col.map(n => Math.max(0, Math.min(255, +n | 0))) : null;
          }
        } catch {}
      }
    }
  }
  msave();
  return true;
});
const pname = s => String(s || '').trim().slice(0, 60);
ipcMain.handle('plNew', (_, name, ids) => {
  const L = mlib(), have = new Set(L.tracks.map(t => t.id));
  const p = { id: mid(), name: pname(name) || 'Playlist baru', ids: (ids || []).filter(id => have.has(id)), created: Date.now() };
  L.playlists.push(p); msave();
  return { lib: L, id: p.id };
});
ipcMain.handle('plRename', (_, id, name) => { const p = mlib().playlists.find(x => x.id === id), n = pname(name); if (p && n) p.name = n; msave(); return mlib(); });
ipcMain.handle('plDel', (_, id) => { const L = mlib(); L.playlists = L.playlists.filter(x => x.id !== id); msave(); return L; });
ipcMain.handle('plAdd', (_, id, ids) => {
  const L = mlib(), p = L.playlists.find(x => x.id === id), have = new Set(L.tracks.map(t => t.id));
  let n = 0;
  if (p) for (const t of ids || []) if (have.has(t) && !p.ids.includes(t)) { p.ids.push(t); n++; }
  msave();
  return { lib: L, added: n };
});
ipcMain.handle('plRemove', (_, id, ids) => {
  const L = mlib(), p = L.playlists.find(x => x.id === id), gone = new Set(ids || []);
  if (p) p.ids = p.ids.filter(t => !gone.has(t));
  msave();
  return L;
});

// Pindai ulang folder yang terakhir dipindai
ipcMain.handle('rescan', async () => {
  const dir = prefs.lastScan;
  if (!dir || !fs.existsSync(dir)) return null;
  const before = load().length;
  try {
    for (const g of findGames(dir)) await addOne(g);
  } catch {}
  const list = load();
  return { list, added: list.length - before };
});

// Pintasan di Desktop untuk membuka aplikasi ini
ipcMain.handle('makeShortcut', () => {
  try {
    const f = path.join(app.getPath('desktop'), 'JZZ Game Library.lnk');
    return shell.writeShortcutLink(f, 'create', { target: process.execPath, args: app.isPackaged ? '' : `"${app.getAppPath()}"`, cwd: path.dirname(process.execPath), description: 'JZZ Game Library' });
  } catch { return false; }
});

// Buka otomatis saat Windows menyala
const loginOpts = () => ({ path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] });
ipcMain.handle('getAutostart', () => { try { return app.getLoginItemSettings(loginOpts()).openAtLogin; } catch { return false; } });
ipcMain.handle('setAutostart', (_, on) => {
  try { app.setLoginItemSettings({ openAtLogin: !!on, ...loginOpts() }); return app.getLoginItemSettings(loginOpts()).openAtLogin; } catch { return false; }
});

// Timer matikan laptop (bisa dibatalkan)
ipcMain.on('shutdownTimer', (_, min) => {
  const m = Math.max(1, Math.min(600, +min || 0));
  try { spawnSync('shutdown', ['/a'], { windowsHide: true }); } catch {}
  spawn('shutdown', ['/s', '/t', String(m * 60)], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
});
ipcMain.on('shutdownCancel', () => { spawn('shutdown', ['/a'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); });

// Gambar latar bawaan untuk game yang belum punya latar

// Video wallpaper khusus halaman Musik: salin ke folder data agar tidak hilang saat file sumber dipindah.
ipcMain.handle('pickMusicBg', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih video atau foto wallpaper musik', properties: ['openFile'], filters: [{ name: 'Video / Foto', extensions: ['mp4', 'webm', 'mov', 'm4v', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }, { name: 'Video', extensions: ['mp4', 'webm', 'mov', 'm4v'] }, { name: 'Foto', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const ext = path.extname(r.filePaths[0]).toLowerCase();
  const f = path.join(bgDir(), `music-wallpaper-${Date.now()}${ext}`);
  try { fs.copyFileSync(r.filePaths[0], f); return pathToFileURL(f).href; } catch { return null; }
});

ipcMain.handle('pickWall', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih gambar latar bawaan', properties: ['openFile'], filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }] });
  if (r.canceled) return null;
  const ext = path.extname(r.filePaths[0]).toLowerCase(), f = path.join(bgDir(), `wall-${Date.now()}${ext}`);
  try { fs.copyFileSync(r.filePaths[0], f); } catch { return null; }
  return pathToFileURL(f).href;
});

// Urungkan hapus game
ipcMain.handle('restoreGame', (_, g) => {
  if (!g || !g.exe || !g.name) return load();
  const l = load();
  if (!l.some(x => x.id == g.id || x.exe.toLowerCase() === g.exe.toLowerCase())) {
    const { missing, ...rest } = g;
    l.push({ ...rest, bg: fileOk(g.bg) ? g.bg : '', vid: fileOk(g.vid) ? g.vid : '' });
    save(l);
  }
  return load();
});

// Tombol pintas global: Ctrl+Alt+J membawa launcher ke depan (misalnya saat sedang main)
const greet = () => { if (prefs.greet !== false && w && !w.isDestroyed()) w.webContents.send('greet'); };
function bringFront(viaHotkey) {   // viaHotkey === true: dipanggil dari tombol pintasan, hanya itu yang menyapa dengan suara
  if (!w || w.isDestroyed()) return;
  if (viaHotkey === true) setTimeout(greet, 450);
  if (w.isMinimized()) w.restore();
  w.setAlwaysOnTop(true); w.show(); w.focus();
  setTimeout(() => { if (!w.isDestroyed()) w.setAlwaysOnTop(false); }, 400);
}
// Pintasan buka aplikasi: bisa diganti di Pengaturan (bawaan Ctrl+Alt+J). Dua lapis:
// 1) globalShortcut saat aplikasi berjalan (juga saat di tray); 2) tombol pintas pada shortcut Desktop/Start Menu,
// sehingga menekannya MENJALANKAN aplikasi walau sudah tertutup (instans kedua otomatis membawa jendela ke depan).
const OPENKEY_RE = /^(?:Control|Alt|Shift)(?:\+(?:Control|Alt|Shift))*\+(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/;
const openAccel = () => (OPENKEY_RE.test(prefs.openKey || '') && /Control/.test(prefs.openKey) && /Alt|Shift/.test(prefs.openKey)) ? prefs.openKey : 'Control+Alt+J';
let curOpenKey = null, lastLnk = null;
const lnkKeyName = a => a.split('+').map(x => x === 'Control' ? 'CTRL' : x.toUpperCase()).join('+');
function syncLnkHotkey(accel) {   // accel kosong = hapus shortcut tombol pintasan
  const want = accel ? lnkKeyName(accel) : '';
  if (lastLnk === want || process.platform !== 'win32') return Promise.resolve(true);
  lastLnk = want;
  // Shortcut utama dibiarkan tanpa tombol pintas (membukanya biasa tidak menyapa). Tombol pintas dipasang pada shortcut khusus
  // "Pintasan JZZ Game Library" di Start Menu yang menjalankan aplikasi dengan --hotkey, supaya hanya tombol itu yang memicu sapaan suara.
  const ps = "$s=New-Object -ComObject WScript.Shell;"
    + "foreach($p in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){$f=Join-Path $p 'JZZ Game Library.lnk';if(Test-Path -LiteralPath $f){$l=$s.CreateShortcut($f);if($l.Hotkey){$l.Hotkey='';$l.Save()}}};"
    + "$dir=Join-Path ([Environment]::GetFolderPath('Programs')) 'JZZ Game Library';$g=Join-Path $dir 'Pintasan JZZ Game Library.lnk';"
    + "if($env:JZZ_HK){New-Item -ItemType Directory -Force -Path $dir|Out-Null;$l=$s.CreateShortcut($g);$l.TargetPath=$env:JZZ_T;$l.Arguments=$env:JZZ_A;$l.WorkingDirectory=$env:JZZ_W;$l.IconLocation=$env:JZZ_I;$l.Description='Tombol pintasan JZZ Game Library';$l.Hotkey=$env:JZZ_HK;$l.Save()}"
    + "elseif(Test-Path -LiteralPath $g){Remove-Item -LiteralPath $g -Force};Write-Output 1";
  const env = { ...process.env, JZZ_HK: want, JZZ_T: process.execPath, JZZ_A: (app.isPackaged ? '' : '"' + app.getAppPath() + '" ') + '--hotkey', JZZ_W: path.dirname(process.execPath), JZZ_I: app.isPackaged ? process.execPath + ',0' : path.join(app.getAppPath(), 'icon.ico') };
  return new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 15000, env }, (err, out) => res(!err && parseInt(String(out).trim(), 10) > 0)));
}
ipcMain.handle('setOpenKey', async (_, accel) => {
  if (!OPENKEY_RE.test(accel || '') || !/Control/.test(accel) || !/Alt|Shift/.test(accel)) return { ok: false, why: 'format' };
  prefPut({ openKey: accel });
  applyHotkey();
  const lnk = await syncLnkHotkey(prefs.hotkey !== false ? accel : '');
  return { ok: true, lnk, registered: globalShortcut.isRegistered(accel) };
});
function applyHotkey() {
  try {
    const ak = openAccel();
    if (curOpenKey) globalShortcut.unregister(curOpenKey);
    curOpenKey = null;
    globalShortcut.unregister('Control+Alt+J');
    if (prefs.hotkey !== false) { globalShortcut.register(ak, () => bringFront(true)); curOpenKey = ak; }
    syncLnkHotkey(prefs.hotkey !== false ? ak : '');
    globalShortcut.unregister('Control+Alt+S');
    if (prefs.shotkey !== false) globalShortcut.register('Control+Alt+S', captureShot);
    globalShortcut.unregister('Control+Alt+V');
    if (prefs.voiceKey !== false) globalShortcut.register('Control+Alt+V', () => { bringFront(); setTimeout(() => { if (w && !w.isDestroyed()) w.webContents.send('voiceCmd', 'listen'); }, 300); });
    for (const [k, c] of [['Control+Alt+P', 'toggle'], ['Control+Alt+N', 'next'], ['Control+Alt+B', 'prev']]) {   // musik tanpa keluar dari game
      globalShortcut.unregister(k);
      if (prefs.musicKeys !== false) globalShortcut.register(k, () => { hkAt = Date.now(); musicCmd(c); });
    }
  } catch {}
}
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch {} });

// ===== Perintah suara: pengenal ucapan bawaan Windows (System.Speech), offline, tanpa akun / kunci =====
const VC_PS = String.raw`$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Say($s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
try { Add-Type -AssemblyName System.Speech } catch { Say 'ERR nospeech'; exit 1 }
$infos = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
if ($infos.Count -eq 0) { Say 'ERR norecognizer'; exit 1 }
$pick = $null
foreach ($i in $infos) { if ($i.Culture.Name -eq 'id-ID') { $pick = $i; break } }
if (-not $pick) { foreach ($i in $infos) { if ($i.Culture.Name -like 'en-*') { $pick = $i; break } } }
if (-not $pick) { $pick = $infos[0] }
try {
  $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine($pick)
  $eng.SetInputToDefaultAudioDevice()
} catch { Say 'ERR nomic'; exit 1 }
$eng.InitialSilenceTimeout = [TimeSpan]::FromSeconds(10)
$eng.BabbleTimeout = [TimeSpan]::FromSeconds(6)
$eng.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(1000)
$eng.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(1500)
# Bawaan Windows: hasil dengan keyakinan di bawah 60 langsung dibuang (terasa seperti "tidak terdengar"). Diturunkan; keyakinan rendah ditangani aplikasi (minta konfirmasi).
try { $eng.UpdateRecognizerSetting('CFGConfidenceRejectionThreshold', 15) } catch { }
Say ('READY ' + $pick.Culture.Name)
$rs = [string][char]30
$us = [string][char]31
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $sp = $line.IndexOf(' ')
  if ($sp -gt 0) { $cmd = $line.Substring(0, $sp); $arg = $line.Substring($sp + 1) } else { $cmd = $line; $arg = '' }
  try {
    if ($cmd -eq 'LOAD') {
      $text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($arg))
      $eng.UnloadAllGrammars()
      $ok = 0
      foreach ($grp in $text.Split($rs)) {
        try {
          $ch = New-Object System.Speech.Recognition.Choices
          foreach ($p in $grp.Split($us)) { if ($p.Trim().Length -gt 0) { $ch.Add([string]$p) } }
          $gb = New-Object System.Speech.Recognition.GrammarBuilder
          $gb.Culture = $pick.Culture
          $gb.Append($ch)
          $gr = New-Object System.Speech.Recognition.Grammar($gb)
          try { $gr.Priority = 20 } catch { }
          $eng.LoadGrammar($gr)
          $ok++
        } catch { }
      }
      Say ('LOADED ' + $ok)
    } elseif ($cmd -eq 'LISTEN') {
      try { $eng.SetInputToDefaultAudioDevice() } catch { Say 'ERR nomic'; continue }   # ikut mikrofon default yang sekarang (bisa berganti sejak proses dimulai)
      Say 'LISTENING'
      $r = $eng.Recognize()
      if ($r -eq $null) { Say 'NONE' } else {
        $inv = [System.Globalization.CultureInfo]::InvariantCulture
        $alts = ''
        try { foreach ($a in ($r.Alternates | Select-Object -First 4)) { $alts += $us + $a.Confidence.ToString('0.00', $inv) + '|' + $a.Text } } catch { }
        Say ('HEARD ' + $r.Confidence.ToString('0.00', $inv) + ' ' + $r.Text + $alts)
      }
    } elseif ($cmd -eq 'QUIT') { break }
  } catch { Say ('ERR ' + $_.Exception.Message.Replace([string][char]10, ' ')) }
}
`;
let vc = null, vcQ = [], vcSig = '', vcCulture = '';
const vcKill = () => { const c = vc; vc = null; vcSig = ''; if (c) { try { c.kill(); } catch {} } };
const vcErr = r => {
  if (/nospeech/.test(r)) return 'Komponen pengenal suara Windows tidak ditemukan.';
  if (/norecognizer/.test(r)) return 'Windows belum punya pengenal ucapan. Pasang lewat Pengaturan Windows > Waktu & Bahasa > Ucapan.';
  if (/nomic/.test(r)) return 'Mikrofon tidak ditemukan, atau akses mikrofon untuk aplikasi desktop dimatikan (Pengaturan Windows > Privasi > Mikrofon).';
  if (/GONE/.test(r)) return 'Pengenal suara berhenti. Coba lagi.';
  if (/timeout/.test(r)) return 'Pengenal suara tidak merespons. Coba lagi.';
  return 'Pengenal suara gagal: ' + String(r).replace(/^ERR /, '').slice(0, 120);
};
function vcAsk(cmd, re, ms, on) {
  return new Promise(res => {
    const it = { re, res, on, t: setTimeout(() => { vcQ = vcQ.filter(x => x !== it); res('ERR timeout'); }, ms) };
    vcQ.push(it);
    if (cmd && vc) { try { vc.stdin.write(cmd + '\n'); } catch {} }
  });
}
function vcFeed(line) {
  line = line.replace(/\r$/, ''); if (!line) return;
  const it = vcQ[0]; if (!it) return;
  if (it.on && /^LISTENING/.test(line)) { try { it.on(); } catch {} return; }   // mesin sudah mulai menangkap suara
  if (/^ERR /.test(line) || it.re.test(line)) { clearTimeout(it.t); vcQ.shift(); it.res(line); }
}
async function vcEnsure() {
  if (vc) return null;
  if (process.platform !== 'win32') return 'Perintah suara hanya tersedia di Windows.';
  const f = path.join(app.getPath('userData'), 'voice.ps1');
  try { fs.writeFileSync(f, VC_PS); } catch { return 'Skrip suara tidak bisa dibuat.'; }
  vcQ = [];
  let c;
  try { c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); }
  catch { return 'Pengenal suara tidak bisa dijalankan.'; }
  vc = c;
  let buf = '';
  c.stdout.setEncoding('utf8');
  c.stdout.on('data', d => { buf += d; let k; while ((k = buf.indexOf('\n')) >= 0) { vcFeed(buf.slice(0, k)); buf = buf.slice(k + 1); } });
  c.stdin.on('error', () => {});
  const gone = () => { if (vc === c) { vc = null; vcSig = ''; } for (const it of vcQ.splice(0)) { clearTimeout(it.t); it.res('GONE'); } };
  c.on('close', gone); c.on('error', gone);
  const r = await vcAsk('', /^READY /, 25000);
  if (/^READY /.test(r)) { vcCulture = r.slice(6).trim(); return null; }
  vcKill(); return vcErr(r);
}
// Permintaan suara dijalankan satu per satu (persiapan dan mendengarkan tidak boleh saling menyela)
let vcLock = Promise.resolve(), vcListening = false, vcIdle = null;
const vcSerial = fn => { const p = vcLock.then(fn, fn); vcLock = p.catch(() => {}); return p; };
// Pastikan proses suara hidup dan daftar perintah termuat. Mengembalikan teks error, atau null kalau siap.
async function vcPrepare(groups) {
  clearTimeout(vcIdle);
  const e = await vcEnsure(); if (e) return e;
  const payload = (Array.isArray(groups) ? groups : []).map(g => (Array.isArray(g) ? g : []).map(s => String(s).replace(/[\u001e\u001f\r\n]/g, ' ').slice(0, 120)).join('\u001f')).join('\u001e');
  if (payload !== vcSig) {
    const r = await vcAsk('LOAD ' + Buffer.from(payload, 'utf8').toString('base64'), /^LOADED /, 40000);
    if (!/^LOADED /.test(r)) { if (/timeout/.test(r)) vcKill(); return vcErr(r); }
    if (/^LOADED 0\b/.test(r)) return 'Daftar perintah tidak bisa dimuat ke pengenal suara.';
    vcSig = payload;
  }
  return null;
}
// Menyiapkan di latar belakang (saat animasi pembuka) supaya mendengarkan bisa langsung mulai
ipcMain.handle('voicePrep', (_, groups) => vcSerial(async () => { const e = await vcPrepare(groups); return e ? { error: e } : { ok: true }; }));
ipcMain.handle('voiceListen', (_, groups) => vcSerial(async () => {
  const e = await vcPrepare(groups); if (e) return { error: e };
  vcListening = true;
  const r = await vcAsk('LISTEN', /^(HEARD |NONE)/, 28000, () => { if (w && !w.isDestroyed()) w.webContents.send('voiceState', 'listening'); });
  vcListening = false;
  if (/timeout/.test(r)) { vcKill(); return { error: vcErr(r) }; }   // jawaban terlambat bisa tertukar dengan permintaan berikutnya: mulai bersih
  if (/^NONE/.test(r)) return { none: true };
  const m = /^HEARD (\d+(?:\.\d+)?) (.*)$/.exec(r);
  if (m) {
    const parts = m[2].split('\u001f');
    const alts = parts.slice(1).map(s => { const k = s.indexOf('|'); return k > 0 ? { conf: +s.slice(0, k), text: s.slice(k + 1) } : null; }).filter(Boolean);
    return { conf: +m[1], text: parts[0], alts, culture: vcCulture };
  }
  return { error: vcErr(r) };
}));
// Panel ditutup: kalau sedang mendengarkan, hentikan; kalau tidak, biarkan proses hangat sebentar supaya pembukaan berikutnya cepat
ipcMain.on('voiceStop', () => {
  if (vcListening) { vcListening = false; vcKill(); return; }
  clearTimeout(vcIdle); vcIdle = setTimeout(vcKill, 150000);
});
// ===== Pengenal suara semua bahasa (Whisper lewat whisper.cpp, berjalan di komputer sendiri) =====
let sttI = null;
const sttGet = () => sttI || (sttI = require('./stt').create({ dir: path.join(app.getPath('userData'), 'tools'), log: vidLog }));
const sttSend = (ch, d) => { if (w && !w.isDestroyed()) w.webContents.send(ch, d); };
const sttModel = m => (m === 'small' ? 'small' : 'base');
const sttPreps = {};   // satu unduhan per model, walau diminta dua kali (animasi pembuka + mulai mendengarkan)
ipcMain.handle('sttPrep', async (_, model) => {
  const m = sttModel(model);
  try {
    if (!sttPreps[m]) sttPreps[m] = sttGet().ensure(m, (p, msg, got, tot) => sttSend('sttProg', { pct: p, msg, mb: Math.round((got || 0) / 1048576), total: Math.round((tot || 0) / 1048576) })).finally(() => { delete sttPreps[m]; });
    await sttPreps[m];
    return { ok: true };
  } catch (e) {
    if (e && e.code === 'vcredist') shell.openExternal('https://aka.ms/vs/17/release/vc_redist.x64.exe').catch(() => {});
    return { error: (e && e.sttMsg) || 'Pengenal suara semua bahasa belum bisa disiapkan.' };
  }
});
let sttLock = Promise.resolve(), sttWavTimer = null;
const sttWavName = 'vc-last.wav';
// buf = rekaman WAV (null = pakai rekaman terakhir lagi, untuk percobaan terjemahan). Rekaman dihapus otomatis setelah dipakai.
ipcMain.handle('voiceStt', (_, buf, o) => { const p = sttLock.then(async () => {
  o = o || {};
  try {
    const st = sttGet(), f = st.wavPath(sttWavName);
    if (buf) {
      const b = Buffer.from(buf);
      if (b.length < 1000 || b.length > 4 * 1024 * 1024) return { error: 'Rekaman suara tidak valid.' };
      fs.writeFileSync(f, b);
    } else if (!fs.existsSync(f)) return { error: 'Rekaman suara sudah tidak ada. Ucapkan lagi.' };
    const r = await st.transcribe({ wav: sttWavName, model: sttModel(o.model), translate: !!o.translate, lang: /^[a-z]{2}$/.test(o.lang || '') ? o.lang : '', prompt: String(o.prompt || '').replace(/[^\x20-\x7e]/g, ' ').slice(0, 300) });
    return r;
  } catch (e) {
    if (e && e.code === 'vcredist') shell.openExternal('https://aka.ms/vs/17/release/vc_redist.x64.exe').catch(() => {});
    return { error: (e && e.sttMsg) || 'Pengenal suara gagal.' };
  } finally {
    clearTimeout(sttWavTimer);
    sttWavTimer = setTimeout(() => { try { fs.unlinkSync(sttGet().wavPath(sttWavName)); } catch {} }, 60000);   // privasi: rekaman tidak disimpan lama
  }
}); sttLock = p.catch(() => {}); return p; });
app.on('will-quit', () => { try { fs.unlinkSync(sttGet().wavPath(sttWavName)); } catch {} });
// Suara jawaban berbahasa Indonesia (mp3) untuk perintah suara. Pengucapan Indonesia asli, tidak bergantung suara Windows yang terpasang.
// Hasil disimpan di memori supaya kalimat yang sama berikutnya langsung diputar tanpa internet.
const ttsCache = new Map();
const ttsDir = () => path.join(app.getPath('userData'), 'tts');
ipcMain.handle('ttsId', async (_, text) => {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 180);
  if (!text) return null;
  if (ttsCache.has(text)) return ttsCache.get(text);
  const file = path.join(ttsDir(), require('crypto').createHash('sha1').update(text).digest('hex') + '.mp3');
  try {   // kalimat yang pernah diambil tersimpan di disk: langsung terdengar, juga tanpa internet
    const b = fs.readFileSync(file);
    if (b.length > 500) { const d = 'data:audio/mpeg;base64,' + b.toString('base64'); ttsCache.set(text, d); return d; }
  } catch {}
  try {
    const r = await fetch('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=id&q=' + encodeURIComponent(text), {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Referer: 'https://translate.google.com/' },
      signal: AbortSignal.timeout(3500)
    });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length < 500) return null;
    try { fs.mkdirSync(ttsDir(), { recursive: true }); fs.writeFileSync(file, b); } catch {}
    const d = 'data:audio/mpeg;base64,' + b.toString('base64');
    if (ttsCache.size > 40) ttsCache.clear();
    ttsCache.set(text, d);
    return d;
  } catch { return null; }
});
ipcMain.on('openWinSettings', (_, k) => { const m = { mic: 'ms-settings:privacy-microphone', sound: 'ms-settings:sound' }; if (m[k]) shell.openExternal(m[k]).catch(() => {}); });
app.on('will-quit', vcKill);

// ===== Chat antar pemain (lewat server sendiri, lihat folder ChatServer) =====
const chatMod = require('./chat');
let chatI = null, lanI = null;
const lanGet = () => lanI || (lanI = require('./lan').create({ dataDir: path.join(app.getPath('userData'), 'lan-server'), ver: app.getVersion() }));
const chatGet = () => chatI || (chatI = chatMod.create({
  file: path.join(app.getPath('userData'), 'chat.json'),
  version: app.getVersion(),
  emit: (ch, p) => { if (w && !w.isDestroyed()) w.webContents.send(ch, p); },
  notify: (title, body) => { try { if (Notification.isSupported()) { const n = new Notification({ title: String(title).slice(0, 80), body: String(body).slice(0, 200) }); n.on('click', bringFront); n.show(); } } catch {} },
  unfocused: () => !w || w.isDestroyed() || !w.isVisible() || !w.isFocused(),
  lan: lanGet()
}));
ipcMain.handle('chatState', () => chatGet().snapshot());
ipcMain.handle('chatSetup', (_, c) => chatGet().setup(c));
ipcMain.handle('chatReset', () => chatGet().reset());
ipcMain.handle('chatMsgs', (_, id) => chatGet().msgs(id));
ipcMain.handle('chatSend', (_, to, text) => chatGet().send(to, text));
ipcMain.handle('chatRetry', (_, to, cid) => chatGet().retry(to, cid));
ipcMain.handle('chatNearby', () => chatGet().nearby());
ipcMain.handle('chatLookup', (_, c) => chatGet().lookup(c));
ipcMain.handle('chatAdd', (_, c) => chatGet().add(c));
ipcMain.handle('chatAccept', (_, c) => chatGet().accept(c));
ipcMain.handle('chatRemove', (_, c, keep) => chatGet().remove(c, keep));
ipcMain.on('chatFocus', (_, id) => chatGet().focus(id));
ipcMain.on('chatTyping', (_, id) => chatGet().typing(id));
app.on('before-quit', () => { try { if (chatI) { chatI.stop(); chatI.flush(); } } catch {} try { if (lanI) lanI.stop(); } catch {} });
app.whenReady().then(() => setTimeout(() => { try { if (chatGet().configured()) chatGet().start(); } catch {} }, 4500));



// ===== System tray =====
// Jendela disembunyikan (bukan ditutup), jadi musik, hotkey global Ctrl+Alt+J, dan pelacak sesi tetap berjalan.
const TRAY_PNG16 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAACAUlEQVR42n2TPWtUQRSGn3Nm5ubjkmgl/gQbjVZLeiu/iH/ASiwkEiSKTcKSHxBFCAj6DwQhWEREERtt1KCNINjbREHNJu7unXMs7t3srooDw8zAvM97eGeOtNuua2tiF1b8VCw4o31mMAiOqEEExCEIHoEk7HqPJ/fW5V277SoA51f9SprgboTJ4KAOoZlje4MASKaXuyxv3JENObvicynwPgrQpwqOqEMSEKsBOgJTw5MSI2CZVkywUCSwfaoAUaldur9gMkJSwEYqESBTFQWxylzUIJTB8EDtPHCaPwFlAXudGhIZq0bUQIxSxTAdEUeg6sLCaVi9BiePwf5P8KoGHUCACKbBkfBnaECnA0ePwPJVuHwJDpXQ+d7c4yBUiVo/GYyIzSEouIMZzLdg7jg8fwqvXg4BGeo0tQEEB5X6LIyPEKAIzZ1GEw2i+L8rMAORWrj9FrY2YecLzJbNxxpUoAwBB3SDchq+7sCjh/DxQ/2kh2eAPAxSDWLzcdwbsWSYTPDiGXz+BD++Na42Lm5Cl6jOXnDEDQ9SQwKw/aZ2nS3/Fqrj6ngw9rWAx96HFIhiVGpkMfL0BDkKmUxWH5lGlYRIRhw2BWDxui9OFdyOkAYN87+mwsi9Hrdu3pd1GbTz0pK3phLnyMxIhQSGgYZmTYIXym7VZevGA3ndbrv+BjAR/WpV88e6AAAAAElFTkSuQmCC';
const TRAY_PNG32 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAElklEQVR42rWXTYgcVRDHf1X9umd2dzZLCEYJBqIYFDQiHj0JwSAoXmT0kkME80EIbFRiRCGwNz3F6GFJJFfBXRB1ESNhMWKCBD0EhQiJQQ8agpGYj9Wdne5+5aG73Z6ezwR8MLzp7tf9r/evf1W9Ekqj2bRgfl7S/67ftimWCQDiFYTKmGTwiGpYA/yRGbneD0OqD7a9ZRvHI3aKsY2UjQJOLFsbWPaCFLPP5/yelmcwARSSQLgswmLyNx8ce18ulY2QMvizh+zF0DEbRqz1MZCugmkFvOu6zzMFAoHQQdpmqd1m/+xhOV5gSvHnuUPWdDXmLAZLiAUCBRnVgNLOe60xMXyguHoEK8u8/F5uhIDJM2+ywUX8pNCwFK8QdH2kQvOdXOPxTkGFxFIePnyYSwpi6thTqzNpMen/BS6ZK9RSfD0iEmMaxByYKDztY0y0B+W9BNaP/gHgxfcATWNM4KlduyzU5kHWiHEvKaKGDtu5T0Gl09+jgufPxFJEjHumQu7S5ZhQCtptMDgephqQtCGOwentgVe+q94I1UVYx8M+4E5geRm2PQH7d8DaBizdysNMRwPXUqSogXOYo3TDDET6+Dq/bwaPPwKbN8GnX8KpM2ApjNczhmCEsM3FYHn+IBhR7YX13kOjAdufh4P74IH7YGkp04fT0XJGkYKVcvIYBl6sUUjTzJDN98Mb07C9CfUI/lnKMp8yJGEZ1IHMBSWLBoVWuRqJZIZ4y6Ji65Pw2Bb4bAG+/y5jol7L3FNmosCgyoDacHCtGAEZOLlb1q2Dl3bAnt1w93q4dT3ThZbe1YoxbhJIPYj2TzZVdfcaqplAzWDLo/DgQ3D6a1g8AT7pdgN3ogG1XLoDDClGGMJYvdv48jdpFRrILfFDdj6IAe8zFkTg5wuw8DH8chEaE5kosW4NWFWEOigPWCd1xTBbdcGtm3Diczh7Os+aU5kIse5oKJh0lA4TDNIAq3N11wBnv4UTC3DtT2iMZxuxpEdhK7E91isM+2qgxIL3OVMCv/8GC5/A+R+zPDDZyHfte1fV8gmqgwG1LKb7ZsT8ZzndrRYsnoRTixC3YHIiA7Vex7jqianqgi6hWW/1ikEYwMUL8NGHcOUyTIzD+HgOzBBw605oLmkjtaCzFPeqamYwUYcz38AXNyCNYc1kTveo4GUNFOKNJkkUfIfQ+pTUQOHGX1lYjdWy4tMvWw7KqDmOD4VUN8FNgcuBYAp+4GHCsuO1GJgfUPUGRJN6zAkmnj9uXuOqzsyID+Bk6BB81kwMqudd6r7NAyzgaw5R4auZeWkrmKTKbNyiFSiKxw9tQu4QXAzvBGm38R6OAGiziR59R371CXvrEeoyIxI8Pm8oTBhxzn+U/guYeDxGoiATNYIk4dUDR+X8XNaYrLZm+16xnfWQI5FjLKm0Zr12pzZCIcvPkzUHcUySJBx47Zi8O9e04IV5Sbua0+lpezAK2YtnK54NYriubDbgmNXDiNTBlUA5tbLC7OvH5Yeu5rRX6zw3Z8G5c6yXFi5JVtfVq9Wo1Xk5Vk4yAVZT0ijm6u5jEgMUOy/W/AuBx60vSZXZxgAAAABJRU5ErkJggg==';
let tray = null, quitting = false, nowPlaying = null;
app.on('before-quit', () => { quitting = true; });
function trayIcon() {
  const img = nativeImage.createEmpty();
  img.addRepresentation({ scaleFactor: 1, width: 16, height: 16, buffer: Buffer.from(TRAY_PNG16, 'base64') });
  img.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: Buffer.from(TRAY_PNG32, 'base64') });
  return img;
}
const musicCmd = c => { if (w && !w.isDestroyed()) w.webContents.send('musicCmd', c); };
const trayTxt = s => String(s).replace(/&/g, '&&');
function trayMenu() {
  const items = [{ label: 'Buka Game Library', click: bringFront }, { type: 'separator' }];
  if (nowPlaying) {
    items.push({ label: trayTxt(('♪ ' + nowPlaying.title + (nowPlaying.artist ? ' · ' + nowPlaying.artist : '')).slice(0, 60)), enabled: false });
    items.push({ label: nowPlaying.playing ? 'Jeda' : 'Putar', click: () => musicCmd('toggle') });
    items.push({ label: 'Lagu berikutnya', click: () => musicCmd('next') });
    items.push({ label: 'Lagu sebelumnya', click: () => musicCmd('prev') });
    items.push({ type: 'separator' });
  }
  items.push({ label: 'Keluar', click: () => app.quit() });
  return Menu.buildFromTemplate(items);
}
function trayRefresh() {
  if (!tray || tray.isDestroyed()) return;
  tray.setContextMenu(trayMenu());
  tray.setToolTip(nowPlaying ? ((nowPlaying.playing ? '▶ ' : '⏸ ') + nowPlaying.title + (nowPlaying.artist ? ' · ' + nowPlaying.artist : '')).slice(0, 120) : (gmOn ? 'Game Library · Mode Game aktif' : 'Game Library'));
}
function trayApply() {   // buat atau hapus ikon tray sesuai pengaturan
  const on = prefs.tray !== false;
  if (on && !tray) {
    try {
      tray = new Tray(trayIcon());
      tray.on('click', bringFront);
      tray.on('double-click', bringFront);
      trayRefresh();
    } catch { tray = null; }
  } else if (!on && tray) {
    try { tray.destroy(); } catch {}
    tray = null;
    if (w && !w.isDestroyed() && !w.isVisible()) bringFront();   // jangan sampai jendela tersembunyi tanpa ikon
  }
}
function toTray() {
  if (!w || w.isDestroyed()) return;
  w.hide();
  if (!prefs.trayHint) {   // petunjuk sekali saja, supaya tidak mengira aplikasinya tertutup
    prefs = { ...prefs, trayHint: true };
    try { writeAtomic(prefFile(), JSON.stringify(prefs)); } catch {}
    try { if (Notification.isSupported()) new Notification({ title: 'Game Library masih berjalan', body: 'Klik ikon di system tray untuk membukanya lagi. Musik dan pintasan ' + openAccel().replace(/Control/g, 'Ctrl').replace(/\+/g, '+') + ' tetap aktif.', silent: true }).show(); } catch {}
  }
}
ipcMain.on('nowPlaying', (_, info) => {
  nowPlaying = info && info.title ? { title: String(info.title).slice(0, 120), artist: String(info.artist || '').slice(0, 80), playing: !!info.playing } : null;
  trayRefresh();
  if (hkAt && Date.now() - hkAt < 2500 && nowPlaying && !(w && !w.isDestroyed() && w.isVisible() && w.isFocused())) {   // ganti lagu lewat tombol pintas saat jendela tidak di depan: tampilkan judulnya
    hkAt = 0;
    try { if (Notification.isSupported()) new Notification({ title: nowPlaying.playing ? '♪ Sedang diputar' : '⏸ Dijeda', body: nowPlaying.title + (nowPlaying.artist ? ' · ' + nowPlaying.artist : ''), silent: true }).show(); } catch {}
  }
});


// Laporan masalah: info sistem + isi error.log
ipcMain.handle('diag', () => {
  let log = '', nb = 0;
  try { log = fs.readFileSync(path.join(app.getPath('userData'), 'error.log'), 'utf8').split('\n').slice(-30).join('\n'); } catch {}
  try { nb = fs.readdirSync(backupDir()).length; } catch {}
  const l = load();
  return { dir: app.getPath('userData'), log, backups: nb, games: l.length, missing: l.filter(g => g.missing).length, v: process.versions };
});
ipcMain.on('openData', () => { try { shell.openPath(app.getPath('userData')); } catch {} });

// Perbarui latar dan info untuk semua game yang belum punya latar
ipcMain.handle('refreshAll', async () => {
  const todo = load().filter(g => !g.bg && !g.vid);
  let n = 0;
  for (const g of todo) { try { if (await fetchArt(g.id, g.name, g.store === 'steam' ? { appId: g.appId } : undefined)) n++; } catch {} }
  return { n, total: todo.length, list: load() };
});

// Penyimpanan pengaturan: semua perubahan di tampilan ditulis juga ke settings.json (tahan saat aplikasi ditutup mendadak)
let settings = {}, settingsTimer = null;
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() { try { settings = JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) || {}; } catch { settings = {}; } }
function flushSettings() {
  if (settingsTimer) { clearTimeout(settingsTimer); settingsTimer = null; }
  try { const f = settingsPath(), t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(settings)); fs.renameSync(t, f); } catch {}
}
ipcMain.on('loadSettings', e => { e.returnValue = settings; });
ipcMain.on('saveSetting', (_, k, v) => {
  if (typeof k !== 'string') return;
  if (v === null) delete settings[k]; else settings[k] = String(v);
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = setTimeout(flushSettings, 250);
});
ipcMain.handle('flushSettings', () => { flushSettings(); return true; });
app.on('before-quit', flushSettings);

// ===== JZZ Performance: pemantau sistem =====
const os = require('os');
// Skrip PowerShell (hanya Windows, hanya jalan saat panel Performance dibuka): frekuensi CPU, beban dan memori GPU, suhu ACPI, kecepatan RAM
const PS_SCRIPT = String.raw`$ErrorActionPreference = 'SilentlyContinue'
$static = @{}
# Registry BIOS sering lebih lengkap daripada CIM pada laptop OEM.
$reg = Get-ItemProperty 'HKLM:\HARDWARE\DESCRIPTION\System\BIOS'
$cs = Get-CimInstance Win32_ComputerSystem
$bios = Get-CimInstance Win32_BIOS
$bb = Get-CimInstance Win32_BaseBoard
$product = Get-CimInstance Win32_ComputerSystemProduct
$osInfo = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$manufacturer = [string]$cs.Manufacturer
if (-not $manufacturer) { $manufacturer = [string]$reg.SystemManufacturer }
if (-not $manufacturer) { $manufacturer = [string]$product.Vendor }
$model = [string]$cs.Model
if (-not $model -or $model -match 'System Product Name|To be filled|Default string|Not specified|OEM') { $model = [string]$reg.SystemProductName }
if (-not $model -or $model -match 'System Product Name|To be filled|Default string|Not specified|OEM') { $model = [string]$product.Name }
$board = [string]$bb.Product
if (-not $board -or $board -match 'To be filled|Default string|Not specified') { $board = [string]$reg.BaseBoardProduct }
# Deteksi GPU: CIM, perangkat Plug-and-Play, lalu nvidia-smi dari lokasi driver standar.
$gpuName = ''; $gpuDriver = ''
$v = @(Get-CimInstance Win32_VideoController)
$pn = @(Get-PnpDevice -Class Display -Status OK)
$gpuCandidates = @($v | ForEach-Object { [pscustomobject]@{ Name=[string]$_.Name; Driver=[string]$_.DriverVersion; Ram=[int64]$_.AdapterRAM } })
foreach ($d in $pn) { if ($d.FriendlyName -and -not ($gpuCandidates | Where-Object { $_.Name -eq $d.FriendlyName })) { $gpuCandidates += [pscustomobject]@{ Name=[string]$d.FriendlyName; Driver=''; Ram=0 } } }
$gpu = $gpuCandidates | Sort-Object @{Expression={ if ($_.Name -match 'NVIDIA|GeForce|RTX|GTX|Radeon RX|AMD Radeon.*(6|7|8)') { 0 } elseif ($_.Name -match 'Intel|UHD|Iris|Radeon Graphics') { 2 } else { 1 } }}, @{Expression={ $_.Ram }; Descending=$true} | Select-Object -First 1
if ($gpu) { $gpuName = [string]$gpu.Name; $gpuDriver = [string]$gpu.Driver }
$nvPaths = @((Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue).Source, "$env:ProgramFiles\NVIDIA Corporation\NVSMI\nvidia-smi.exe", "$env:windir\System32\nvidia-smi.exe")
foreach ($np in $nvPaths) { if ($np -and (Test-Path $np)) { $nvInfo = & $np --query-gpu=name,driver_version --format=csv,noheader 2>$null | Select-Object -First 1; if ($nvInfo) { $parts = ([string]$nvInfo).Split(','); $gpuName=$parts[0].Trim(); if ($parts.Count -gt 1) { $gpuDriver=$parts[1].Trim() }; break } } }
# Persentase baterai: .NET Windows PowerStatus, kemudian WMI/ACPI sebagai fallback.
$batPct = $null; $batState = ''; $batName = ''; $batFull = $null; $batDesign = $null
try { Add-Type -AssemblyName System.Windows.Forms; $power = [System.Windows.Forms.SystemInformation]::PowerStatus; if ($power.BatteryChargeStatus -ne 'NoSystemBattery' -and $power.BatteryLifePercent -ge 0) { $batPct = [int][math]::Round($power.BatteryLifePercent * 100); $batState = [string]$power.PowerLineStatus; if ($power.BatteryLifeRemaining -gt 0) { $script:dotnetBatteryMinutes = [int][math]::Round($power.BatteryLifeRemaining / 60) } } } catch {}
$battery = Get-CimInstance Win32_Battery | Select-Object -First 1
$batStatus = Get-CimInstance -Namespace root/WMI -ClassName BatteryStatus | Select-Object -First 1
$batFullObj = Get-CimInstance -Namespace root/WMI -ClassName BatteryFullChargedCapacity | Select-Object -First 1
$batStatic = Get-CimInstance -Namespace root/WMI -ClassName BatteryStaticData | Select-Object -First 1
if ($battery) { $batName = [string]$battery.Name; if ($batPct -eq $null -and $battery.EstimatedChargeRemaining -ne $null) { $batPct=[int]$battery.EstimatedChargeRemaining }; if ($battery.BatteryStatus -in @(6,7,8,9)) { $batState='Charging' } elseif ($battery.BatteryStatus -eq 1) { $batState='Discharging' } }
if ($batPct -eq $null -and $batStatus -and $batFullObj -and [double]$batFullObj.FullChargedCapacity -gt 0) { $batPct=[int][math]::Round(([double]$batStatus.RemainingCapacity/[double]$batFullObj.FullChargedCapacity)*100) }
if ($batStatus -and $batStatus.Charging) { $batState='Charging' } elseif ($batStatus -and $batStatus.Discharging) { $batState='Discharging' }
if ($batFullObj) { $batFull=[double]$batFullObj.FullChargedCapacity }; if ($batStatic) { $batDesign=[double]$batStatic.DesignedCapacity }
$static.gpuName=$gpuName; $static.gpuDriver=$gpuDriver
$static.system = @{
  manufacturer=$manufacturer; model=$model; productName=[string]$product.Name; productVendor=[string]$product.Vendor
  boardManufacturer=[string]$bb.Manufacturer; biosVersion=[string]$bios.SMBIOSBIOSVersion; systemType=[string]$cs.SystemType
  bios=([string]$(if($bios.SMBIOSBIOSVersion){$bios.SMBIOSBIOSVersion}else{$reg.BIOSVersion})); board=$board; windows=[string]$osInfo.Caption; windowsVersion=[string]$osInfo.Version
  cpuName=[string]$cpu.Name; ramGB=[math]::Round(($cs.TotalPhysicalMemory/1GB),1)
  gpuName=$gpuName; gpuDriver=$gpuDriver; batteryName=$batName; batteryPercent=$batPct; batteryStatus=$batState
  batteryFullCapacity=$batFull; batteryDesignCapacity=$batDesign
}
$m = Get-CimInstance Win32_PhysicalMemory | Select-Object -First 1
if ($m) { $static.ramMhz=[int]$m.ConfiguredClockSpeed; if (-not $static.ramMhz) { $static.ramMhz=[int]$m.Speed } }
$batteryHistory = @()
while ($true) {
  $o = @{}; foreach ($k in $static.Keys) { $o[$k]=$static[$k] }
  $sysNow = @{}; foreach ($k in $static.system.Keys) { $sysNow[$k]=$static.system[$k] }; $o.system = $sysNow
  $batteryNow = Get-CimInstance Win32_Battery | Select-Object -First 1
  $batteryWmi = Get-CimInstance -Namespace root/WMI -ClassName BatteryStatus | Select-Object -First 1
  $batteryFullNow = Get-CimInstance -Namespace root/WMI -ClassName BatteryFullChargedCapacity | Select-Object -First 1
  $pctNow = $null; $lineNow = ''; $chgFlag = $false
  try { Add-Type -AssemblyName System.Windows.Forms; $pwr=[System.Windows.Forms.SystemInformation]::PowerStatus; $lineNow=[string]$pwr.PowerLineStatus; $chgFlag=([string]$pwr.BatteryChargeStatus -match 'Charging'); if ($pwr.BatteryChargeStatus -ne 'NoSystemBattery' -and $pwr.BatteryLifePercent -ge 0) { $pctNow=[int][math]::Round($pwr.BatteryLifePercent*100) } } catch {}
  if ($pctNow -eq $null -and $batteryNow -and $batteryNow.EstimatedChargeRemaining -ne $null) { $pctNow=[int]$batteryNow.EstimatedChargeRemaining }
  if ($pctNow -eq $null -and $batteryWmi -and $batteryFullNow -and [double]$batteryFullNow.FullChargedCapacity -gt 0) { $pctNow=[int][math]::Round(([double]$batteryWmi.RemainingCapacity/[double]$batteryFullNow.FullChargedCapacity)*100) }
  if ($pctNow -ne $null) {
    $pctNow=[math]::Max(0,[math]::Min(100,$pctNow)); $o.system.batteryPercent=$pctNow
    $stNow=''
    if ($lineNow -eq 'Offline') { $stNow='Discharging' }
    elseif ($batteryWmi -and $batteryWmi.Charging) { $stNow='Charging' }
    elseif ($chgFlag) { $stNow='Charging' }
    elseif ($batteryNow -and $batteryNow.BatteryStatus -in @(6,7,8,9)) { $stNow='Charging' }
    elseif ($lineNow -eq 'Online') { $stNow='PluggedIn' }
    elseif ($batteryWmi -and $batteryWmi.Discharging) { $stNow='Discharging' }
    elseif ($batteryNow -and $batteryNow.BatteryStatus -eq 1) { $stNow='Discharging' }
    else { $stNow=[string]$lineNow }
    $o.system.batteryStatus=$stNow
    $nowSec=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); $batteryHistory+= [pscustomobject]@{t=$nowSec;p=$pctNow}; $batteryHistory=@($batteryHistory | Where-Object {$_.t -ge ($nowSec-180)})
    $estimate=''; $isDischargingNow=($o.system.batteryStatus -eq 'Discharging'); $isChargingNow=($o.system.batteryStatus -eq 'Charging')
    if ($isDischargingNow -and $batteryNow -and $batteryNow.EstimatedRunTime -gt 0 -and $batteryNow.EstimatedRunTime -lt 71582788) { $estimate='± '+[int]$batteryNow.EstimatedRunTime+' menit tersisa' }
    elseif ($batteryHistory.Count -ge 2) { $first=$batteryHistory[0];$last=$batteryHistory[-1];$elapsed=[double]($last.t-$first.t);$delta=[double]($last.p-$first.p);if ($elapsed -ge 30 -and [math]::Abs($delta) -ge 1) {$rate=($delta/$elapsed)*3600;if ($isDischargingNow -and $rate -lt -0.05) {$estimate='± '+[int][math]::Round(($pctNow/[math]::Abs($rate))*60)+' menit tersisa'} elseif ($isChargingNow -and $rate -gt 0.05) {$estimate='± '+[int][math]::Round(((100-$pctNow)/$rate)*60)+' menit hingga penuh'}} }
    if (-not $estimate) { $estimate=if($isChargingNow){'Menghitung waktu hingga penuh…'}elseif($isDischargingNow){'Menghitung waktu tersisa…'}elseif($pctNow -ge 99){'Baterai hampir penuh'}elseif($stNow -eq 'PluggedIn'){'Terhubung ke charger'}else{'Estimasi belum cukup data'} }; $o.system.batteryTimeRemaining=$estimate
  } else { $o.system.batteryTimeRemaining='Estimasi tidak tersedia'; $o.system.batteryPercent=$null }
  $s=(Get-Counter '\Processor Information(_Total)\Processor Frequency').CounterSamples;if($s){$o.cpuMhz=[int][math]::Round($s[0].CookedValue)}
  $s=(Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage').CounterSamples;if($s){$o.gpuLoad=[math]::Round(($s|Measure-Object -Property CookedValue -Sum).Sum,1)}
  $s=(Get-Counter '\GPU Adapter Memory(*)\Dedicated Usage').CounterSamples;if($s){$o.gpuMemMB=[int][math]::Round((($s|Measure-Object -Property CookedValue -Sum).Sum)/1MB)}
  $t=Get-CimInstance -Namespace root/WMI -ClassName MSAcpi_ThermalZoneTemperature;if($t){$valid=@($t|Where-Object {$_.CurrentTemperature -gt 2732 -and $_.CurrentTemperature -lt 3732});if($valid.Count -gt 0){$o.tempC=[math]::Round((($valid|Select-Object -First 1).CurrentTemperature/10)-273.15,1)}}
  foreach ($np in $nvPaths) { if ($np -and (Test-Path $np)) { $nv=& $np --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>$null|Select-Object -First 1;if($nv){$a=([string]$nv).Split(',');if($a.Count -ge 4){$n0=0.0;$n1=0.0;$n2=0.0;$n3=0.0;if([double]::TryParse($a[0].Trim(),[ref]$n0)){$o.gpuLoad=$n0};if([double]::TryParse($a[1].Trim(),[ref]$n1)){$o.gpuMemMB=[int]$n1};if([double]::TryParse($a[2].Trim(),[ref]$n2)){$o.gpuMemTotalMB=[int]$n2};if([double]::TryParse($a[3].Trim(),[ref]$n3)){$o.gpuTempC=$n3}};break} } }
  $json=($o|ConvertTo-Json -Compress); $sb=New-Object System.Text.StringBuilder; foreach ($ch in $json.ToCharArray()) { if ([int]$ch -gt 126) { [void]$sb.Append([string][char]92 + 'u' + ([int]$ch).ToString('x4')) } else { [void]$sb.Append($ch) } }; [Console]::Out.WriteLine($sb.ToString()); Start-Sleep -Seconds 2
}`
let perfTimer = null, perfPS = null, perfPSData = {}, perfLHM = null, perfLast = null, perfPrev = null, perfDrives = [], perfN = 0;

function psStart() {
  if (perfPS || process.platform !== 'win32') return;
  try {
    const f = path.join(app.getPath('userData'), 'perf.ps1');
    fs.writeFileSync(f, '\ufeff' + PS_SCRIPT);
    perfPS = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    perfPS.stdout.on('data', d => {
      buf += d.toString();
      let k;
      while ((k = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
        if (line.startsWith('{')) { try { perfPSData = JSON.parse(line); } catch {} }
      }
    });
    perfPS.on('exit', () => { perfPS = null; });
    perfPS.on('error', () => { perfPS = null; });
  } catch { perfPS = null; }
}
function psStop() { try { if (perfPS) perfPS.kill(); } catch {} perfPS = null; perfPSData = {}; }

// Sensor tambahan (suhu, kipas, tegangan, daya) bila LibreHardwareMonitor berjalan dengan Remote Web Server
const LHM_GROUPS = /^(voltages|temperatures|fans|powers|clocks|load|controls|data|smalldata|factors|levels|throughput|currents|flows|energy)$/i;
function lhmWalk(n, hw, grp, out) {
  const kids = n.Children || [];
  if (!kids.length && n.Value !== undefined && n.Text !== undefined) { out.push({ hw: hw.t, ic: hw.i, grp, name: String(n.Text), val: n.Value }); return; }
  for (const c of kids) {
    if (LHM_GROUPS.test(c.Text || '')) lhmWalk(c, hw, String(c.Text), out);
    else lhmWalk(c, { t: String(c.Text || hw.t), i: String(c.ImageURL || hw.i || '') }, grp, out);
  }
}
const lhmNum = v => { const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };
function lhmPick(list, grp, res, fallback = true) {
  const g = list.filter(s => (s.grp || '').toLowerCase() === grp);
  for (const re of res) { const s = g.find(x => re.test(x.name)); if (s) return lhmNum(s.val); }
  return fallback && g[0] ? lhmNum(g[0].val) : null;
}
async function lhmFetch() {
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 700);
    const r = await fetch('http://127.0.0.1:8085/data.json', { signal: ctl.signal });
    clearTimeout(t);
    const j = await r.json(), out = [];
    lhmWalk(j, { t: '', i: '' }, '', out);
    perfLHM = out.length ? out : null;
  } catch { perfLHM = null; }
}
function findDrives() {
  perfDrives = [];
  if (process.platform === 'win32') {
    for (const L of 'CDEFGHIJKLMNOPQRSTUVWXYZ') { try { const root = L + ':\\'; if (fs.existsSync(root)) perfDrives.push({ n: L + ':', r: root }); } catch {} }
  } else perfDrives.push({ n: '/', r: '/' });
}
function perfStep() {
  perfN++;
  const cpus = os.cpus(), ps = perfPSData || {}, L = perfLHM || [];
  const now = cpus.map(c => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
  let per = [];
  if (perfPrev && perfPrev.length === now.length) per = now.map((c, k) => { const dt = c.total - perfPrev[k].total, di = c.idle - perfPrev[k].idle; return dt > 0 ? Math.max(0, Math.min(100, (1 - di / dt) * 100)) : 0; });
  perfPrev = now;
  const load = per.length ? per.reduce((a, b) => a + b, 0) / per.length : 0;
  const tot = os.totalmem(), used = tot - os.freemem();
  if (perfN % 2 === 1) lhmFetch();
  const cpuS = L.filter(s => /cpu/i.test(s.ic));
  const gpuS = L.filter(s => !/cpu|mainboard|chip|ram|hdd|nic/i.test(s.ic) && /nvidia|ati\.png|amd|gpu|intel|radeon|geforce/i.test(s.ic + ' ' + s.hw));
  const base = (cpus[0] && cpus[0].speed) || 0;
  const cClock = lhmPick(cpuS, 'clocks', [/core.*#1/i, /core/i]);
  const freq = ps.cpuMhz || cClock || base || null;
  const disks = [];
  for (const d of perfDrives) { try { const s = fs.statfsSync(d.r), total = Number(s.blocks) * Number(s.bsize); if (total > 0) disks.push({ n: d.n, total, used: total - Number(s.bfree) * Number(s.bsize) }); } catch {} }
  perfLast = {
    cpu: { model: ((cpus[0] && cpus[0].model) || '').replace(/\s+/g, ' ').trim(), threads: cpus.length, load, per, freq, max: Math.max(base * 1.5, freq || 0) || null,
      tempC: lhmPick(cpuS, 'temperatures', [/package|tctl|tdie|cpu/i, /average|max/i]) ?? ps.tempC ?? null,
      powerW: lhmPick(cpuS, 'powers', [/package|cpu/i]), voltage: lhmPick(cpuS, 'voltages', [/vcore|core|vid/i]) },
    mem: { totalGB: tot / 1073741824, usedGB: used / 1073741824, pct: tot ? used / tot * 100 : 0, mhz: ps.ramMhz || null },
    gpu: { name: ps.gpuName || null, driver: ps.gpuDriver || null,
      load: lhmPick(gpuS, 'load', [/gpu core|core/i]) ?? (ps.gpuLoad != null ? Math.min(100, ps.gpuLoad) : null),
      memMB: lhmPick(gpuS, 'smalldata', [/memory used|used/i], false) ?? ps.gpuMemMB ?? null, memTotalMB: ps.gpuMemTotalMB ?? lhmPick(gpuS, 'smalldata', [/memory total|total/i], false),
      clock: lhmPick(gpuS, 'clocks', [/gpu core|core/i]), memClock: lhmPick(gpuS, 'clocks', [/memory/i], false),
      tempC: lhmPick(gpuS, 'temperatures', [/gpu core|core|gpu/i]) ?? ps.gpuTempC ?? null, powerW: lhmPick(gpuS, 'powers', [/package|gpu|core/i]), voltage: lhmPick(gpuS, 'voltages', [/core|gpu/i]) },
    fans: L.filter(s => (s.grp || '').toLowerCase() === 'fans').map(s => ({ n: s.name, rpm: lhmNum(s.val) })),
    system: ps.system || null,
    disks, uptime: os.uptime(), lhm: !!perfLHM, ps: Object.keys(ps).length > 0
  };
}
function perfStopAll() { if (perfTimer) clearInterval(perfTimer); perfTimer = null; psStop(); }
ipcMain.on('perfStart', () => {
  if (perfTimer) return;
  perfPrev = null; perfN = 0; perfLHM = null;
  findDrives(); psStart(); lhmFetch();
  perfStep(); perfTimer = setInterval(perfStep, 2000);
});
ipcMain.on('perfStop', perfStopAll);
ipcMain.handle('perfGet', () => perfLast);
app.on('before-quit', perfStopAll);

ipcMain.on('fs', () => w.setFullScreen(!w.isFullScreen()));

// ===== Layar pembuka JZZ: jendela terpisah, langsung tampil tanpa menunggu aplikasi utama =====
const prefFile = () => path.join(app.getPath('userData'), 'prefs.json');
let prefs = { intro: true, vo: true };
let splash = null, splashFin = false, mainReady = false;
let fading = false;
function fadeSplash() {
  if (fading) return;
  fading = true;
  const s = splash;
  let o = 1;
  setTimeout(() => {
    const t = setInterval(() => {
      if (!s || s.isDestroyed()) return clearInterval(t);
      o -= 0.022;   // larut pelan (±0,75 detik) ke library
      if (o <= 0) { clearInterval(t); s.close(); } else s.setOpacity(o);
    }, 16);
  }, 0);
}
function showMain() {
  if (!(mainReady && splashFin)) return;
  if (w && !w.isDestroyed() && !w.isVisible()) { w.show(); w.webContents.send('shown'); }
  if (splash && !splash.isDestroyed()) fadeSplash();
}
ipcMain.on('setPrefs', (_, p) => { prefs = { ...prefs, ...p }; try { writeAtomic(prefFile(), JSON.stringify(prefs)); } catch {} });
ipcMain.on('setPrefs', () => { applyHotkey(); trayApply(); gmUpdate(); });
ipcMain.on('splashDone', () => { splashFin = true; showMain(); });

app.whenReady().then(() => {
  if (!gotLock) return;
  loadSettings();
  app.setAppUserModelId('com.jzz.gamelibrary');
  Menu.setApplicationMenu(null);
  nativeTheme.themeSource = 'dark';   // bilah judul Windows ikut gelap
  try { prefs = { ...prefs, ...JSON.parse(fs.readFileSync(prefFile(), 'utf8')) }; } catch {}
  applyHotkey();
  trayApply();
  if (prefs.gmPrev && sessions.size === 0) { try { gmPowerOff(); } catch {} }   // aplikasi sebelumnya tertutup saat Mode Game aktif
  if (prefs.intro) {
    const wa = screen.getPrimaryDisplay().workArea;
    splash = new BrowserWindow({
      x: wa.x, y: wa.y, width: wa.width, height: wa.height, frame: false, resizable: false, skipTaskbar: true,
      alwaysOnTop: true, show: false, backgroundColor: '#000000',
      webPreferences: { nodeIntegration: true, contextIsolation: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false }
    });
    splash.once('ready-to-show', () => splash.show());
    splash.on('closed', () => { splashFin = true; showMain(); });
    const sq = { vo: prefs.vo ? '1' : '0' };
    try {   // latar layar pembuka: satu gambar acak dari library game (kalau ada)
      const pool = load().filter(g => g.bg && /\.(jpe?g|png|webp)$/i.test(g.bg) && fileOk(g.bg));
      if (pool.length) sq.bg = pool[Math.floor(Math.random() * pool.length)].bg;
    } catch {}
    splash.loadFile('splash.html', { query: sq });
  } else splashFin = true;
  w = new BrowserWindow({
    width: 1280, height: 720, show: false, icon: path.join(__dirname, 'icon.ico'), backgroundColor: '#05070f', title: 'Game Library',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  // WebHID untuk mendeteksi gamepad yang baru dicolok (tanpa menunggu tombol ditekan). Hanya gamepad/joystick yang
  // diizinkan; keyboard, mouse, dan perangkat HID lain tetap tertutup untuk halaman.
  try {
    w.webContents.session.setDevicePermissionHandler(d => {
      if (d.deviceType !== 'hid' || !d.device) return false;
      return (d.device.collections || []).some(c => c.usagePage === 1 && (c.usage === 4 || c.usage === 5));
    });
  } catch {}
  w.maximize();
  w.once('ready-to-show', () => { mainReady = true; showMain(); });
  setTimeout(() => { mainReady = true; if (!splash || splash.isDestroyed()) splashFin = true; showMain(); }, 12000);   // pengaman
  w.webContents.once('did-finish-load', () => { setTimeout(() => checkMissing(true), 1500); setTimeout(() => { try { gh().note(load()); gh().backfill(load()); } catch {} }, 5000); if (process.argv.includes('--hotkey')) setTimeout(greet, 2200); });   // dibuka lewat tombol pintasan saat aplikasi tertutup
  w.on('focus', () => checkMissing());
  w.on('resize', () => layout());
  w.on('minimize', () => { if (tray && prefs.tray !== false && !quitting) toTray(); });   // minimalkan = sembunyikan ke tray
  w.on('close', e => { if (!quitting && tray && prefs.trayClose === true) { e.preventDefault(); toTray(); } });   // opsional: tombol X juga ke tray
  w.on('enter-full-screen', () => layout());
  w.on('leave-full-screen', () => layout());
  w.loadFile('index.html');
  setImmediate(() => { load(); setTimeout(shrinkCovers, 10000); setTimeout(backup, 15000); setTimeout(cloudAuto, 25000); setInterval(cloudAuto, 30 * 60 * 1000); });
});
app.on('window-all-closed', () => app.quit());
