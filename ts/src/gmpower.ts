// Rencana daya Windows untuk Mode Game: dinaikkan saat bermain, dikembalikan setelahnya
import cp = require('child_process');
interface PrefDaya { gmPower?: boolean; gmPrev?: string; gmTarget?: string; gmTemp?: string; }
interface DepDaya { prefs: () => PrefDaya; put: (o: PrefDaya) => void; }

const GM_HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', GM_ULT = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
const GUID_RE = /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/i;
const pcfg = (args: string[]) => new Promise<string | null>(res => cp.execFile('powercfg', args, { windowsHide: true, timeout: 6000 }, (err: unknown, out: unknown) => res(err ? null : String(out))));
const pcfgSync = (args: string[]) => { try { return String(cp.execFileSync('powercfg', args, { windowsHide: true, timeout: 5000 })); } catch { return null; } };
const gmGuid = (out: string | null): string => { const m = out && out.match(GUID_RE); return m ? m[1].toLowerCase() : ''; };

function create(d: DepDaya) {
  async function gmPowerOn() {
    if (process.platform !== 'win32' || d.prefs().gmPower === false || d.prefs().gmPrev) return;   // gmPrev terisi = sudah aktif
    const cur = gmGuid(await pcfg(['/getactivescheme']));
    if (!cur || cur === GM_HIGH || cur === GM_ULT) return;   // sudah performa tinggi: tidak ada yang diubah dan tidak ada yang perlu dikembalikan
    const list = ((await pcfg(['/list'])) || '').toLowerCase();
    let target = list.includes(GM_HIGH) ? GM_HIGH : list.includes(GM_ULT) ? GM_ULT : '', temp = '';
    if (!target) {   // sebagian laptop menyembunyikan rencana ini: dibuatkan salinannya, dihapus lagi setelah selesai
      const dup = gmGuid(await pcfg(['/duplicatescheme', GM_HIGH]));
      if (dup) { target = dup; temp = dup; }
    }
    if (!target) return;
    d.put({ gmPrev: cur, gmTarget: target, gmTemp: temp });
    await pcfg(['/setactive', target]);
  }
  function gmPowerOff() {   // sinkron supaya aman dipanggil juga saat aplikasi keluar
    const { gmPrev, gmTarget, gmTemp } = d.prefs();
    if (!gmPrev) return;
    const cur = gmGuid(pcfgSync(['/getactivescheme']));
    if (cur === gmTarget) pcfgSync(['/setactive', gmPrev]);   // kalau Anda sendiri sudah mengganti rencana daya saat main, pilihan Anda tidak ditimpa
    if (gmTemp) pcfgSync(['/delete', gmTemp]);
    d.put({ gmPrev: '', gmTarget: '', gmTemp: '' });
  }
  return { gmPowerOn, gmPowerOff };
}
module.exports = { create };
