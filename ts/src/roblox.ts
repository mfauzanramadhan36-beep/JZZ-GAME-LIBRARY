// Waktu main Roblox. Roblox sering dibuka lewat pintasan (.lnk/.url), browser, atau exe-nya pindah folder setiap update,
// jadi dipantau lewat NAMA proses (RobloxPlayerBeta.exe), bukan lewat lokasi file atau PID. Murni Node supaya mudah diuji.
import fs = require('fs');
import path = require('path');
import childProcess = require('child_process');
const { execFile } = childProcess;

interface EntriGame { name?: string; exe?: string; }
type PembacaPintasan = (exe: string) => string | null | undefined;

const PROC = 'RobloxPlayerBeta.exe';
const baseName = (e?: string): string => String(e || '').split(/[\\/]/).pop() || '';

// Entri library ini Roblox (pemain, bukan Roblox Studio)? linkTarget(exe) membaca tujuan pintasan .lnk/.url.
function isRoblox(g?: EntriGame | null, linkTarget?: PembacaPintasan): boolean {
  if (!g) return false;
  const exe = String(g.exe || '');
  let target = '';
  if (/\.(lnk|url|bat)$/i.test(exe) && linkTarget) { try { target = String(linkTarget(exe) || ''); } catch {} }
  if (/studio/i.test(`${g.name} ${baseName(exe)} ${target}`)) return false;
  return /^roblox/i.test(baseName(exe)) || /\broblox\b/i.test(String(g.name || '')) || /roblox(player|-player:|:\/\/|\.com)/i.test(target);
}

// true = sedang berjalan, false = tidak, null = daftar proses gagal dibaca
// Cara utama: program C++ (folder cpp/). Kalau gagal, kembali ke tasklist.
const NATIVE = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', 'jzz-proc.exe');
function isRunning(): Promise<boolean | null> {
  return new Promise<boolean | null>(res => {
    if (process.platform !== 'win32') return res(null);
    execFile(NATIVE, [PROC], { windowsHide: true, timeout: 8000 }, (err, out) =>
      err ? void viaTasklist().then(res) : res(String(out).trim() === '1'));
  });
}
function viaTasklist(): Promise<boolean | null> {
  return new Promise<boolean | null>(res => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${PROC}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 },
      (err, out) => res(err ? null : String(out).toLowerCase().includes(`"${PROC.toLowerCase()}"`)));
  });
}

// RobloxPlayerBeta.exe terbaru (folder version-xxxx berganti setiap Roblox diperbarui)
function findPlayer(env: NodeJS.ProcessEnv = process.env): string {
  let best = '', bt = 0;
  for (const base of [env.LOCALAPPDATA, env['ProgramFiles(x86)'], env.ProgramFiles]) {
    if (!base) continue;
    const dir = path.join(base, 'Roblox', 'Versions');
    let list: string[] = [];
    try { list = fs.readdirSync(dir); } catch { continue; }
    for (const v of list) {
      const f = path.join(dir, v, PROC);
      try { const t = fs.statSync(f).mtimeMs; if (t > bt) { bt = t; best = f; } } catch {}
    }
  }
  return best;
}
export = { isRoblox, isRunning, findPlayer, PROC };
