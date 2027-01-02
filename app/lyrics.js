"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Urutan pencarian lirik: file lokal, tag lagu, simpanan, lalu internet
const fs = require("fs");
const path = require("path");
const { readText, findLyrics, findLyricsFast } = require('./locallyrics'); // ts/src/locallyrics.ts
const { lyFresh, webLyrics } = require('./weblyrics'); // ts/src/weblyrics.ts
function create(d) {
    const tertanam = new Map();
    let sibuk = false;
    function embLyrics(t) {
        const ada = tertanam.get(t.id);
        if (ada !== undefined)
            return ada;
        let r = '';
        try {
            const tg = d.readTags(t.path) || {};
            r = String(tg.lyrics || '').replace(/\r\n?/g, '\n').trim();
        }
        catch { }
        tertanam.set(t.id, r);
        return r;
    }
    function lyKey(t) {
        const dir = d.dir();
        fs.mkdirSync(dir, { recursive: true });
        return path.join(dir, String(t.id).replace(/[^\w.-]/g, '_'));
    }
    async function get(t, dur, web, force) {
        const loc = findLyricsFast(t);
        if (loc)
            return loc;
        const emb = embLyrics(t);
        if (emb && /^\s*\[\d{1,3}:\d{2}/m.test(emb))
            return { text: emb, name: 'Tag lagu' };
        const cf = lyKey(t), hit = cf + '.lrc', hitP = cf + '.txt', none = cf + '.none';
        if (!force) {
            try {
                if (fs.existsSync(hit)) {
                    const text = readText(hit);
                    if (text.trim())
                        return { text, name: 'LRCLIB (tersimpan)' };
                }
            }
            catch { }
            try {
                if (fs.existsSync(hitP)) {
                    const text = readText(hitP);
                    if (text.trim())
                        return { text, name: 'Lirik (tersimpan)' };
                }
            }
            catch { }
        }
        const cadangan = emb ? { text: emb, name: 'Tag lagu' } : null;
        if (web === false || (!force && lyFresh(none, 1)))
            return cadangan;
        try {
            const r = await webLyrics(t, Number(dur) || Number(t.dur) || 0);
            if (r && r.text.trim()) {
                try {
                    fs.writeFileSync(r.synced ? hit : hitP, r.text);
                    fs.rmSync(none, { force: true });
                }
                catch { }
                return { text: r.text, name: r.synced ? 'LRCLIB' : 'Lirik online' };
            }
            try {
                fs.writeFileSync(none, '');
            }
            catch { } // belum ketemu: jangan tanya lagi selama 1 hari
        }
        catch { } // gagal jaringan: coba lagi lain kali
        return cadangan;
    }
    // Unduh lirik semua lagu di latar belakang, pelan-pelan
    async function all(tracks) {
        if (sibuk)
            return 0;
        sibuk = true;
        let n = 0;
        try {
            for (const t of tracks) {
                const cf = lyKey(t);
                if (fs.existsSync(cf + '.lrc') || fs.existsSync(cf + '.txt') || lyFresh(cf + '.none', 1) || findLyrics(t))
                    continue;
                try {
                    const r = await webLyrics(t, Number(t.dur) || 0);
                    if (r && r.text.trim()) {
                        fs.writeFileSync(r.synced ? cf + '.lrc' : cf + '.txt', r.text);
                        n++;
                    }
                    else
                        fs.writeFileSync(cf + '.none', '');
                }
                catch {
                    break;
                } // jaringan mati: berhenti, coba lagi nanti
                await new Promise(res => setTimeout(res, 450));
            }
        }
        finally {
            sibuk = false;
        }
        return n;
    }
    return { get, all };
}
module.exports = { create };
