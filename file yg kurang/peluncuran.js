"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.create = create;
// Opsi peluncuran per game: mode kompatibilitas dan administrator (dipisah dari main.js)
const path = require("path");
const child_process_1 = require("child_process");
const { COMPAT_OS, compatFlags, compatApply } = require('./compat');
function create(d) {
    async function launchOpts(id, o) {
        const l = d.load(), g = l.find(x => x.id == id);
        if (!g || !o)
            return l;
        const prev = g.compat;
        if (o.admin)
            g.admin = true;
        else
            delete g.admin;
        const c = o.compat || {}, n = {};
        if (c.os && Object.hasOwn(COMPAT_OS, c.os))
            n.os = c.os;
        if (c.nofs)
            n.nofs = true;
        if (c.dpi)
            n.dpi = true;
        if (c.res)
            n.res = true;
        if (Object.keys(n).length)
            g.compat = n;
        else
            delete g.compat;
        d.save(l);
        if (compatFlags(g.compat).length || compatFlags(prev).length)
            await compatApply(g, true);
        return l;
    }
    // Administrator: Windows meminta persetujuan (UAC) lewat PowerShell Start-Process -Verb RunAs.
    // PID game dibaca dari keluaran, lalu proses PowerShell menunggu sampai game ditutup sehingga waktu main tetap tercatat.
    async function launchAdmin(g, res) {
        if (compatFlags(g.compat).length) {
            try {
                await compatApply(g, false);
            }
            catch { }
        }
        const script = "$ErrorActionPreference='Stop';try{$a=@{FilePath=$env:JZZ_EXE;WorkingDirectory=$env:JZZ_DIR;Verb='RunAs';PassThru=$true};if($env:JZZ_ARGS){$a.ArgumentList=$env:JZZ_ARGS};$p=Start-Process @a;[Console]::Out.WriteLine($p.Id);[Console]::Out.Flush();while(Get-Process -Id $p.Id -ErrorAction SilentlyContinue){Start-Sleep -Seconds 2}}catch{exit 1}";
        const fail = 'Game tidak jadi dijalankan sebagai administrator (persetujuan Windows dibatalkan atau gagal).';
        let c, done = false, exited = 0;
        try {
            c = (0, child_process_1.spawn)('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
                env: { ...process.env, JZZ_EXE: g.exe, JZZ_DIR: path.dirname(g.exe), JZZ_ARGS: (g.args || '').trim() },
                windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
            });
        }
        catch {
            return res(fail);
        }
        c.on('error', () => { if (!done) {
            done = true;
            res(fail);
        } });
        c.stdout.once('data', (data) => {
            if (done)
                return;
            done = true;
            d.touch(g.id);
            d.watchProcs(g, parseInt(String(data), 10) || 0, () => exited); // PID game dari keluaran PowerShell; sesi dipantau seperti game biasa
            res('ok');
            d.startBreak(g.name);
            d.gmUpdate();
        });
        c.on('close', () => {
            exited = Date.now();
            if (!done) {
                done = true;
                return res(fail);
            }
        });
    }
    return { launchOpts, launchAdmin };
}
