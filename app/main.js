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

// Pencari file .exe game: ts/src/cariexe.ts
const { findExe, findGames, norm } = require('./cariexe');
const fileOk = u => { try { return !!u && fs.existsSync(fileURLToPath(u)); } catch { return false; } };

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
// Cari dan unduh trailer: ts/src/videocari.ts
let ytI = null;
const ytGet = () => ytI || (ytI = require('./youtube').create({ dir: path.join(app.getPath('userData'), 'tools'), log: vidLog }));
const { VID_HARD_MB, VID_H, vidUrlOk, toHttps, vidQ, jfetch, steamMovieSources, pickDirect, vidLog, steamResolve, qVariants, simScore, vidSearch, vidDownload, vidDownloadSegs, steamMovieDownload } = require('./videocari').create({ UA, bgDir, norm, jac: (a, b) => jac(a, b), yt: () => ytGet() });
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
// Latar, sampul, dan logo otomatis: ts/src/latar.ts
const { jac, rmOwn, fetchArt, queueArt, queueCover, queueLogo } = require('./latar').create({
  load, save, segarkan: () => { if (w && !w.isDestroyed()) w.webContents.send('refresh', load()); },
  bgDir, norm, qVariants, toHttps, getJSON, download, unduhTrailer: (m, base) => steamMovieDownload(m, base), log: vidLog,
  image: () => nativeImage, cover: steamcover
});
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


// Pengingat istirahat: ts/src/istirahat.ts (dibuat di sini karena dipakai oleh modul di bawahnya)
const { startBreak, stopBreak } = require('./istirahat').create({
  menit: () => +prefs.breakMin || 0,
  notifikasi: (title, body) => { if (Notification.isSupported()) new Notification({ title, body }).show(); }
});

// Opsi peluncuran (kompatibilitas, administrator): ts/src/peluncuran.ts
const { compatFlags, compatApply } = require('./compat');   // ts/src/compat.ts
const { launchOpts, launchAdmin } = require('./peluncuran').create({
  load: () => load(), save: l => save(l), touch: id => touch(id), watchProcs: (g, pid, exited) => watchProcs(g, pid, exited),
  startBreak: name => startBreak(name), gmUpdate: () => gmUpdate()
});
ipcMain.handle('launchOpts', (_, id, o) => launchOpts(id, o));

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
// Penyimpanan galeri screenshot: ts/src/galeri.ts
const { shotPath, shotFile, shotList, shotRm, shotStore, shotAddTo, shotImport } = require('./galeri').create({ dataDir: () => app.getPath('userData'), image: () => nativeImage, load, save });
const shotCandidates = require('./shotfind').create(() => launchers.steamRoot());   // ts/src/shotfind.ts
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
const harga = require('./steamprice').create({ jfetch: u => jfetch(u), varian: n => qVariants(n), mirip: (a, b) => simScore(a, b) });   // ts/src/steamprice.ts
ipcMain.handle('steamFind', (_, name) => harga.find(name));
ipcMain.handle('steamPrices', (_, ids) => harga.prices(ids));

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
const { gmPowerOn, gmPowerOff } = require('./gmpower').create({ prefs: () => prefs, put: o => prefPut(o) });   // ts/src/gmpower.ts
let gmOn = false, gmQ = Promise.resolve(), hkAt = 0;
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
// Menu alat (disk, info PC, laporan folder, ukuran game): ts/src/alat.ts
let alatI = null;
const alat = () => alatI || (alatI = require('./alat').create({
  load, dataDir: () => app.getPath('userData'), isRoblox: g => isRobloxGame(g), pintasan: f => shell.readShortcutLink(f), ukuran: gamesize,
  tampil: (title, message, detail) => dialog.showMessageBox(w, { title, message, detail, buttons: ['Tutup'] })
}));
ipcMain.handle('disks', () => alat().disks());
ipcMain.handle('pcInfo', (_, kind) => alat().pcInfo(kind));
ipcMain.handle('health', () => alat().health());
ipcMain.handle('report', (_, kind, id) => alat().report(kind, id));
ipcMain.handle('bigFiles', (_, id) => alat().bigFiles(id));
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

// Pelacak waktu main: ts/src/sesi.ts
const { sessions, sessionTick, recordSession, watchers, watchStore, watchProcs, isRobloxGame, STORE } = require('./sesi').create({
  load, save, touch, gmUpdate, startBreak, stopBreak, launchers, roblox, pintasan: f => shell.readShortcutLink(f),
  kirim: (kanal, data) => { if (w && !w.isDestroyed()) w.webContents.send(kanal, data); }
});
app.on('before-quit', () => { for (const pid of [...sessions.keys()]) { const s = sessions.get(pid), ms = sessionTick(pid, true); if (s && ms >= 0) recordSession(s.id, s.t0, ms); } });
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
ipcMain.handle('gameSize', (_, id) => alat().gameSize(id));
ipcMain.handle('diagSesi', () => [...sessions.values()].map(s => (load().find(x => x.id == s.id) || {}).name || s.id));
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
  // Hades II menolak jalan ("Script modification detected") kalau dibuka langsung oleh launcher, padahal klik dua kali normal:
  // serahkan ke Windows Explorer. Waktu main dipantau dari proses di folder game.
  if (process.platform === 'win32' && /^hades2\.exe$/i.test(path.basename(g.exe)) && !parseArgs(g.args).length) {
    // lewat pintasan, supaya folder kerjanya pasti folder game (tanpa itu berkas di Content tidak ditemukan)
    const lnk = path.join(app.getPath('userData'), 'hades2.lnk');
    try { fs.rmSync(lnk, { force: true }); if (!shell.writeShortcutLink(lnk, 'create', { target: g.exe, cwd: path.dirname(g.exe) })) return open(); } catch { return open(); }
    const c = spawn('explorer.exe', [lnk], { detached: true, stdio: 'ignore' });
    c.on('error', () => open());
    c.on('spawn', () => { c.unref(); watchProcs(g, 0, () => t0); res('ok'); startBreak(g.name); gmUpdate(); });
    return;
  }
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

// ===== Media (YouTube, TikTok, dll) di dalam aplikasi: ts/src/media.ts =====
const { layout, closeMedia, open: mediaOpen, nav: mediaNav } = require('./media').create({
  jendela: () => w, buatTampilan: webPreferences => new WebContentsView({ webPreferences }),
  sesi: () => session.fromPartition('persist:media'), blokirIklan: () => prefs.adblock !== false
});
ipcMain.on('mediaOpen', (_, url, auto) => mediaOpen(url, auto));
ipcMain.on('mediaClose', closeMedia);
ipcMain.on('mediaNav', (_, a) => mediaNav(a));

// Data tambahan per game: rating (0-5), catatan, status
ipcMain.handle('statSql', () => require('./statsql').laporan(load()));   // ts/src/statsql.ts, kueri di app/sql
ipcMain.handle('setField', (_, id, k, v) => {
  if (!['rating', 'note', 'status', 'cat'].includes(k)) return load();
  const l = load(), g = l.find(x => x.id == id);
  if (g) g[k] = k === 'rating' ? Math.max(0, Math.min(5, +v || 0)) : String(v || '').slice(0, 500);
  save(l);
  return load();
});

// Cadangan library (ekspor, impor, otomatis): ts/src/cadangan.ts
const { backupDir, backup, libMergeFile, exportLib, importLib, openBackups } = require('./cadangan').create({
  dialog, shell, jendela: () => w, userData: () => app.getPath('userData'), db: () => db(), load: () => load(), save: l => save(l)
});
ipcMain.handle('exportLib', exportLib);
ipcMain.handle('importLib', importLib);
ipcMain.on('openBackups', openBackups);

// ===== Cadangan ke folder cloud (OneDrive / Google Drive / Dropbox) =====
// Aplikasi hanya menyalin berkas ke folder yang disinkronkan aplikasi cloud Anda; sinkronisasinya dikerjakan aplikasi cloud itu.
// Isi: library per hari (14 terakhir) dan settings.json terbaru. Gambar latar dan galeri screenshot tidak ikut (ukurannya besar).
const prefPut = o => { prefs = { ...prefs, ...o }; try { writeAtomic(prefFile(), JSON.stringify(prefs)); } catch {} };
const cloud = require('./cloud').create({   // ts/src/cloud.ts
  prefs: () => prefs, put: prefPut, load, writeAtomic, settings: () => settings, flushSettings, settingsPath: () => settingsPath(),
  warn: msg => { try { if (w && !w.isDestroyed()) w.webContents.send('infoMsg', msg); } catch {} }
});
const { root: cloudRoot, backup: cloudBackup, auto: cloudAuto, files: cloudFiles } = cloud;
app.on('before-quit', () => { try { cloudBackup(false); } catch {} });
const { cloudCandidates, dirOk } = require('./cloudfind');   // ts/src/cloudfind.ts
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


ipcMain.handle('pickMusic', async () => {
  const r = await dialog.showOpenDialog(w, { title: 'Pilih lagu', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'] }] });
  if (r.canceled) return [];
  return r.filePaths.map(p => ({ name: path.basename(p).replace(/\.[^.]+$/, ''), url: pathToFileURL(p).href }));
});


// ===== Musik: perpustakaan lagu, playlist, sampul album =====
// Disimpan di music.json (folder data aplikasi); sampul album sebagai file kecil di music-art/ (bukan di localStorage)
// Perpustakaan lagu dan sampul album: ts/src/pustaka.ts
const { artDir, mlib, msave, mid, saveArt, artFromFile, addTracks, expandPaths, AUDIO_FILTER, autoArt } = require('./pustaka').create({
  dataDir: () => app.getPath('userData'), image: () => nativeImage, music, cariSampul: t => songart.find(t),
  kirim: (kanal, data) => { if (w && !w.isDestroyed()) w.webContents.send(kanal, data); }
});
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
const { readText, findLyrics, findLyricsFast } = require('./locallyrics');   // ts/src/locallyrics.ts
const lirik = require('./lyrics').create({ dir: () => path.join(app.getPath('userData'), 'lyrics'), readTags: p => music.readTags(p) });   // ts/src/lyrics.ts
ipcMain.handle('mLyrics', (_, id, dur, web, force) => { const t = mlib().tracks.find(x => x.id === id); return t ? lirik.get(t, dur, web, force) : null; });
ipcMain.handle('mLyricsAll', () => lirik.all(mlib().tracks.slice()));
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
const playlist = require('./playlist').create({ lib: mlib, save: msave, newId: mid });   // ts/src/playlist.ts
ipcMain.handle('plNew', (_, name, ids) => playlist.baru(name, ids));
ipcMain.handle('plRename', (_, id, name) => playlist.ganti(id, name));
ipcMain.handle('plDel', (_, id) => playlist.hapus(id));
ipcMain.handle('plAdd', (_, id, ids) => playlist.tambah(id, ids));
ipcMain.handle('plRemove', (_, id, ids) => playlist.keluarkan(id, ids));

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

// Tombol pintas global dan pintasan buka aplikasi: ts/src/pintasan.ts
const { bringFront, applyHotkey, setOpenKey, openAccel, greet } = require('./pintasan').create({
  app, globalShortcut, jendela: () => w, prefs: () => prefs, prefPut: p => prefPut(p),
  tangkapLayar: () => captureShot(), musik: c => { hkAt = Date.now(); musicCmd(c); }
});
ipcMain.handle('setOpenKey', (_, accel) => setOpenKey(accel));
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch {} });

// ===== Perintah suara: pengenal ucapan bawaan Windows (System.Speech), offline, tanpa akun / kunci =====
const voice = require('./voice').create(() => app.getPath('userData'));   // ts/src/voice.ts
// Menyiapkan di latar belakang (saat animasi pembuka) supaya mendengarkan bisa langsung mulai
ipcMain.handle('voicePrep', (_, groups) => voice.prep(groups));
ipcMain.handle('voiceListen', (_, groups) => voice.listen(groups, () => { if (w && !w.isDestroyed()) w.webContents.send('voiceState', 'listening'); }));
ipcMain.on('voiceStop', voice.stop);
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
const tts = require('./tts').create(() => path.join(app.getPath('userData'), 'tts'));   // ts/src/tts.ts
ipcMain.handle('ttsId', (_, text) => tts(text));
ipcMain.on('openWinSettings', (_, k) => { const m = { mic: 'ms-settings:privacy-microphone', sound: 'ms-settings:sound' }; if (m[k]) shell.openExternal(m[k]).catch(() => {}); });
app.on('will-quit', voice.kill);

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
const perf = require('./perf');   // ts/src/perf.ts
ipcMain.on('perfStart', () => perf.start(app.getPath('userData')));
ipcMain.on('perfStop', perf.stop);
ipcMain.handle('perfGet', () => perf.last());
app.on('before-quit', perf.stop);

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
