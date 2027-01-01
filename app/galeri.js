"use strict";
// Galeri screenshot per game: simpan, thumbnail, daftar, dan hapus
const fs = require("fs");
const path = require("path");
const url = require("url");
const { pathToFileURL } = url;
function create(d) {
    const IMG_RE = /\.(jpe?g|png|webp|bmp|gif)$/i;
    const shotPath = (id) => path.join(d.dataDir(), 'shots', String(id).replace(/[^\w-]/g, '_'));
    const shotDir = (id) => { const d = shotPath(id); fs.mkdirSync(d, { recursive: true }); return d; };
    const shotFile = (g, s, thumb) => path.join(shotPath(g.id), thumb ? s.th : s.f);
    const shotList = (g) => (g.shots || []).filter(s => fs.existsSync(shotFile(g, s)))
        .map(s => ({ id: s.id, url: pathToFileURL(shotFile(g, s)).href, th: pathToFileURL(fs.existsSync(shotFile(g, s, true)) ? shotFile(g, s, true) : shotFile(g, s)).href, t: s.t, src: s.src }));
    function shotRm(g, s) { for (const n of new Set([s.f, s.th])) {
        try {
            fs.unlinkSync(path.join(shotPath(g.id), n));
        }
        catch { }
    } }
    function shotStore(g, src, kind, t, orig) {
        try {
            const base = `${t}-${Math.random().toString(36).slice(2, 7)}`, dir = shotDir(g.id);
            const f = base + (Buffer.isBuffer(src) ? '.jpg' : path.extname(src).toLowerCase()), th = 't_' + base + '.jpg';
            if (Buffer.isBuffer(src))
                fs.writeFileSync(path.join(dir, f), src);
            else
                fs.copyFileSync(src, path.join(dir, f));
            const img = d.image().createFromPath(path.join(dir, f));
            if (img.isEmpty()) { // nativeImage hanya membaca PNG/JPEG; webp, gif, bmp dipakai apa adanya tanpa thumbnail
                if (/\.(webp|gif|bmp)$/.test(f))
                    return { id: base, f, th: f, t, src: kind, ...(orig ? { o: orig } : {}) };
                fs.unlinkSync(path.join(dir, f));
                return null;
            }
            const sz = img.getSize();
            fs.writeFileSync(path.join(dir, th), img.resize({ width: Math.min(480, sz.width), quality: 'good' }).toJPEG(80));
            return { id: base, f, th, t, src: kind, ...(orig ? { o: orig } : {}) };
        }
        catch {
            return null;
        }
    }
    function shotAddTo(g, entries) {
        g.shots = [...(g.shots || []), ...entries].sort((a, b) => b.t - a.t);
        while (g.shots.length > 300)
            shotRm(g, g.shots.pop());
    }
    const imgTime = (p) => { try {
        return Math.round(fs.statSync(p).mtimeMs);
    }
    catch {
        return Date.now();
    } };
    function shotImport(id, paths, kind) {
        const l = d.load(), g = l.find(x => x.id == id);
        if (!g)
            return { n: 0, list: [] };
        const have = new Set((g.shots || []).map(s => s.o).filter(Boolean)), add = [];
        for (const p of paths) {
            if (!IMG_RE.test(p) || have.has(p))
                continue;
            have.add(p);
            const e = shotStore(g, p, kind, imgTime(p), p);
            if (e)
                add.push(e);
        }
        if (add.length) {
            shotAddTo(g, add);
            d.save(l);
        }
        return { n: add.length, list: shotList(g) };
    }
    return { shotPath, shotFile, shotList, shotRm, shotStore, shotAddTo, shotImport };
}
module.exports = { create };
