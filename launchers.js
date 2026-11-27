// Membaca daftar game yang terpasang lewat Steam dan Epic Games Launcher, lalu membukanya lewat launcher aslinya.
// Modul ini murni Node (tanpa Electron) supaya mudah diuji. Hanya membaca berkas milik launcher, tidak pernah menulis.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');

// ---------- Registri Windows (reg.exe bawaan Windows, tanpa paket tambahan) ----------
function regQuery(key, name) {
  return new Promise(res => {
    if (process.platform !== 'win32') return res(null);
    execFile('reg', ['query', key, '/v', name], { windowsHide: true, timeout: 4000 }, (err, out) => {
      if (err) return res(null);
      const m = new RegExp(`^\\s*${name}\\s+REG_\\w+(?:\\s+(.*?))?\\s*$`, 'im').exec(String(out));
      res(m ? (m[1] || '') : null);   // null = nilai tidak ada; '' = ada tetapi kosong
    });
  });
}

// ---------- Pengurai VDF (format teks Valve: "kunci" "nilai" dan blok { }) ----------
function parseVdf(text) {
  const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  const root = {}, stack = [root];
  let key = null, m;
  const un = s => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
  while ((m = re.exec(String(text).replace(/^\uFEFF/, '')))) {
    if (m[2] === '{') {
      const o = {};
      if (key !== null) stack[stack.length - 1][key] = o;
      stack.push(o); key = null;
    } else if (m[2] === '}') {
      if (stack.length > 1) stack.pop();
      key = null;
    } else if (m[1] !== undefined) {
      if (key === null) key = un(m[1]);
      else { stack[stack.length - 1][key] = un(m[1]); key = null; }
    }
  }
  return root;
}
// VDF tidak membedakan huruf besar/kecil pada nama kunci
const vget = (o, k) => { if (!o || typeof o !== 'object') return undefined; const f = Object.keys(o).find(x => x.toLowerCase() === k.toLowerCase()); return f === undefined ? undefined : o[f]; };

// ---------- Steam ----------
// Bukan game: runtime dan alat yang ikut terpasang bersama Steam
const STEAM_NOT_GAME = /^(steamworks common redistributables|steam linux runtime|proton\b|steam controller configs|steamvr\b)/i;
const STEAM_NOT_GAME_IDS = new Set(['228980', '250820']);

async function steamRoot() {
  const cands = [
    await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath'),
    await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'),
    await regQuery('HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Steam'),
    'C:\\Program Files (x86)\\Steam'
  ];
  for (const c of cands) {
    if (!c) continue;
    const p = path.normalize(c);
    if (fs.existsSync(path.join(p, 'steamapps'))) return p;
  }
  return null;
}

// Semua folder library Steam (bisa ada di beberapa drive)
function steamLibraries(root) {
  const libs = new Set([path.join(root, 'steamapps')]);
  try {
    const vdf = parseVdf(fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    const lf = vget(vdf, 'libraryfolders') || {};
    for (const k of Object.keys(lf)) {
      if (!/^\d+$/.test(k)) continue;   // lewati kunci lain seperti TimeNextStatsReport
      const v = lf[k];
      const p = typeof v === 'string' ? v : vget(v, 'path');   // format lama: "1" "D:\\SteamLibrary"; format baru: blok dengan "path"
      if (p) libs.add(path.join(path.normalize(p), 'steamapps'));
    }
  } catch {}
  return [...libs];
}

// Hanya game yang sudah selesai terpasang (StateFlags bit 4 = FullyInstalled)
function steamGames(root) {
  const out = [], seen = new Set();
  for (const lib of steamLibraries(root)) {
    let files = [];
    try { files = fs.readdirSync(lib).filter(n => /^appmanifest_\d+\.acf$/i.test(n)); } catch { continue; }
    for (const n of files) {
      try {
        const st = vget(parseVdf(fs.readFileSync(path.join(lib, n), 'utf8')), 'AppState');
        const appId = String(vget(st, 'appid') || ''), name = String(vget(st, 'name') || ''), inst = String(vget(st, 'installdir') || '');
        if (!/^\d+$/.test(appId) || !name || !inst || seen.has(appId)) continue;
        if (!(parseInt(vget(st, 'StateFlags'), 10) & 4)) continue;
        if (STEAM_NOT_GAME_IDS.has(appId) || STEAM_NOT_GAME.test(name)) continue;
        const dir = path.join(lib, 'common', inst);
        if (!fs.existsSync(dir)) continue;
        seen.add(appId);
        out.push({ store: 'steam', appId, name, dir, uri: `steam://rungameid/${appId}` });
      } catch {}
    }
  }
  return out;
}

// ---------- Epic Games Launcher ----------
function epicManifestDir() {
  const pd = process.env.ProgramData || 'C:\\ProgramData';
  return path.join(pd, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
}
function epicGames(manifestDir) {
  const dir = manifestDir || epicManifestDir(), out = [], seen = new Set();
  let files = [];
  try { files = fs.readdirSync(dir).filter(n => /\.item$/i.test(n)); } catch { return null; }   // null = Epic tidak terpasang
  for (const n of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8').replace(/^\uFEFF/, ''));
      const appName = j.AppName, name = j.DisplayName, loc = j.InstallLocation;
      if (!appName || !name || !loc || seen.has(appName)) continue;
      if (j.bIsIncompleteInstall) continue;                                      // belum selesai dipasang
      if (j.MainGameAppName && j.MainGameAppName !== appName) continue;          // DLC / add-on, bukan game utama
      const cats = (j.AppCategories || []).map(x => String(x).toLowerCase());
      if (cats.includes('applications') && !cats.includes('games')) continue;    // Unreal Engine, dll
      if (!fs.existsSync(loc)) continue;
      seen.add(appName);
      // Bentuk yang sama dengan pintasan desktop buatan Epic sendiri: namespace:catalogItemId:appName
      const id = (j.CatalogNamespace && j.CatalogItemId) ? [j.CatalogNamespace, j.CatalogItemId, appName].map(encodeURIComponent).join('%3A') : encodeURIComponent(appName);
      out.push({
        store: 'epic', appId: appName, name, dir: path.normalize(loc),
        exe: j.LaunchExecutable ? path.join(loc, j.LaunchExecutable) : '',
        uri: `com.epicgames.launcher://apps/${id}?action=launch&silent=true`
      });
    } catch {}
  }
  return out;
}

// ---------- Ringkasan: semua launcher sekaligus ----------
async function discover() {
  const r = { steam: { found: false, games: [] }, epic: { found: false, games: [] } };
  try { const root = await steamRoot(); if (root) { r.steam.found = true; r.steam.games = steamGames(root); } } catch {}
  try { const e = epicGames(); if (e) { r.epic.found = true; r.epic.games = e; } } catch {}
  return r;
}

// ---------- Apakah game sedang berjalan? (untuk mencatat waktu main, karena launcher tidak memberi PID) ----------
// Steam menulis ID game yang sedang berjalan ke registri (RunningAppID).
async function steamRunning(appId) {
  const v = await regQuery('HKCU\\Software\\Valve\\Steam', 'RunningAppID');
  return !!v && parseInt(v, 16) === +appId;
}
// Epic tidak punya penanda serupa: cari proses yang file exe-nya ada di dalam folder game.
function epicRunning(dir) {
  return new Promise(res => {
    if (process.platform !== 'win32') return res(false);
    const d = String(dir).replace(/'/g, "''").replace(/[\\/]+$/, '');
    const ps = `$d='${d}\\'; if (Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1) { 'Y' }`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000 }, (err, out) => res(!err && /Y/.test(String(out))));
  });
}
// Apakah launcher terdaftar di Windows untuk membuka alamat seperti steam:// dan com.epicgames.launcher://
const hasProtocol = async scheme => process.platform !== 'win32' ? true : (await regQuery('HKCR\\' + scheme, 'URL Protocol')) !== null;
const isRunning = g => g.store === 'steam' ? steamRunning(g.appId) : g.store === 'epic' ? epicRunning(g.dir) : Promise.resolve(false);

// ---------- Info pemasangan lokal (untuk Halaman Game): versi/build, ukuran, waktu pembaruan terakhir ----------
// Hanya membaca berkas milik launcher. updated = waktu (ms); approx = perkiraan dari tanggal berkas, bukan catatan resmi.
function installInfo(g) {
  const out = {};
  try {
    if (g.store === 'steam' && g.appId && g.dir) {
      const f = path.join(path.dirname(path.dirname(g.dir)), `appmanifest_${g.appId}.acf`);   // <library>\steamapps\common\<game> -> <library>\steamapps
      const st = vget(parseVdf(fs.readFileSync(f, 'utf8')), 'AppState') || {};
      const n = k => parseInt(vget(st, k), 10) || 0, flags = n('StateFlags'), tgt = n('TargetBuildID'), bid = n('buildid');
      if (bid) out.build = String(bid);
      if (n('SizeOnDisk')) out.size = n('SizeOnDisk');
      if (n('LastUpdated')) out.updated = n('LastUpdated') * 1000;
      const ab = vget(st, 'AutoUpdateBehavior');
      if (ab !== undefined) out.auto = ({ 0: 'Selalu diperbarui', 1: 'Perbarui hanya saat dibuka', 2: 'Prioritas tinggi' })[parseInt(ab, 10)] || '';
      if (flags & 2 || (tgt && bid && tgt !== bid)) out.state = 'Pembaruan tertunda';
      if (flags & (256 | 1024)) out.state = 'Sedang diperbarui';
      if (flags & 512) out.state = 'Pembaruan dijeda';
    } else if (g.store === 'epic' && g.appId) {
      const dir = epicManifestDir();
      for (const n of fs.readdirSync(dir).filter(x => /\.item$/i.test(x))) {
        const fp = path.join(dir, n);
        let j; try { j = JSON.parse(fs.readFileSync(fp, 'utf8').replace(/^\uFEFF/, '')); } catch { continue; }
        if (j.AppName !== g.appId) continue;
        if (j.AppVersionString) out.ver = String(j.AppVersionString).slice(0, 80);
        if (+j.InstallSize) out.size = +j.InstallSize;
        out.updated = Math.round(fs.statSync(fp).mtimeMs); out.approx = true;
        break;
      }
    } else if (g.exe) {
      out.updated = Math.round(fs.statSync(g.exe).mtimeMs); out.approx = true;   // tanggal berkas game
    }
  } catch {}
  return out;
}

module.exports = { parseVdf, steamLibraries, steamGames, epicGames, discover, isRunning, hasProtocol, steamRoot, installInfo };
