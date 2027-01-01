import fs = require('fs');
import path = require('path');
import os = require('os');
import cp = require('child_process');
interface Folder { label: string; dir: string; }
const dirOk = (p: string) => Promise.race([fs.promises.stat(p).then(s => s.isDirectory(), () => false), new Promise<boolean>(r => setTimeout(() => r(false), 800))]);
// Cara utama: Rust (rust/src/cloud.rs). Kalau gagal, pakai cloudCandidatesJs.
function cloudCandidates() {
  const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
  return new Promise<Folder[]>(resolve => {
    const fallback = () => resolve(cloudCandidatesJs());
    cp.execFile(bin, ['cloud', os.homedir()], { windowsHide: true, timeout: 5000, encoding: 'utf8' }, (err: unknown, out: string) => {
      try { if (err) return fallback(); resolve(JSON.parse(out)); } catch { fallback(); }
    });
  });
}
async function cloudCandidatesJs() {   // folder sinkronisasi yang umum; huruf drive dicek paralel dengan batas waktu supaya drive jaringan yang putus tidak membuat macet
  const home = os.homedir(), c: Folder[] = [];
  const add = (label: string, p?: string) => { if (p) c.push({ label, dir: path.resolve(p) }); };
  add('OneDrive', process.env.OneDrive); add('OneDrive', process.env.OneDriveConsumer); add('OneDrive (kantor/sekolah)', process.env.OneDriveCommercial);
  try { for (const n of fs.readdirSync(home)) if (/^OneDrive/i.test(n)) add(n, path.join(home, n)); } catch {}
  add('Dropbox', path.join(home, 'Dropbox')); add('Google Drive', path.join(home, 'Google Drive'));
  for (const L of 'DEFGHIJKLMNOPQRSTUVWXYZ') for (const n of ['My Drive', 'Drive Saya']) add('Google Drive', `${L}:\\${n}`);
  const seen = new Set<string>(), uniq = c.filter(x => { const k = x.dir.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const ok = await Promise.all(uniq.map(x => dirOk(x.dir)));
  return uniq.filter((_, k) => ok[k]);
}
module.exports = { cloudCandidates, dirOk };
