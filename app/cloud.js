"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Cadangan library dan pengaturan ke folder cloud (OneDrive / Google Drive / Dropbox)
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
function create(d) {
    const CLOUD_SUB = 'JZZ Game Library';
    const root = () => path.join(d.prefs().cloudDir, CLOUD_SUB);
    const dayStr = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    function backup(force) {
        const prefs = d.prefs(); // sinkron dan cepat, jadi bisa dipanggil juga saat aplikasi akan keluar
        if (!prefs.cloudDir || (prefs.cloudOn === false && !force))
            return { ok: false, off: true };
        try {
            const lib = d.load();
            if (!lib.length)
                return { ok: false, empty: true }; // jangan menimpa cadangan yang baik dengan library kosong
            if (!fs.existsSync(prefs.cloudDir)) {
                const e = new Error('folder cloud tidak ada');
                e.code = 'ENOENT';
                throw e;
            } // jangan membuat ulang folder sinkronisasi yang hilang (misalnya Drive belum terpasang)
            const dir = root();
            fs.mkdirSync(dir, { recursive: true });
            const put = (name, data) => {
                const f = path.join(dir, name);
                let same = false;
                try {
                    same = fs.readFileSync(f, 'utf8') === data;
                }
                catch { }
                if (!same)
                    d.writeAtomic(f, data); // tidak ditulis ulang kalau isinya sama, supaya aplikasi cloud tidak sibuk menyinkronkan
            };
            const name = `library-${dayStr()}.json`;
            put(name, JSON.stringify(lib.map(({ missing, ...g }) => g)));
            try {
                if (Object.keys(d.settings()).length) {
                    d.flushSettings();
                    put('settings.json', fs.readFileSync(d.settingsPath(), 'utf8'));
                }
            }
            catch { } // pengaturan kosong tidak dicadangkan (supaya tidak menimpa yang baik)
            fs.readdirSync(dir).filter(n => /^library-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(0, -14).forEach(n => { try {
                fs.unlinkSync(path.join(dir, n));
            }
            catch { } });
            d.put({ cloudLast: Date.now(), cloudErr: '' });
            return { ok: true, name, n: lib.length };
        }
        catch (e) {
            const msg = e && e.code === 'ENOENT' ? 'Folder cloud tidak ditemukan. Apakah aplikasi cloud sedang berjalan?' : 'Tidak bisa menulis ke folder cloud.';
            d.put({ cloudErr: msg });
            return { ok: false, error: msg };
        }
    }
    let cloudWarned = false;
    function auto() {
        const r = backup(false);
        if (r.error && !cloudWarned) { // beri tahu sekali per sesi, selanjutnya cukup terlihat di dialog cadangan cloud
            cloudWarned = true;
            d.warn('Cadangan cloud gagal: ' + r.error);
        }
    }
    function files() {
        if (!d.prefs().cloudDir)
            return [];
        const dir = root(), out = [];
        // Cara utama: Rust (rust/src/backups.rs). Kalau gagal, pakai JavaScript di bawah.
        try {
            const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
            return JSON.parse(cp.execFileSync(bin, ['backups', dir], { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }));
        }
        catch { }
        try {
            for (const n of fs.readdirSync(dir).filter(n => /^library-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse()) {
                let cnt = 0, size = 0;
                try {
                    const f = path.join(dir, n);
                    size = fs.statSync(f).size;
                    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
                    cnt = Array.isArray(j) ? j.length : 0;
                }
                catch { }
                out.push({ name: n, date: n.slice(8, 18), size, n: cnt });
            }
        }
        catch { }
        return out;
    }
    return { root, backup, auto, files };
}
module.exports = { create };
