"use strict";
// Perpustakaan lagu: music.json, sampul album, dan penambahan lagu
const fs = require("fs");
const path = require("path");
const url = require("url");
const crypto = require("crypto");
const { pathToFileURL } = url;
function create(d) {
    const mdbf = () => path.join(d.dataDir(), 'music.json');
    const artDir = () => { const dir = path.join(d.dataDir(), 'music-art'); fs.mkdirSync(dir, { recursive: true }); return dir; };
    let mcache = null;
    const mlib = () => {
        if (!mcache) {
            try {
                mcache = JSON.parse(fs.readFileSync(mdbf(), 'utf8'));
            }
            catch {
                mcache = {};
            }
            if (!mcache || typeof mcache !== 'object')
                mcache = {};
            if (!Array.isArray(mcache.tracks))
                mcache.tracks = [];
            if (!Array.isArray(mcache.playlists))
                mcache.playlists = [];
        }
        return mcache;
    };
    const msave = () => { try {
        const f = mdbf(), t = f + '.tmp';
        fs.writeFileSync(t, JSON.stringify(mlib()));
        fs.renameSync(t, f);
    }
    catch { } };
    const mid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const artCols = new Map();
    const sniffImg = (b) => {
        if (b.length < 12)
            return '';
        if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF)
            return 'jpg';
        if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG')
            return 'png';
        if (b.toString('latin1', 0, 4) === 'GIF8')
            return 'gif';
        if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
            return 'webp';
        if (b[0] === 0x42 && b[1] === 0x4D)
            return 'bmp';
        return '';
    };
    // strict = gambar pilihan pengguna: harus benar-benar gambar. Sampul tertanam di file lagu diterima apa adanya.
    function saveArt(buf, strict) {
        try {
            const h = crypto.createHash('md5').update(buf).digest('hex'), base = path.join(artDir(), h), fj = base + '.jpg';
            if (artCols.has(h) && fs.existsSync(fj))
                return { url: pathToFileURL(fj).href, col: artCols.get(h) };
            let out = null, col = null;
            try {
                const img = d.image().createFromBuffer(buf), sz = img.getSize();
                if (!img.isEmpty()) {
                    const k = Math.min(1, 420 / Math.max(sz.width, sz.height));
                    const small = k < 1 ? img.resize({ width: Math.round(sz.width * k), height: Math.round(sz.height * k), quality: 'best' }) : img;
                    out = small.toJPEG(88);
                    const bm = img.resize({ width: 8, height: 8 }).toBitmap(); // warna rata-rata untuk latar gradasi di UI
                    let r = 0, g = 0, bl = 0, n = 0;
                    for (let i = 0; i + 3 < bm.length; i += 4) {
                        const l = bm[i] + bm[i + 1] + bm[i + 2];
                        if (l < 60 || l > 690)
                            continue;
                        bl += bm[i];
                        g += bm[i + 1];
                        r += bm[i + 2];
                        n++;
                    }
                    if (n)
                        col = [Math.round(r / n), Math.round(g / n), Math.round(bl / n)];
                }
            }
            catch { }
            let ext = 'jpg';
            if (!(out && out.length)) {
                if (strict) {
                    ext = sniffImg(buf);
                    if (!ext)
                        return { url: '', col: null };
                } // WebP/GIF/BMP disimpan apa adanya
            }
            const f = base + '.' + ext;
            if (!fs.existsSync(f))
                fs.writeFileSync(f, out && out.length ? out : buf);
            artCols.set(h, col);
            return { url: pathToFileURL(f).href, col };
        }
        catch {
            return { url: '', col: null };
        }
    }
    const IMG_EXT = /\.(jpe?g|png|webp|gif|bmp)$/i;
    function artFromFile(f) {
        try {
            if (!IMG_EXT.test(f))
                return { error: 'Format gambar tidak didukung. Pakai JPG, PNG, WebP, GIF, atau BMP.' };
            if (fs.statSync(f).size > 25 * 1024 * 1024)
                return { error: 'Gambar terlalu besar (maksimal 25 MB).' };
            const a = saveArt(fs.readFileSync(f), true);
            return a.url ? { art: a.url, col: a.col } : { error: 'Gambar ini tidak bisa dibaca.' };
        }
        catch {
            return { error: 'Gambar ini tidak bisa dibaca.' };
        }
    }
    async function addTracks(files) {
        const lib = mlib(), byPath = new Map(lib.tracks.map(t => [t.path.toLowerCase(), t]));
        let n = 0;
        const ids = [];
        // Info lagu yang belum ada di library dibaca per 20 lagu
        const fresh = [...new Set(files.filter(f => !byPath.has(f.toLowerCase())))], tags = new Map();
        for (let i = 0; i < fresh.length; i += 20) {
            const part = fresh.slice(i, i + 20);
            (await d.music.readMany(part)).forEach((t, k) => tags.set(part[k], t));
            // sampul disimpan per kelompok supaya tidak menumpuk di memori
            for (const f of part) {
                const t = tags.get(f);
                if (t && t.art)
                    t.saved = saveArt(t.art);
                if (t)
                    delete t.art;
            }
        }
        for (const f of files) {
            const old = byPath.get(f.toLowerCase());
            if (old) {
                ids.push(old.id);
                continue;
            }
            const tg = tags.get(f) || {};
            const nm = tg.fileTitle ? { title: tg.fileTitle, artist: tg.fileArtist } : d.music.titleFromName(f), art = tg.saved || { url: '', col: null };
            const t = { id: mid(), path: f, url: pathToFileURL(f).href, name: tg.title || nm.title, artist: tg.artist || nm.artist || '', album: tg.album || '',
                art: art.url, col: art.col, dur: 0, added: Date.now(), plays: 0, like: false };
            lib.tracks.push(t);
            byPath.set(f.toLowerCase(), t);
            ids.push(t.id);
            n++;
            if (n % 15 === 0)
                await new Promise(r => setImmediate(() => r())); // beri waktu aplikasi tetap responsif saat memindai banyak lagu
        }
        if (n) {
            msave();
            setTimeout(autoArt, 1500);
        }
        return { n, ids };
    }
    const expandPaths = (ps) => {
        const out = [];
        for (const p of ps) {
            try {
                if (fs.statSync(p).isDirectory())
                    out.push(...d.music.scanDir(p));
                else if (d.music.AUDIO.test(p))
                    out.push(p);
            }
            catch { }
        }
        return out;
    };
    const AUDIO_FILTER = [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'opus', 'm4a', 'flac', 'aac'] }];
    // Lagu tanpa sampul dicarikan sampulnya satu per satu di latar belakang
    let artBusy = false;
    async function autoArt() {
        if (artBusy)
            return;
        artBusy = true;
        try {
            for (;;) {
                const t = mlib().tracks.find(x => !x.art && !(x.artTried === 'off' || Date.now() - (x.artTried || 0) < 30 * 864e5));
                if (!t)
                    break;
                const buf = await d.cariSampul(t);
                if (!mlib().tracks.includes(t) || t.art || t.artTried === 'off')
                    continue; // dihapus atau diubah pengguna selagi mencari
                const a = buf ? saveArt(buf) : { url: '', col: null };
                t.art = a.url;
                t.col = a.col;
                t.artTried = Date.now();
                msave();
                if (a.url)
                    d.kirim('musicArt', { id: t.id, art: a.url, col: a.col });
                await new Promise(r => setTimeout(r, 3500)); // layanan membatasi sekitar 20 pencarian per menit
            }
        }
        catch { }
        finally {
            artBusy = false;
        } // tanpa internet: dicoba lagi saat menu Musik dimuat berikutnya
    }
    return { artDir, mlib, msave, mid, saveArt, artFromFile, addTracks, expandPaths, AUDIO_FILTER, autoArt };
}
module.exports = { create };
