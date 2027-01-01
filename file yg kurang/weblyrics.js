"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Lirik otomatis dari internet (LRCLIB, cadangan lyrics.ovh)
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const UA = { 'User-Agent': 'GameLibrary/1.0' };
const sig = (ms) => AbortSignal.timeout(ms);
const lyClean = (v) => String(v || '')
    .replace(/[\(\[（【][^\)\]）】]*[\)\]）】]/g, (m) => /official|lyric|lirik|video|audio|\bmv\b|\bhd\b|\bhq\b|4k|remaster|karaoke|visualizer|live|full|terjemahan|explicit|clean|mp3|download|slowed|reverb|sped|bass|ost\b/i.test(m) ? ' ' : m)
    .replace(/^\s*\d{1,3}\s*[.\-)]\s+/, '')
    .replace(/\s*-\s*topic\s*$/i, '').replace(/_/g, ' ').replace(/\s{2,}/g, ' ').trim();
const lyNoFeat = (v) => lyClean(v).replace(/\s*[\(\[]?\s*(feat\.?|ft\.?|featuring)\s.*$/i, '').trim();
const lyFresh = (f, days) => { try {
    return Date.now() - fs.statSync(f).mtimeMs < days * 864e5;
}
catch {
    return false;
} };
// Cara utama: Rust (rust/src/lyrics.rs). Kalau gagal, pakai lyCandsJs.
function lyCands(t) {
    try {
        const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
        const args = ['lyrics', String(t.path || '-'), String(t.name || ''), String(t.artist || '')];
        return JSON.parse(cp.execFileSync(bin, args, { windowsHide: true, timeout: 8000, encoding: 'utf8' }));
    }
    catch {
        return lyCandsJs(t);
    }
}
function lyCandsJs(t) {
    const out = [], seen = new Set();
    const add = (title, artist) => {
        const j = lyClean(title), a = lyClean(artist);
        if (!j)
            return;
        const k = (a + '|' + j).toLowerCase();
        if (seen.has(k))
            return;
        seen.add(k);
        out.push({ title: j, artist: a });
    };
    const fnm = path.basename(String(t.path || '')).replace(/\.[^.]+$/, '');
    add(t.name, t.artist);
    add(lyNoFeat(t.name), lyNoFeat(t.artist));
    const first = String(t.artist || '').split(/\s*(?:,|&|;|\/|\sx\s|feat\.?|ft\.?)\s*/i)[0];
    if (first && first !== t.artist) {
        add(t.name, first);
        add(lyNoFeat(t.name), first);
    }
    for (const src of [lyClean(t.name), lyClean(fnm)]) { // "Artis - Judul" atau "Judul - Artis"
        const m = /^(.{1,80}?)\s+[-–—]\s+(.+)$/.exec(src);
        if (m) {
            add(m[2], m[1]);
            add(m[1], m[2]);
        }
    }
    add(t.name, '');
    add(fnm, '');
    return out.slice(0, 7);
}
// Hasil: { text, synced } (synced = format .lrc dengan penanda waktu) atau null. Melempar error hanya jika jaringan gagal total.
async function webLyrics(t, dur) {
    const cands = lyCands(t);
    if (!cands.length)
        return null;
    const base = 'https://lrclib.net/api/', d = Math.round(dur) || 0, t0 = Date.now();
    let okc = 0, errc = 0, plain = null;
    const getJ = async (u) => {
        try {
            const r = await fetch(u, { headers: UA, signal: sig(9000) });
            okc++;
            if (r.status === 404)
                return null;
            if (!r.ok)
                return null;
            return await r.json();
        }
        catch {
            errc++;
            return null;
        }
    };
    const byDur = (x, y) => Math.abs((x.duration || d) - d) - Math.abs((y.duration || d) - d);
    const best = (arr) => {
        const L = (Array.isArray(arr) ? arr : [arr]).filter(r => r && !r.instrumental);
        const ok = (r, tol) => !d || !r.duration || Math.abs(r.duration - d) <= tol;
        for (const tol of [8, 18]) {
            const s = L.filter(r => r.syncedLyrics && ok(r, tol)).sort(byDur)[0];
            if (s)
                return { text: s.syncedLyrics, synced: true };
        }
        const p = L.filter(r => r.plainLyrics && ok(r, 35)).sort(byDur)[0] || (d ? null : L.find(r => r.plainLyrics));
        return p ? { text: p.plainLyrics, synced: false } : null;
    };
    const keep = (h) => { if (h && h.synced)
        return h; if (h && !plain)
        plain = h; return null; };
    for (let i = 0; i < cands.length; i++) {
        if (Date.now() - t0 > 40000)
            break;
        const { title, artist } = cands[i];
        if (artist) {
            const q = new URLSearchParams({ track_name: title, artist_name: artist });
            if (t.album)
                q.set('album_name', clean2(t.album));
            if (d)
                q.set('duration', String(d));
            const r1 = keep(best(await getJ(base + 'get?' + q)));
            if (r1)
                return r1;
        }
        const r2 = keep(best(await getJ(base + 'search?' + new URLSearchParams(artist ? { track_name: title, artist_name: artist } : { track_name: title }))));
        if (r2)
            return r2;
        if (i < 3) {
            const r3 = keep(best(await getJ(base + 'search?' + new URLSearchParams({ q: (artist + ' ' + title).trim() }))));
            if (r3)
                return r3;
        }
    }
    if (!plain) { // sumber cadangan: lirik biasa dari lyrics.ovh
        for (const { title, artist } of cands.filter(c => c.artist).slice(0, 3)) {
            const o = await getJ('https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(title));
            if (o && typeof o.lyrics === 'string' && o.lyrics.trim().length > 20) {
                plain = { text: o.lyrics.replace(/\r\n?/g, '\n'), synced: false };
                break;
            }
        }
    }
    if (plain)
        return plain;
    if (!okc && errc)
        throw new Error('network');
    return null;
}
function clean2(v) { return String(v || '').slice(0, 120); }
module.exports = { lyFresh, webLyrics };
