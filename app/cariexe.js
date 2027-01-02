"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.norm = void 0;
exports.findExe = findExe;
exports.findGames = findGames;
// Pencari file .exe utama game (dipisah dari main.js)
const fs = require("fs");
const path = require("path");
const child_process_1 = require("child_process");
const SKIP = /unins|setup|redist|dxsetup|dotnet|crash|report|helper|updater|installer|oalinst|physx|easyanticheat|beservice|7z/i;
const SKIPDIR = /^(_?commonredist|redist|directx|vcredist|__installer|_isetup|node_modules)$/i;
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
exports.norm = norm;
// Cari file .exe utama game di dalam folder (maks. 3 level)
// Cara utama: Rust (rust/src/findexe.rs). Kalau gagal, pakai findExeJs di bawah.
function findExe(dir) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        return (0, child_process_1.execFileSync)(bin, ['exe', dir, SKIP.source, SKIPDIR.source], { windowsHide: true, timeout: 20000, encoding: 'utf8' }) || null;
    }
    catch {
        return findExeJs(dir);
    }
}
// Daftar { name, exe } untuk tiap subfolder; Rust memindainya secara paralel
function findGames(root) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        return (0, child_process_1.execFileSync)(bin, ['games', root, SKIP.source, SKIPDIR.source], { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' })
            .split('\n').filter(Boolean).map(l => { const [name, exe] = l.split('\t'); return { name, exe: exe }; });
    }
    catch {
        return fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
            .map(d => ({ name: d.name, exe: findExe(path.join(root, d.name)) })).filter(g => g.exe);
    }
}
function findExeJs(dir) {
    const found = [];
    (function walk(d, depth) {
        let items;
        try {
            items = fs.readdirSync(d, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const it of items) {
            const p = path.join(d, it.name);
            if (it.isDirectory()) {
                if (depth < 3 && !SKIPDIR.test(it.name))
                    walk(p, depth + 1);
            }
            else if (/\.exe$/i.test(it.name) && !SKIP.test(it.name)) {
                try {
                    found.push({ p, depth, size: fs.statSync(p).size, base: (0, exports.norm)(it.name.replace(/\.exe$/i, '')) });
                }
                catch { }
            }
        }
    })(dir, 0);
    const f = (0, exports.norm)(path.basename(dir));
    const score = (e) => e.size / 1e6 + (f && e.base.length > 2 && (f.includes(e.base) || e.base.includes(f)) ? 1000 : 0) - e.depth * 5;
    found.sort((a, b) => score(b) - score(a));
    return found[0] ? found[0].p : null;
}
