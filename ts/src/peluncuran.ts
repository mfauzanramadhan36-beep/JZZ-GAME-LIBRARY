// Opsi peluncuran per game: mode kompatibilitas dan administrator (dipisah dari main.js)
import path = require('path');
import { spawn, ChildProcess } from 'child_process';
const { COMPAT_OS, compatFlags, compatApply } = require('./compat');

interface Compat { os?: string; nofs?: boolean; dpi?: boolean; res?: boolean; }
interface Opsi { admin?: boolean; compat?: Compat; }
interface Game { id: string | number; name: string; exe: string; args?: string; admin?: boolean; compat?: Compat; }
interface Deps {
  load(): Game[];
  save(l: Game[]): void;
  touch(id: string | number): void;
  watchProcs(g: Game, pid: number, exited: () => number): void;
  startBreak(name: string): void;
  gmUpdate(): void;
}

export function create(d: Deps) {
async function launchOpts(id: string | number, o?: Opsi) {
  const l = d.load(), g = l.find(x => x.id == id);
  if (!g || !o) return l;
  const prev = g.compat;
  if (o.admin) g.admin = true; else delete g.admin;
  const c: Compat = o.compat || {}, n: Compat = {};
  if (c.os && Object.hasOwn(COMPAT_OS, c.os)) n.os = c.os;
  if (c.nofs) n.nofs = true;
  if (c.dpi) n.dpi = true;
  if (c.res) n.res = true;
  if (Object.keys(n).length) g.compat = n; else delete g.compat;
  d.save(l);
  if (compatFlags(g.compat).length || compatFlags(prev).length) await compatApply(g, true);
  return l;
}
// Administrator: Windows meminta persetujuan (UAC) lewat PowerShell Start-Process -Verb RunAs.
// PID game dibaca dari keluaran, lalu proses PowerShell menunggu sampai game ditutup sehingga waktu main tetap tercatat.
async function launchAdmin(g: Game, res: (hasil: string) => void): Promise<void> {
  if (compatFlags(g.compat).length) { try { await compatApply(g, false); } catch {} }
  const script = "$ErrorActionPreference='Stop';try{$a=@{FilePath=$env:JZZ_EXE;WorkingDirectory=$env:JZZ_DIR;Verb='RunAs';PassThru=$true};if($env:JZZ_ARGS){$a.ArgumentList=$env:JZZ_ARGS};$p=Start-Process @a;[Console]::Out.WriteLine($p.Id);[Console]::Out.Flush();while(Get-Process -Id $p.Id -ErrorAction SilentlyContinue){Start-Sleep -Seconds 2}}catch{exit 1}";
  const fail = 'Game tidak jadi dijalankan sebagai administrator (persetujuan Windows dibatalkan atau gagal).';
  let c: ChildProcess, done = false, exited = 0;
  try {
    c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      env: { ...process.env, JZZ_EXE: g.exe, JZZ_DIR: path.dirname(g.exe), JZZ_ARGS: (g.args || '').trim() },
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch { return res(fail); }
  c.on('error', () => { if (!done) { done = true; res(fail); } });
  c.stdout!.once('data', (data: Buffer) => {
    if (done) return;
    done = true;
    d.touch(g.id);
    d.watchProcs(g, parseInt(String(data), 10) || 0, () => exited);   // PID game dari keluaran PowerShell; sesi dipantau seperti game biasa
    res('ok'); d.startBreak(g.name); d.gmUpdate();
  });
  c.on('close', () => {
    exited = Date.now();
    if (!done) { done = true; return res(fail); }
  });
}
return { launchOpts, launchAdmin };
}
