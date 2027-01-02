// Galeri screenshot per game: simpan, thumbnail, daftar, dan hapus
import fs = require('fs');
import path = require('path');
import url = require('url');
const { pathToFileURL } = url;

type Id = string | number;
interface Shot { id: string; f: string; th: string; t: number; src: string; o?: string; }
interface Game { id: Id; shots?: Shot[]; }
interface Gambar {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(o: { width: number; quality: string }): { toJPEG(q: number): Buffer };
}
interface DepGaleri {
  dataDir: () => string;
  image: () => { createFromPath(p: string): Gambar };
  load: () => Game[];
  save: (l: Game[]) => void;
}

function create(d: DepGaleri) {
  const IMG_RE = /\.(jpe?g|png|webp|bmp|gif)$/i;
  const shotPath = (id: Id) => path.join(d.dataDir(), 'shots', String(id).replace(/[^\w-]/g, '_'));
  const shotDir = (id: Id) => { const d = shotPath(id); fs.mkdirSync(d, { recursive: true }); return d; };
  const shotFile = (g: Game, s: Shot, thumb?: boolean) => path.join(shotPath(g.id), thumb ? s.th : s.f);
  const shotList = (g: Game) => (g.shots || []).filter(s => fs.existsSync(shotFile(g, s)))
    .map(s => ({ id: s.id, url: pathToFileURL(shotFile(g, s)).href, th: pathToFileURL(fs.existsSync(shotFile(g, s, true)) ? shotFile(g, s, true) : shotFile(g, s)).href, t: s.t, src: s.src }));
  function shotRm(g: Game, s: Shot) { for (const n of new Set([s.f, s.th])) { try { fs.unlinkSync(path.join(shotPath(g.id), n)); } catch {} } }
  function shotStore(g: Game, src: string | Buffer, kind: string, t: number, orig?: string | null): Shot | null {   // src: path file (disalin) atau Buffer JPEG
    try {
      const base = `${t}-${Math.random().toString(36).slice(2, 7)}`, dir = shotDir(g.id);
      const f = base + (Buffer.isBuffer(src) ? '.jpg' : path.extname(src).toLowerCase()), th = 't_' + base + '.jpg';
      if (Buffer.isBuffer(src)) fs.writeFileSync(path.join(dir, f), src); else fs.copyFileSync(src, path.join(dir, f));
      const img = d.image().createFromPath(path.join(dir, f));
      if (img.isEmpty()) {   // nativeImage hanya membaca PNG/JPEG; webp, gif, bmp dipakai apa adanya tanpa thumbnail
        if (/\.(webp|gif|bmp)$/.test(f)) return { id: base, f, th: f, t, src: kind, ...(orig ? { o: orig } : {}) };
        fs.unlinkSync(path.join(dir, f)); return null;
      }
      const sz = img.getSize();
      fs.writeFileSync(path.join(dir, th), img.resize({ width: Math.min(480, sz.width), quality: 'good' }).toJPEG(80));
      return { id: base, f, th, t, src: kind, ...(orig ? { o: orig } : {}) };
    } catch { return null; }
  }
  function shotAddTo(g: Game, entries: Shot[]) {   // terbaru di depan, maksimal 300 per game
    g.shots = [...(g.shots || []), ...entries].sort((a, b) => b.t - a.t);
    while (g.shots.length > 300) shotRm(g, g.shots.pop()!);
  }
  const imgTime = (p: string) => { try { return Math.round(fs.statSync(p).mtimeMs); } catch { return Date.now(); } };
  function shotImport(id: Id, paths: string[], kind: string) {
    const l = d.load(), g = l.find(x => x.id == id);
    if (!g) return { n: 0, list: [] };
    const have = new Set((g.shots || []).map(s => s.o).filter(Boolean)), add: Shot[] = [];
    for (const p of paths) {
      if (!IMG_RE.test(p) || have.has(p)) continue;
      have.add(p);
      const e = shotStore(g, p, kind, imgTime(p), p);
      if (e) add.push(e);
    }
    if (add.length) { shotAddTo(g, add); d.save(l); }
    return { n: add.length, list: shotList(g) };
  }
  return { shotPath, shotFile, shotList, shotRm, shotStore, shotAddTo, shotImport };
}

export = { create };
