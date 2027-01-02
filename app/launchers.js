"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Membaca daftar game yang terpasang lewat Steam dan Epic Games Launcher, lalu membukanya lewat launcher aslinya.
// Modul ini murni Node (tanpa Electron) supaya mudah diuji. Hanya membaca berkas milik launcher, tidak pernah menulis.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const { execFile } = cp;
// ---------- Registri Windows (reg.exe bawaan Windows, tanpa paket tambahan) ----------
function regQuery(key, name) {
    return new Promise(res => {
        if (process.platform !== 'win32')
            return res(null);
        execFile('reg', ['query', key, '/v', name], { windowsHide: true, timeout: 4000 }, (err, out) => {
            if (err)
                return res(null);
            const m = new RegExp(`^\\s*${name}\\s+REG_\\w+(?:\\s+(.*?))?\\s*$`, 'im').exec(String(out));
            res(m ? (m[1] || '') : null); // null = nilai tidak ada; '' = ada tetapi kosong
        });
    });
}
// ---------- Pengurai VDF (format teks Valve: "kunci" "nilai" dan blok { }) ----------
function parseVdf(text) {
    const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
    const root = {}, stack = [root];
    let key = null, m;
    const un = (s) => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
    while ((m = re.exec(String(text).replace(/^\uFEFF/, '')))) {
        if (m[2] === '{') {
            const o = {};
            if (key !== null)
                stack[stack.length - 1][key] = o;
            stack.push(o);
            key = null;
        }
        else if (m[2] === '}') {
            if (stack.length > 1)
                stack.pop();
            key = null;
        }
        else if (m[1] !== undefined) {
            if (key === null)
                key = un(m[1]);
            else {
                stack[stack.length - 1][key] = un(m[1]);
                key = null;
            }
        }
    }
    return root;
}
// VDF tidak membedakan huruf besar/kecil pada nama kunci
const vget = (o, k) => { if (!o || typeof o !== 'object')
    return undefined; const f = Object.keys(o).find(x => x.toLowerCase() === k.toLowerCase()); return f === undefined ? undefined : o[f]; };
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
        if (!c)
            continue;
        const p = path.normalize(c);
        if (fs.existsSync(path.join(p, 'steamapps')))
            return p;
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
            if (!/^\d+$/.test(k))
                continue; // lewati kunci lain seperti TimeNextStatsReport
            const v = lf[k];
            const p = typeof v === 'string' ? v : vget(v, 'path'); // format lama: "1" "D:\\SteamLibrary"; format baru: blok dengan "path"
            if (p)
                libs.add(path.join(path.normalize(p), 'steamapps'));
        }
    }
    catch { }
    return [...libs];
}
// Hanya game yang sudah selesai terpasang (StateFlags bit 4 = FullyInstalled)
// Cara utama: Rust (rust/src/steam.rs). Kalau gagal, pakai steamGamesJs.
function steamGames(root) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        return require('child_process').execFileSync(bin, ['steam', root, STEAM_NOT_GAME.source, [...STEAM_NOT_GAME_IDS].join(',')], { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => {
            const [appId, name, dir] = l.split('\t');
            return { store: 'steam', appId, name, dir, uri: `steam://rungameid/${appId}` };
        });
    }
    catch {
        return steamGamesJs(root);
    }
}
function steamGamesJs(root) {
    const out = [], seen = new Set();
    for (const lib of steamLibraries(root)) {
        let files = [];
        try {
            files = fs.readdirSync(lib).filter((n) => /^appmanifest_\d+\.acf$/i.test(n));
        }
        catch {
            continue;
        }
        for (const n of files) {
            try {
                const st = vget(parseVdf(fs.readFileSync(path.join(lib, n), 'utf8')), 'AppState');
                const appId = String(vget(st, 'appid') || ''), name = String(vget(st, 'name') || ''), inst = String(vget(st, 'installdir') || '');
                if (!/^\d+$/.test(appId) || !name || !inst || seen.has(appId))
                    continue;
                if (!(parseInt(vget(st, 'StateFlags'), 10) & 4))
                    continue;
                if (STEAM_NOT_GAME_IDS.has(appId) || STEAM_NOT_GAME.test(name))
                    continue;
                const dir = path.join(lib, 'common', inst);
                if (!fs.existsSync(dir))
                    continue;
                seen.add(appId);
                out.push({ store: 'steam', appId, name, dir, uri: `steam://rungameid/${appId}` });
            }
            catch { }
        }
    }
    return out;
}
// ---------- Epic Games Launcher ----------
function epicManifestDir() {
    const pd = process.env.ProgramData || 'C:\\ProgramData';
    return path.join(pd, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
}
// Cara utama: Rust (rust/src/epic.rs). Kalau gagal, pakai epicGamesJs.
function epicGames(manifestDir) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        const out = require('child_process').execFileSync(bin, ['epic', manifestDir || epicManifestDir()], { windowsHide: true, timeout: 30000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' });
        return JSON.parse(out).map((g) => {
            const id = (g.ns && g.item) ? [g.ns, g.item, g.appName].map(encodeURIComponent).join('%3A') : encodeURIComponent(g.appName);
            return { store: 'epic', appId: g.appName, name: g.name, dir: path.normalize(g.dir),
                exe: g.launch ? path.join(g.dir, g.launch) : '', uri: `com.epicgames.launcher://apps/${id}?action=launch&silent=true` };
        });
    }
    catch {
        return epicGamesJs(manifestDir);
    }
}
function epicGamesJs(manifestDir) {
    const dir = manifestDir || epicManifestDir(), out = [], seen = new Set();
    let files = [];
    try {
        files = fs.readdirSync(dir).filter((n) => /\.item$/i.test(n));
    }
    catch {
        return null;
    } // null = Epic tidak terpasang
    for (const n of files) {
        try {
            const j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8').replace(/^\uFEFF/, ''));
            const appName = j.AppName, name = j.DisplayName, loc = j.InstallLocation;
            if (!appName || !name || !loc || seen.has(appName))
                continue;
            if (j.bIsIncompleteInstall)
                continue; // belum selesai dipasang
            if (j.MainGameAppName && j.MainGameAppName !== appName)
                continue; // DLC / add-on, bukan game utama
            const cats = (j.AppCategories || []).map((x) => String(x).toLowerCase());
            if (cats.includes('applications') && !cats.includes('games'))
                continue; // Unreal Engine, dll
            if (!fs.existsSync(loc))
                continue;
            seen.add(appName);
            // Bentuk yang sama dengan pintasan desktop buatan Epic sendiri: namespace:catalogItemId:appName
            const id = (j.CatalogNamespace && j.CatalogItemId) ? [j.CatalogNamespace, j.CatalogItemId, appName].map(encodeURIComponent).join('%3A') : encodeURIComponent(appName);
            out.push({
                store: 'epic', appId: appName, name, dir: path.normalize(loc),
                exe: j.LaunchExecutable ? path.join(loc, j.LaunchExecutable) : '',
                uri: `com.epicgames.launcher://apps/${id}?action=launch&silent=true`
            });
        }
        catch { }
    }
    return out;
}
// ---------- Ringkasan: semua launcher sekaligus ----------
async function discover() {
    const toko = () => ({ found: false, games: [] });
    const r = { steam: toko(), epic: toko() };
    try {
        const root = await steamRoot();
        if (root) {
            r.steam.found = true;
            r.steam.games = steamGames(root);
        }
    }
    catch { }
    try {
        const e = epicGames();
        if (e) {
            r.epic.found = true;
            r.epic.games = e;
        }
    }
    catch { }
    return r;
}
// Apakah launcher terdaftar di Windows untuk membuka alamat seperti steam:// dan com.epicgames.launcher://
const hasProtocol = async (scheme) => process.platform !== 'win32' ? true : (await regQuery('HKCR\\' + scheme, 'URL Protocol')) !== null;
// ---------- Pelacak proses game ----------
// Daftar semua proses Windows: PID, PID induk, waktu dibuat (ms), dan lokasi exe. Satu panggilan PowerShell.
// Hasil null = gagal/timeout; itu BUKAN berarti game sudah berhenti, jadi pemanggil harus mengabaikannya.
// Cara utama: C++ (cpp/jzz-proc.cpp). Kalau gagal, pakai PowerShell seperti dulu.
function listProcs() {
    if (process.platform !== 'win32')
        return Promise.resolve(null);
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', 'jzz-proc.exe');
    return new Promise(res => {
        execFile(bin, ['--list'], { windowsHide: true, timeout: 10000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
            const m = err ? null : parseProcs(out);
            if (m && m.size)
                res(m);
            else
                listProcsPs().then(res);
        });
    });
}
function parseProcs(out) {
    const m = new Map();
    for (const line of String(out).split(/\r?\n/)) {
        const p = line.split('|');
        if (p.length < 4)
            continue;
        const pid = +p[0];
        if (pid > 0)
            m.set(pid, { pid, ppid: +p[1] || 0, ctime: +p[2] || 0, exe: p.slice(3).join('|').trim() });
    }
    return m;
}
function listProcsPs() {
    return new Promise(res => {
        if (process.platform !== 'win32')
            return res(null);
        const ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8;$e=[DateTime]::new(1970,1,1,0,0,0,[DateTimeKind]::Utc);" +
            "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,ExecutablePath,CreationDate | ForEach-Object {" +
            "$c=0;if($_.CreationDate){$c=[long](($_.CreationDate.ToUniversalTime()-$e).TotalMilliseconds)};" +
            "'{0}|{1}|{2}|{3}' -f $_.ProcessId,$_.ParentProcessId,$c,$_.ExecutablePath}";
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 20000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
            if (err)
                return res(null);
            const m = parseProcs(out);
            res(m.size ? m : null);
        });
    });
}
// Proses yang bukan bagian dari game, meskipun kadang ikut dibuka launcher (klien toko game, browser, layanan Windows).
// Kalau ikut dihitung, sesi tidak akan pernah berakhir karena proses itu terus hidup setelah game ditutup.
const NOT_GAME_EXE = /^(steam|steamservice|steamwebhelper|epicgameslauncher|epicwebhelper|eosoverlayrenderer[\w.-]*|unrealcefsubprocess|battle\.net|agent|eadesktop|eabackgroundservice|eaanticheat\.gameservicelauncher|origin|upc|ubisoftconnect|ubisoftgamelauncher|galaxyclient|galaxycommunication|explorer|svchost|conhost|dllhost|rundll32|runtimebroker|werfault|wermgr|chrome|msedge|msedgewebview2|firefox|brave|opera|webviewhost|powershell|pwsh|wscript|cscript)\.exe$/i;
const baseName = (e) => String(e || '').split(/[\\/]/).pop() || '';
// Pelacak sesi satu game. Mengembalikan fungsi step(daftarProses) -> { alive, total }.
// Yang dianggap "bagian dari game":
//   1. proses yang kita buka (rootPid),
//   2. semua proses turunannya (launcher yang membuka game lalu menutup dirinya tetap terlacak ke game aslinya),
//   3. proses mana pun yang file exe-nya berada di dalam folder game.
// Sesi berjalan selama masih ada satu saja dari proses-proses itu.
function createTracker(dirs, rootPid, t0) {
    const sep = path.sep;
    const roots = (dirs || []).filter(Boolean).map((d) => path.normalize(String(d)).replace(/[\\/]+$/, '').toLowerCase() + sep);
    const inDir = (e) => !!e && roots.some((d) => e.toLowerCase().startsWith(d));
    const tracked = new Map(); // pid -> { ctime, gone }  (gone: kapan proses itu hilang, 0 = masih hidup)
    if (rootPid > 0)
        tracked.set(rootPid, { ctime: 0, gone: 0 });
    return function step(procs, now = Date.now()) {
        // 1. perbarui proses yang sudah dilacak
        for (const [pid, s] of tracked) {
            const p = procs.get(pid);
            if (p) {
                if (s.ctime && p.ctime && Math.abs(p.ctime - s.ctime) > 2000) {
                    tracked.delete(pid);
                    continue;
                } // PID sudah dipakai proses lain
                if (!s.ctime)
                    s.ctime = p.ctime;
                s.gone = 0;
            }
            else if (!s.gone)
                s.gone = now;
            else if (now - s.gone > 60000)
                tracked.delete(pid); // induk yang sudah lama hilang tidak dipakai lagi (PID bisa dipakai ulang)
        }
        // 2. cari proses baru: turunan dari yang dilacak, atau exe di folder game
        let changed = true;
        while (changed) {
            changed = false;
            for (const p of procs.values()) {
                if (tracked.has(p.pid) || p.pid <= 4 || p.pid === process.pid || NOT_GAME_EXE.test(baseName(p.exe)))
                    continue;
                const child = tracked.has(p.ppid) && (!p.ctime || p.ctime >= t0 - 3000);
                if (child || inDir(p.exe)) {
                    tracked.set(p.pid, { ctime: p.ctime, gone: 0 });
                    changed = true;
                }
            }
        }
        let alive = 0;
        for (const s of tracked.values())
            if (!s.gone)
                alive++;
        return { alive, total: tracked.size };
    };
}
// Apakah game (yang dibuka lewat Steam/Epic) sedang berjalan? Dipakai untuk mencatat waktu main, karena launcher tidak memberi PID.
// Steam menulis ID game yang sedang berjalan ke registri (RunningAppID). Selain itu, proses di folder game juga dihitung,
// jadi game yang punya launcher sendiri tetap terdeteksi. Hasil null = tidak bisa dibaca (bukan berarti game berhenti).
async function steamRunning(appId) {
    const v = await regQuery('HKCU\\Software\\Valve\\Steam', 'RunningAppID');
    return !!v && parseInt(v, 16) === +appId;
}
async function isRunning(g, step) {
    if (g.store === 'steam' && await steamRunning(g.appId))
        return true;
    if (g.store !== 'steam' && g.store !== 'epic')
        return false;
    if (!step)
        return false;
    const procs = await listProcs();
    if (!procs)
        return null;
    return step(procs).alive > 0;
}
// ---------- Info pemasangan lokal (untuk Halaman Game): versi/build, ukuran, waktu pembaruan terakhir ----------
// Hanya membaca berkas milik launcher. updated = waktu (ms); approx = perkiraan dari tanggal berkas, bukan catatan resmi.
// Cara utama: Rust (rust/src/install.rs). Kalau gagal, pakai installInfoJs.
function installInfo(g) {
    try {
        const steam = g.store === 'steam' && g.appId && g.dir, epic = g.store === 'epic' && g.appId;
        const target = steam ? path.join(path.dirname(path.dirname(g.dir)), `appmanifest_${g.appId}.acf`) : epic ? epicManifestDir() : g.exe;
        if (!target)
            return {};
        const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
        const args = ['install', target, steam ? 'steam' : epic ? 'epic' : 'exe', String(g.appId || '')];
        return JSON.parse(require('child_process').execFileSync(bin, args, { windowsHide: true, timeout: 10000, encoding: 'utf8' }));
    }
    catch {
        return installInfoJs(g);
    }
}
function installInfoJs(g) {
    const out = {};
    try {
        if (g.store === 'steam' && g.appId && g.dir) {
            const f = path.join(path.dirname(path.dirname(g.dir)), `appmanifest_${g.appId}.acf`); // <library>\steamapps\common\<game> -> <library>\steamapps
            const st = vget(parseVdf(fs.readFileSync(f, 'utf8')), 'AppState') || {};
            const n = (k) => parseInt(vget(st, k), 10) || 0, flags = n('StateFlags'), tgt = n('TargetBuildID'), bid = n('buildid');
            if (bid)
                out.build = String(bid);
            if (n('SizeOnDisk'))
                out.size = n('SizeOnDisk');
            if (n('LastUpdated'))
                out.updated = n('LastUpdated') * 1000;
            const ab = vget(st, 'AutoUpdateBehavior');
            if (ab !== undefined)
                out.auto = { 0: 'Selalu diperbarui', 1: 'Perbarui hanya saat dibuka', 2: 'Prioritas tinggi' }[parseInt(ab, 10)] || '';
            if (flags & 2 || (tgt && bid && tgt !== bid))
                out.state = 'Pembaruan tertunda';
            if (flags & (256 | 1024))
                out.state = 'Sedang diperbarui';
            if (flags & 512)
                out.state = 'Pembaruan dijeda';
        }
        else if (g.store === 'epic' && g.appId) {
            const dir = epicManifestDir();
            for (const n of fs.readdirSync(dir).filter((x) => /\.item$/i.test(x))) {
                const fp = path.join(dir, n);
                let j;
                try {
                    j = JSON.parse(fs.readFileSync(fp, 'utf8').replace(/^\uFEFF/, ''));
                }
                catch {
                    continue;
                }
                if (j.AppName !== g.appId)
                    continue;
                if (j.AppVersionString)
                    out.ver = String(j.AppVersionString).slice(0, 80);
                if (+j.InstallSize)
                    out.size = +j.InstallSize;
                out.updated = Math.round(fs.statSync(fp).mtimeMs);
                out.approx = true;
                break;
            }
        }
        else if (g.exe) {
            out.updated = Math.round(fs.statSync(g.exe).mtimeMs);
            out.approx = true; // tanggal berkas game
        }
    }
    catch { }
    return out;
}
module.exports = { parseVdf, steamLibraries, steamGames, epicGames, discover, isRunning, hasProtocol, steamRoot, installInfo, listProcs, createTracker };
