// Mode kompatibilitas Windows per game (ditulis ke registri HKCU)
import cp = require('child_process');
interface Compat { os?: string; nofs?: boolean; dpi?: boolean; res?: boolean; }

const COMPAT_KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers';
const COMPAT_OS: Record<string, string> = { win95: 'WIN95', win98: 'WIN98', xp: 'WINXPSP3', vista: 'VISTASP2', win7: 'WIN7RTM', win8: 'WIN8RTM' };
const COMPAT_OWN = new Set([...Object.values(COMPAT_OS), 'DISABLEDXMAXIMIZEDWINDOWEDMODE', 'HIGHDPIAWARE', '640X480', '~']);
const regRun = (args: string[]) => new Promise<string | null>(res => cp.execFile('reg.exe', args, { windowsHide: true, timeout: 6000 }, (err: unknown, out: unknown) => res(err ? null : String(out))));
function compatFlags(c?: Compat | null): string[] {
  if (!c) return [];
  const f: string[] = [];
  if (c.os && Object.hasOwn(COMPAT_OS, c.os)) f.push(COMPAT_OS[c.os]);
  if (c.nofs) f.push('DISABLEDXMAXIMIZEDWINDOWEDMODE');
  if (c.dpi) f.push('HIGHDPIAWARE');
  if (c.res) f.push('640X480');
  return f;
}
async function compatApply(g: { exe?: string; compat?: Compat }, clearing: boolean): Promise<void> {
  if (process.platform !== 'win32' || !g.exe || !/\.exe$/i.test(g.exe)) return;
  const own = compatFlags(g.compat);
  if (!own.length && !clearing) return;
  const q = await regRun(['query', COMPAT_KEY, '/v', g.exe]);
  const m = q && q.match(/REG_SZ\s+(.*)/);
  const keep = m ? m[1].trim().split(/\s+/).filter((t: string) => t && !COMPAT_OWN.has(t)) : [];
  const all = [...keep, ...own];
  if (all.length) await regRun(['add', COMPAT_KEY, '/v', g.exe, '/t', 'REG_SZ', '/d', '~ ' + all.join(' '), '/f']);
  else if (q) await regRun(['delete', COMPAT_KEY, '/v', g.exe, '/f']);
}

module.exports = { COMPAT_OS, compatFlags, compatApply };
