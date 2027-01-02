"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.create = create;
// Cadangan library: ekspor, impor, dan cadangan harian otomatis (dipisah dari main.js)
const fs = require("fs");
const path = require("path");
const url_1 = require("url");
function create(d) {
    const { dialog, shell } = d;
    // Cadangan otomatis library (1 file per hari, simpan 7 terakhir)
    const backupDir = () => path.join(d.userData(), 'backups');
    function backup() {
        try {
            fs.mkdirSync(backupDir(), { recursive: true });
            const hari = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
            const f = path.join(backupDir(), `library-${hari}.json`);
            if (!fs.existsSync(f) && fs.existsSync(d.db()))
                fs.copyFileSync(d.db(), f);
            fs.readdirSync(backupDir()).filter((n) => /^library-.*\.json$/.test(n)).sort().slice(0, -7).forEach((n) => fs.unlinkSync(path.join(backupDir(), n)));
        }
        catch { }
    }
    const fileOk = (u) => { try {
        return !!u && fs.existsSync((0, url_1.fileURLToPath)(u));
    }
    catch {
        return false;
    } };
    async function exportLib() {
        const r = await dialog.showSaveDialog(d.jendela(), { title: 'Simpan cadangan library', defaultPath: 'library-game.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (r.canceled)
            return false;
        try {
            fs.writeFileSync(r.filePath, JSON.stringify(d.load().map(({ missing, ...g }) => g)));
        }
        catch {
            return false;
        }
        return true;
    }
    async function importLib() {
        const r = await dialog.showOpenDialog(d.jendela(), { title: 'Pilih file cadangan', defaultPath: backupDir(), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (r.canceled)
            return null;
        return libMergeFile(r.filePaths[0]);
    }
    // Gabungkan file cadangan ke library: hanya menambah game yang belum ada (berdasarkan exe), tidak menimpa apa pun
    function libMergeFile(p) {
        try {
            const inc = JSON.parse(fs.readFileSync(p, 'utf8')), l = d.load();
            if (!Array.isArray(inc))
                return { error: true };
            let n = 0;
            for (const g of inc) {
                if (!g || !g.exe || !g.name || l.some(x => x.exe.toLowerCase() === g.exe.toLowerCase()))
                    continue;
                l.push({ ...g, id: Date.now().toString(36) + l.length, bg: fileOk(g.bg) ? g.bg : '', vid: fileOk(g.vid) ? g.vid : '' });
                n++;
            }
            d.save(l);
            return { list: d.load(), added: n };
        }
        catch {
            return { error: true };
        }
    }
    function openBackups() { try {
        fs.mkdirSync(backupDir(), { recursive: true });
        shell.openPath(backupDir());
    }
    catch { } }
    return { backupDir, backup, libMergeFile, exportLib, importLib, openBackups };
}
