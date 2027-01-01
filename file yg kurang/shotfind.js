"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Mencari screenshot sebuah game: Steam, Xbox Game Bar, dan folder Videos
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
const IMG_RE = /\.(jpe?g|png|webp|bmp|gif)$/i;
function create(steamRoot) {
    // Cara utama: Rust (rust/src/shots.rs). Kalau gagal, pakai shotCandidatesJs.
    async function cari(g) {
        const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
        try {
            const args = ['shots', path.join(os.homedir(), 'Videos'), String(g.name || '')];
            if (g.store === 'steam' && g.appId) {
                const root = await steamRoot();
                if (root)
                    args.push(root, String(g.appId));
            }
            const out = await new Promise((ok, fail) => cp.execFile(bin, args, { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 }, (e, o) => e ? fail(e) : ok(String(o))));
            return String(out).split('\n').filter(Boolean);
        }
        catch {
            return cariJs(g);
        }
    }
    async function cariJs(g) {
        const out = [], seen = new Set();
        const push = (p) => { if (!seen.has(p) && IMG_RE.test(p)) {
            seen.add(p);
            out.push(p);
        } };
        const ls = (d) => { try {
            return fs.readdirSync(d, { withFileTypes: true });
        }
        catch {
            return [];
        } };
        if (g.store === 'steam' && g.appId) { // userdata\<akun>\760\remote\<appid>\screenshots
            const root = await steamRoot();
            if (root)
                for (const u of ls(path.join(root, 'userdata'))) {
                    if (!u.isDirectory())
                        continue;
                    const d = path.join(root, 'userdata', u.name, '760', 'remote', String(g.appId), 'screenshots');
                    for (const f of ls(d))
                        if (f.isFile())
                            push(path.join(d, f.name));
                }
        }
        const name = String(g.name || '').toLowerCase().trim();
        if (name.length >= 3) {
            const vids = path.join(os.homedir(), 'Videos'), cap = path.join(vids, 'Captures');
            for (const f of ls(cap)) { // Xbox Game Bar: "Nama Game 2026-11-24 20-15-30.png"
                const a = f.name.toLowerCase();
                // setelah nama harus ada tanggal atau kata "Screenshot", supaya "Hades II" tidak dikira "Hades"
                if (f.isFile() && a.startsWith(name) && /^[\s_.-]*(screenshot\b|\d{4}[-._]\d{2}|\d{8})/.test(a.slice(name.length)))
                    push(path.join(cap, f.name));
            }
            const nn = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
            for (const d of ls(vids)) { // NVIDIA dan sejenisnya: Videos\<Nama Game>\*.png
                if (!d.isDirectory() || nn(d.name) !== nn(name))
                    continue;
                const dd = path.join(vids, d.name);
                for (const f of ls(dd))
                    if (f.isFile())
                        push(path.join(dd, f.name));
            }
        }
        return out.slice(0, 150);
    }
    return cari;
}
module.exports = { create };
