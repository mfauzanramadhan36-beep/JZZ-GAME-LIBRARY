// Tombol pintas global dan pintasan buka aplikasi (dipisah dari main.js)
import path = require('path');
import { execFile } from 'child_process';

interface Jendela {
  isDestroyed(): boolean; isMinimized(): boolean; restore(): void; show(): void; focus(): void;
  setAlwaysOnTop(v: boolean): void; webContents: { send(channel: string, ...args: unknown[]): void };
}
interface Prefs { openKey?: string; greet?: boolean; hotkey?: boolean; shotkey?: boolean; voiceKey?: boolean; musicKeys?: boolean; }
interface Deps {
  app: { isPackaged: boolean; getAppPath(): string };
  globalShortcut: { register(a: string, f: () => void): boolean; unregister(a: string): void; isRegistered(a: string): boolean };
  jendela(): Jendela | null;
  prefs(): Prefs;
  prefPut(p: Partial<Prefs>): void;
  tangkapLayar(): void;
  musik(cmd: string): void;
}

export function create(d: Deps) {
const { app, globalShortcut } = d;
// Tombol pintas global: Ctrl+Alt+J membawa launcher ke depan (misalnya saat sedang main)
const greet = () => { const w = d.jendela(); if (d.prefs().greet !== false && w && !w.isDestroyed()) w.webContents.send('greet'); };
function bringFront(viaHotkey?: unknown): void {
  const w = d.jendela();   // viaHotkey === true: dipanggil dari tombol pintasan, hanya itu yang menyapa dengan suara
  if (!w || w.isDestroyed()) return;
  if (viaHotkey === true) setTimeout(greet, 450);
  if (w.isMinimized()) w.restore();
  w.setAlwaysOnTop(true); w.show(); w.focus();
  setTimeout(() => { if (!w.isDestroyed()) w.setAlwaysOnTop(false); }, 400);
}
// Pintasan buka aplikasi: bisa diganti di Pengaturan (bawaan Ctrl+Alt+J). Dua lapis:
// 1) globalShortcut saat aplikasi berjalan (juga saat di tray); 2) tombol pintas pada shortcut Desktop/Start Menu,
// sehingga menekannya MENJALANKAN aplikasi walau sudah tertutup (instans kedua otomatis membawa jendela ke depan).
const OPENKEY_RE = /^(?:Control|Alt|Shift)(?:\+(?:Control|Alt|Shift))*\+(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/;
const openAccel = (): string => {
  const k = d.prefs().openKey || '';
  return OPENKEY_RE.test(k) && /Control/.test(k) && /Alt|Shift/.test(k) ? k : 'Control+Alt+J';
};
let curOpenKey: string | null = null, lastLnk: string | null = null;
const lnkKeyName = (a: string) => a.split('+').map(x => x === 'Control' ? 'CTRL' : x.toUpperCase()).join('+');
function syncLnkHotkey(accel: string): Promise<boolean> {   // accel kosong = hapus shortcut tombol pintasan
  const want = accel ? lnkKeyName(accel) : '';
  if (lastLnk === want || process.platform !== 'win32') return Promise.resolve(true);
  lastLnk = want;
  // Shortcut utama dibiarkan tanpa tombol pintas (membukanya biasa tidak menyapa). Tombol pintas dipasang pada shortcut khusus
  // "Pintasan JZZ Game Library" di Start Menu yang menjalankan aplikasi dengan --hotkey, supaya hanya tombol itu yang memicu sapaan suara.
  const ps = "$s=New-Object -ComObject WScript.Shell;"
    + "foreach($p in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){$f=Join-Path $p 'JZZ Game Library.lnk';if(Test-Path -LiteralPath $f){$l=$s.CreateShortcut($f);if($l.Hotkey){$l.Hotkey='';$l.Save()}}};"
    + "$dir=Join-Path ([Environment]::GetFolderPath('Programs')) 'JZZ Game Library';$g=Join-Path $dir 'Pintasan JZZ Game Library.lnk';"
    + "if($env:JZZ_HK){New-Item -ItemType Directory -Force -Path $dir|Out-Null;$l=$s.CreateShortcut($g);$l.TargetPath=$env:JZZ_T;$l.Arguments=$env:JZZ_A;$l.WorkingDirectory=$env:JZZ_W;$l.IconLocation=$env:JZZ_I;$l.Description='Tombol pintasan JZZ Game Library';$l.Hotkey=$env:JZZ_HK;$l.Save()}"
    + "elseif(Test-Path -LiteralPath $g){Remove-Item -LiteralPath $g -Force};Write-Output 1";
  const env = { ...process.env, JZZ_HK: want, JZZ_T: process.execPath, JZZ_A: (app.isPackaged ? '' : '"' + app.getAppPath() + '" ') + '--hotkey', JZZ_W: path.dirname(process.execPath), JZZ_I: app.isPackaged ? process.execPath + ',0' : path.join(app.getAppPath(), 'icon.ico') };
  return new Promise<boolean>(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 15000, env }, (err: Error | null, out: string | Buffer) => res(!err && parseInt(String(out).trim(), 10) > 0)));
}
async function setOpenKey(accel: string) {
  if (!OPENKEY_RE.test(accel || '') || !/Control/.test(accel) || !/Alt|Shift/.test(accel)) return { ok: false, why: 'format' };
  d.prefPut({ openKey: accel });
  applyHotkey();
  const lnk = await syncLnkHotkey(d.prefs().hotkey !== false ? accel : '');
  return { ok: true, lnk, registered: globalShortcut.isRegistered(accel) };
}
function applyHotkey(): void {
  const prefs = d.prefs();
  try {
    const ak = openAccel();
    if (curOpenKey) globalShortcut.unregister(curOpenKey);
    curOpenKey = null;
    globalShortcut.unregister('Control+Alt+J');
    if (prefs.hotkey !== false) { globalShortcut.register(ak, () => bringFront(true)); curOpenKey = ak; }
    syncLnkHotkey(prefs.hotkey !== false ? ak : '');
    globalShortcut.unregister('Control+Alt+S');
    if (prefs.shotkey !== false) globalShortcut.register('Control+Alt+S', d.tangkapLayar);
    globalShortcut.unregister('Control+Alt+V');
    if (prefs.voiceKey !== false) globalShortcut.register('Control+Alt+V', () => { bringFront(); setTimeout(() => { const w = d.jendela(); if (w && !w.isDestroyed()) w.webContents.send('voiceCmd', 'listen'); }, 300); });
    for (const [k, c] of [['Control+Alt+P', 'toggle'], ['Control+Alt+N', 'next'], ['Control+Alt+B', 'prev']]) {   // musik tanpa keluar dari game
      globalShortcut.unregister(k);
      if (prefs.musicKeys !== false) globalShortcut.register(k, () => { d.musik(c); });
    }
  } catch {}
}
return { bringFront, applyHotkey, setOpenKey, openAccel, greet };
}
