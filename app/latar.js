"use strict";
// Latar, sampul, dan logo otomatis untuk game (Steam, Wallhaven)
const fs = require("fs");
const path = require("path");
const url = require("url");
const { fileURLToPath } = url;
function create(d) {
    const wordSet = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && w !== 'the'));
    const jac = (a, b) => { const A = wordSet(a), B = wordSet(b); let n = 0; A.forEach(x => { if (B.has(x))
        n++; }); const u = A.size + B.size - n; return u ? n / u : 0; };
    const rmOwn = (x) => { try {
        if (!x)
            return;
        const f = fileURLToPath(String(x));
        if (path.dirname(path.resolve(f)).toLowerCase() === path.resolve(d.bgDir()).toLowerCase())
            fs.unlinkSync(f);
    }
    catch { } };
    // Cari game di Steam dengan beberapa variasi kata kunci; hasilnya sampai 3 kandidat terbaik (nama persis > mengandung > kata mirip)
    async function steamFind(q) {
        const n = d.norm(q), seen = new Set(), cand = [];
        for (const v of d.qVariants(q)) {
            let s;
            try {
                s = await d.getJSON(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=US`, 10000);
            }
            catch {
                continue;
            }
            for (const x of s.items || []) {
                if (!x || !x.id || x.type === 'sub' || x.type === 'bundle' || seen.has(x.id))
                    continue;
                seen.add(x.id);
                const m = d.norm(x.name), inc = Math.min(m.length, n.length) > 3 && (m.includes(n) || n.includes(m)), j = jac(x.name, q);
                if (inc || j >= 0.6)
                    cand.push({ id: x.id, score: (m === n ? 3 : inc ? 2 : 1) + j });
            }
            if (cand.length)
                break;
        }
        return cand.sort((a, b) => b.score - a.score).slice(0, 3);
    }
    const steamDetails = async (appId) => { try {
        return ((await d.getJSON(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=english&cc=us`, 12000))[appId] || {}).data || null;
    }
    catch {
        return null;
    } };
    // Antrean unduh trailer (satu per satu, terpisah dari antrean gambar supaya gambar tidak menunggu video)
    let trlQ = Promise.resolve();
    const trlBusy = new Set();
    function queueTrailer(id, movies, base) {
        if (trlBusy.has(id))
            return;
        trlBusy.add(id);
        const before = (d.load().find(x => x.id == id) || {}).vid || ''; // untuk tahu apakah pengguna mengganti video selagi trailer diunduh
        const run = async () => {
            let url = '';
            for (const m of movies) { // coba semua trailer game itu sampai ada yang berhasil (dulu hanya trailer pertama)
                try {
                    url = await d.unduhTrailer(m, base);
                }
                catch (e) {
                    d.log(`Trailer ${m && m.id} gagal: ${e && e.message}`);
                }
                if (url)
                    break;
            }
            if (!url) {
                d.log(`Semua trailer gagal untuk game ${id}`);
                return;
            }
            const l = d.load(), g = l.find(x => x.id == id);
            if (!g || (g.vid || '') !== before) {
                rmOwn(url);
                return;
            } // video pilihan pengguna tidak ditimpa
            if (g.vid && g.vid !== url)
                rmOwn(g.vid);
            g.vid = url;
            d.save(l);
            d.segarkan();
        };
        trlQ = trlQ.then(run, run).catch(() => { }).finally(() => trlBusy.delete(id));
    }
    // Hasil: false = tidak ketemu, true = latar terpasang, 'vid' = latar terpasang + trailer sedang diunduh
    async function fetchArt(id, term, opts) {
        opts = opts || {}; // appId: ID Steam yang sudah diketahui (lewati pencarian nama); noVid: jangan unduh trailer
        const q = (term || '').replace(/[\[(].*?[\])]/g, ' ').replace(/[_.]+/g, ' ').trim();
        if (!q)
            return false;
        const out = {}, t = Date.now();
        let movies = [];
        try {
            let hitId = opts.appId || '', info = null;
            if (hitId)
                info = await steamDetails(hitId);
            else
                for (const c of await steamFind(q)) {
                    info = await steamDetails(c.id);
                    if (info) {
                        hitId = c.id;
                        break;
                    }
                }
            if (info) {
                if (info.short_description)
                    out.desc = String(info.short_description).replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
                const heroes = [`https://cdn.cloudflare.steamstatic.com/steam/apps/${hitId}/library_hero.jpg`];
                const sc = info.screenshots && info.screenshots[0] && info.screenshots[0].path_full;
                if (sc)
                    heroes.push(d.toHttps(sc));
                if (info.header_image)
                    heroes.push(d.toHttps(info.header_image));
                for (const u of heroes) {
                    try {
                        out.bg = await d.download(u, `${id}-${t}.jpg`);
                        break;
                    }
                    catch { }
                }
                if (info.genres && info.genres[0])
                    out.cat = String(info.genres[0].description).slice(0, 40);
                if (info.developers && info.developers.length)
                    out.dev = info.developers.join(', ').slice(0, 120);
                if (info.release_date && info.release_date.date)
                    out.rel = String(info.release_date.date).slice(0, 40);
                if (info.metacritic && info.metacritic.score)
                    out.meta = +info.metacritic.score;
                if (!opts.noVid)
                    movies = (info.movies || []).filter(Boolean).slice(0, 4);
            }
        }
        catch { }
        if (!out.bg) {
            try {
                const j = await d.getJSON(`https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(q)}&categories=111&purity=100&atleast=1920x1080&ratios=16x9&sorting=relevance`);
                const u = j.data && j.data[0] && j.data[0].path;
                if (u)
                    out.bg = await d.download(u, `${id}-${t}${path.extname(u)}`);
            }
            catch { }
        }
        if (!out.bg && !movies.length)
            return false;
        const l = d.load(), g = l.find(x => x.id == id);
        if (!g)
            return false;
        if (out.bg)
            g.bg = out.bg;
        /* video yang sudah ada tidak pernah dihapus hanya karena pencarian tidak menemukan trailer */ // tidak ada trailer baru: video lama (game lain / hasil pencarian sebelumnya) dilepas; kalau ada trailer, video lama dipertahankan sampai yang baru siap
        if (out.desc)
            g.desc = out.desc;
        if (out.dev)
            g.dev = out.dev;
        if (out.rel)
            g.rel = out.rel;
        if (out.meta)
            g.meta = out.meta;
        if (out.cat && !g.cat)
            g.cat = out.cat;
        d.save(l);
        if (movies.length) {
            queueTrailer(id, movies, `${id}-${t}`);
            return 'vid';
        }
        return true;
    }
    // Pengambilan latar otomatis diantre satu per satu (memindai folder berisi banyak game tidak lagi memulai puluhan unduhan serentak)
    let artQ = Promise.resolve();
    function queueArt(id, name, opts) {
        const p = artQ.then(() => fetchArt(id, name, opts), () => fetchArt(id, name, opts));
        artQ = p.catch(() => { });
        return p;
    }
    // Sampul otomatis: hanya mengganti ikon .exe, tidak pernah mengganti sampul pilihan pengguna
    const needsCover = (g) => {
        if (g.coverTried2 && Date.now() - g.coverTried2 < 7 * 864e5)
            return false;
        if (!g.cover || g.icon)
            return true;
        if (g.icon === false)
            return false;
        try {
            return d.image().createFromDataURL(g.cover).getSize().width <= 64;
        }
        catch {
            return false;
        }
    };
    let coverQ = Promise.resolve();
    function queueCover(id) {
        coverQ = coverQ.then(async () => {
            let g = d.load().find(x => x.id == id);
            if (!g || !needsCover(g))
                return;
            let appId = g.store === 'steam' ? g.appId : '';
            const title = g.name.replace(/[\[(].*?[\])]/g, ' ').replace(/[_]+/g, ' ').trim();
            if (!appId)
                appId = ((await steamFind(title)).find(d.cover.sure) || {}).id;
            const buf = (appId ? await d.cover.poster(appId) : null) || await d.cover.wiki(title);
            const cover = buf ? d.cover.fit(d.image(), buf) : '';
            const l = d.load();
            g = l.find(x => x.id == id);
            if (!g || !needsCover(g))
                return; // diubah pengguna selagi mengunduh
            if (cover) {
                g.cover = cover;
                g.icon = false;
            }
            else
                g.coverTried2 = Date.now();
            d.save(l);
            if (cover)
                d.segarkan();
        }).catch(() => { }); // tanpa internet: dicoba lagi saat aplikasi dibuka berikutnya
    }
    let logoQ = Promise.resolve();
    function queueLogo(id) {
        return logoQ = logoQ.then(async () => {
            const need = (g) => g && !g.logo && !g.logoOff && !(g.logoTried && Date.now() - g.logoTried < 7 * 864e5);
            let g = d.load().find(x => x.id == id);
            if (!g || !need(g))
                return;
            const title = d.cover.fullName(g.name.replace(/[\[(].*?[\])]/g, ' ').replace(/[_]+/g, ' ').trim());
            const appId = g.store === 'steam' ? g.appId : ((await steamFind(title)).find(d.cover.sure) || {}).id;
            const buf = await d.cover.logo(appId, title);
            const logo = buf ? d.cover.fitLogo(d.image(), buf) : '';
            const l = d.load();
            g = l.find(x => x.id == id);
            if (!g || !need(g))
                return;
            if (logo)
                g.logo = logo;
            else
                g.logoTried = Date.now();
            d.save(l);
            if (logo)
                d.segarkan();
        }).catch(() => { });
    }
    return { jac, rmOwn, fetchArt, queueArt, queueCover, queueLogo };
}
module.exports = { create };
