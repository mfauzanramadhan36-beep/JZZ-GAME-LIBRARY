"use strict";
// Video latar otomatis: cari trailer (Steam / YouTube) lalu unduh
const fs = require("fs");
const path = require("path");
const stream = require("stream");
const streamP = require("stream/promises");
const url = require("url");
const { Readable } = stream, { pipeline } = streamP, { pathToFileURL } = url;
const { dashSegments, hlsSegments } = require('./manifest');
function create(d) {
    const UA = d.UA;
    // Hanya host yang dikenal yang boleh diunduh (alamat dikirim dari tampilan, jadi tidak boleh sembarang URL)
    const VID_HOSTS = [/\.steamstatic\.com$/i, /^steamcdn-a\.akamaihd\.net$/i, /^player\.vimeo\.com$/i, /\.vimeocdn\.com$/i];
    const vidUrlOk = (u) => { try {
        const x = new URL(u);
        return x.protocol === 'https:' && VID_HOSTS.some(r => r.test(x.hostname));
    }
    catch {
        return false;
    } };
    const toHttps = (u) => String(u || '').replace(/^http:\/\//i, 'https://');
    // Kualitas unduhan video latar: lo = 480/540p (paling ringan), mid = 720p (bawaan, lancar di laptop biasa), hi = 1080p.
    // Berkas langsung Steam hanya punya "480" dan "max" (HD): "max" dipakai bila ukurannya wajar (mid <= 70 MB, hi <= 180 MB), kalau tidak pakai "480".
    const VID_MB = { mid: 70, hi: 180 }, VID_HARD_MB = 400, VID_H = { lo: 540, mid: 720, hi: 1080 };
    const vidQ = (q) => (q === 'lo' || q === 'hi' || q === 'mid') ? q : 'mid';
    const sig = (ms) => AbortSignal.timeout(ms);
    const jfetch = async (u) => { const r = await fetch(u, { headers: UA, signal: sig(20000) }); if (!r.ok)
        throw new Error(String(r.status)); return r.json(); };
    const tfetch = async (u) => { const r = await fetch(u, { headers: UA, signal: sig(20000) }); if (!r.ok)
        throw new Error(String(r.status)); return r.text(); };
    // --- Trailer Steam. Format lama: berkas langsung "mp4"/"webm" (kunci "480" dan "max"). Format baru (game terbaru): hanya manifest
    // streaming "dash_h264"/"dash_av1"/"hls_h264" tanpa mp4/webm; manifest itu diubah menjadi satu berkas MP4 (hanya gambar, tanpa suara).
    function steamMovieUrls(m) {
        const hi = (o) => o && (o.max || o['1080'] || o['720'] || o['480']), lo = (o) => o && (o['480'] || o['360'] || o.max);
        const h = hi(m && m.mp4) || hi(m && m.webm), l = lo(m && m.mp4) || lo(m && m.webm);
        return { hi: h ? toHttps(h) : '', lo: l ? toHttps(l) : '' };
    }
    function steamMovieSources(m) {
        const d = steamMovieUrls(m);
        return { hi: d.hi, lo: d.lo, dash: toHttps((m && m.dash_h264) || ''), hls: toHttps((m && m.hls_h264) || ''), av1: toHttps((m && (m.dash_av1 || m.hls_av1)) || '') };
    }
    // Pilih berkas langsung (format lama): { url, hd } atau null
    async function pickDirect(hiRaw, loRaw, mutu) {
        const hi = toHttps(hiRaw), lo = toHttps(loRaw);
        if (!hi && !lo)
            return null;
        if (!hi || !lo || hi === lo)
            return { url: hi || lo, hd: !!hi && !lo };
        const q = vidQ(mutu);
        if (q === 'lo')
            return { url: lo, hd: false };
        const mb = await vidSize(hi);
        if (q === 'hi' ? mb > VID_MB.hi : (mb === 0 || mb > VID_MB.mid))
            return { url: lo, hd: false }; // ukuran tidak diketahui: untuk 'mid' pakai versi hemat
        return { url: hi, hd: true };
    }
    // Manifest -> daftar URL segmen untuk digabung menjadi satu MP4. DASH didahulukan, HLS sebagai cadangan.
    // Catatan teknis (vid-debug.log di folder data aplikasi) bila manifest tidak bisa dibaca, supaya penyebabnya mudah dilacak
    function vidLog(msg) {
        try {
            const f = path.join(path.dirname(d.bgDir()), 'vid-debug.log');
            let old = '';
            try {
                old = fs.readFileSync(f, 'utf8');
            }
            catch { }
            fs.writeFileSync(f, (old + `[${new Date().toISOString()}] ${msg}\n`).slice(-60000));
        }
        catch { }
    }
    async function steamResolve(src, q) {
        const maxH = VID_H[vidQ(q === false ? 'lo' : q === true ? 'mid' : q)], log = [];
        if (src.dash && vidUrlOk(src.dash)) {
            try {
                const x = await tfetch(src.dash), r = dashSegments(x, src.dash, maxH);
                if (r)
                    return r;
                log.push(`DASH tidak dikenali: ${src.dash}\n${x.slice(0, 600)}`);
            }
            catch (e) {
                log.push(`DASH gagal diambil: ${src.dash} (${e && e.message})`);
            }
        }
        if (src.hls && vidUrlOk(src.hls)) {
            try {
                const urls = await hlsSegments(src.hls, maxH, tfetch);
                if (urls)
                    return { urls, h: maxH };
                log.push(`HLS tidak dikenali (mungkin MPEG-TS): ${src.hls}`);
            }
            catch (e) {
                log.push(`HLS gagal diambil: ${src.hls} (${e && e.message})`);
            }
        }
        if (src.av1 && vidUrlOk(src.av1)) { // cadangan terakhir: AV1
            try {
                const x = await tfetch(src.av1), r = dashSegments(x, src.av1, maxH);
                if (r)
                    return r;
                log.push(`AV1 tidak dikenali: ${src.av1}\n${x.slice(0, 600)}`);
            }
            catch (e) {
                log.push(`AV1 gagal diambil: ${src.av1} (${e && e.message})`);
            }
        }
        if (log.length)
            vidLog(log.join('\n'));
        return null;
    }
    async function vidSize(u) {
        try {
            const r = await fetch(u, { method: 'HEAD', headers: UA, signal: sig(15000) });
            const n = Number(r.headers.get('content-length'));
            return n > 0 ? n / 1048576 : 0;
        }
        catch {
            return 0;
        }
    }
    const cleanQ = (s) => String(s || '').replace(/[\[(].*?[\])]/g, ' ').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    // Variasi kata kunci: "Mafia: The Old Country" -> tanpa tanda baca -> sebelum titik dua -> tanpa "The"
    const qVariants = (q) => [...new Set([q, q.replace(/[:\u2013\u2014\u2122\u00ae\u00a9]/g, ' ').replace(/\s+/g, ' ').trim(), q.split(/\s*[:\u2013\u2014]\s*/)[0].trim(), q.replace(/^the\s+/i, '').trim()].filter(x => x.length > 1))];
    const simScore = (name, q) => { const a = d.norm(String(name || '')), b = d.norm(q); return a === b ? 3 : (a.includes(b) || b.includes(a)) && Math.min(a.length, b.length) > 2 ? 2 : 1; };
    async function vidSearch(kata, src) {
        const q = cleanQ(kata);
        if (!q)
            return { items: [], error: 'Isi kata kunci dulu.' };
        const items = [];
        if (src === 'youtube') {
            // Trailer YouTube: dicari lewat yt-dlp memakai nama game + "official trailer", lalu hanya judul yang memuat nama game yang dipakai
            try {
                const items = await d.yt().search(q, 12);
                if (!items.length)
                    return { items, note: 'Tidak ada trailer YouTube yang cocok dengan nama game itu. Coba tulis nama game lebih lengkap atau dalam bahasa Inggris.' };
                return { items: items.slice(0, 18) };
            }
            catch (e) {
                return { items: [], error: (e && e.ytMsg) || 'Pencarian YouTube gagal. Cek koneksi internet.' };
            }
        }
        // Steam: coba beberapa variasi kata kunci sampai ada hasil, urutkan yang paling mirip, lalu ambil semua trailernya
        let apps = [];
        for (const v of qVariants(q)) {
            const s = await jfetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=US`);
            apps = (s.items || []).filter((x) => x && x.id && x.type !== 'sub' && x.type !== 'bundle');
            if (apps.length)
                break;
        }
        // Hanya game yang namanya benar-benar cocok (supaya game non-Steam tidak mendapat trailer game lain yang namanya cuma mirip)
        apps = apps.filter(a => simScore(a.name, q) >= 2 || d.jac(a.name, q) >= 0.6).sort((a, b) => simScore(b.name, q) - simScore(a.name, q)).slice(0, 5);
        if (!apps.length)
            return { items: [], note: 'Game tidak ditemukan di Steam. Coba tab YouTube, atau tulis nama game dalam bahasa Inggris.' };
        const det = await Promise.all(apps.map(a => jfetch(`https://store.steampowered.com/api/appdetails?appids=${a.id}&l=english`).then(o => (o[a.id] || {}).data || null).catch(() => null)));
        const fmts = new Set();
        let anyMovie = false;
        det.forEach((x, k) => {
            if (!x)
                return;
            for (const m of (x.movies || []).slice(0, 4)) {
                anyMovie = true;
                Object.keys(m || {}).forEach(x => { if (!['id', 'name', 'thumbnail', 'highlight'].includes(x))
                    fmts.add(x); });
                const u = steamMovieSources(m);
                if (!u.hi && !u.lo && !u.dash && !u.hls && !u.av1)
                    continue;
                items.push({ id: `st${apps[k].id}-${m.id}`, title: x.name || apps[k].name, sub: m.name || 'Trailer', thumb: toHttps(m.thumbnail || x.header_image || ''), hi: u.hi, lo: u.lo || u.hi, dash: u.dash, hls: u.hls, av1: u.av1, src: 'steam' });
            }
        });
        if (!items.length) {
            return { items, note: anyMovie
                    ? `Game ditemukan di Steam, tetapi format trailernya belum didukung (${[...fmts].join(', ') || 'tidak dikenal'}).`
                    : `Game ditemukan di Steam (${apps[0].name}), tetapi Steam tidak menyimpan trailer untuk game ini.` };
        }
        return { items: items.slice(0, 18) };
    }
    // Unduh satu berkas dengan laporan progres; dihentikan bila lebih besar dari batas
    async function vidDownload(u, name, onP) {
        if (!vidUrlOk(u))
            throw new Error('url');
        const ac = new AbortController();
        let idle = setTimeout(() => ac.abort(), 20000); // server tidak menjawab
        const poke = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), 25000); }; // unduhan macet tanpa data
        const f = path.join(d.bgDir(), name), tmp = f + '.part';
        let got = 0, last = -1;
        try {
            const r = await fetch(u, { headers: UA, signal: ac.signal });
            if (!r.ok || !r.body)
                throw new Error(String(r.status));
            const total = Number(r.headers.get('content-length')) || 0;
            if (total > VID_HARD_MB * 1048576)
                throw new Error('besar');
            poke();
            const rs = Readable.fromWeb(r.body);
            rs.on('data', (c) => {
                poke();
                got += c.length;
                if (got > VID_HARD_MB * 1048576)
                    rs.destroy(new Error('besar'));
                const p = total ? Math.min(99, Math.round(got / total * 100)) : 0;
                if (onP && p !== last) {
                    last = p;
                    onP(p, got, total);
                }
            });
            await pipeline(rs, fs.createWriteStream(tmp));
            fs.renameSync(tmp, f);
        }
        catch (e) {
            try {
                fs.unlinkSync(tmp);
            }
            catch { }
            throw e;
        }
        finally {
            clearTimeout(idle);
        }
        return pathToFileURL(f).href;
    }
    // Unduh daftar segmen berurutan dan gabungkan jadi satu berkas MP4
    async function vidDownloadSegs(urls, name, onP) {
        if (urls.length === 1)
            return vidDownload(urls[0], name, onP); // satu berkas utuh: cukup diunduh sebagai aliran
        const f = path.join(d.bgDir(), name), tmp = f + '.part', ws = fs.createWriteStream(tmp);
        ws.on('error', () => { });
        let got = 0;
        const grab = async (u) => {
            if (!vidUrlOk(u))
                throw new Error('url');
            for (let k = 0;; k++) {
                try {
                    const r = await fetch(u, { headers: UA, signal: sig(60000) });
                    if (!r.ok)
                        throw new Error(String(r.status));
                    return Buffer.from(await r.arrayBuffer());
                }
                catch (e) {
                    if (k >= 1)
                        throw e;
                }
            }
        };
        try {
            for (let i = 0; i < urls.length; i += 4) { // 4 segmen diunduh bersamaan, ditulis berurutan (jauh lebih cepat daripada satu-satu)
                const bufs = await Promise.all(urls.slice(i, i + 4).map(grab));
                for (const b of bufs) {
                    got += b.length;
                    if (got > VID_HARD_MB * 1048576)
                        throw new Error('besar');
                    if (!ws.write(b))
                        await new Promise(res => ws.once('drain', () => res()));
                }
                if (onP)
                    onP(Math.min(99, Math.round(Math.min(i + 4, urls.length) / urls.length * 100)), got, 0);
            }
            await new Promise((res, rej) => { ws.once('error', rej); ws.end(() => res()); });
            fs.renameSync(tmp, f);
        }
        catch (e) {
            try {
                ws.destroy();
            }
            catch { }
            try {
                fs.unlinkSync(tmp);
            }
            catch { }
            throw e;
        }
        return pathToFileURL(f).href;
    }
    // Unduh trailer Steam apa pun formatnya (berkas langsung atau manifest) -> file:// URL, atau null kalau tidak bisa
    async function steamMovieDownload(m, base, q) {
        const s = steamMovieSources(m);
        let pk = null;
        try {
            pk = await pickDirect(s.hi, s.lo, q);
        }
        catch { }
        if (pk) {
            try {
                return await vidDownload(pk.url, `${base}${pk.url.includes('.webm') ? '.webm' : '.mp4'}`);
            }
            catch (e) {
                vidLog(`Berkas langsung gagal: ${pk.url} (${e && e.message})`);
                if (!s.dash && !s.hls && !s.av1)
                    return null;
            }
        }
        const r = await steamResolve(s, q);
        if (!r)
            return null;
        try {
            return await vidDownloadSegs(r.urls, `${base}.mp4`);
        }
        catch (e) {
            vidLog(`Unduh segmen gagal (${r.urls.length} segmen): ${e && e.message}`);
            return null;
        }
    }
    return { VID_HARD_MB, VID_H, vidUrlOk, toHttps, vidQ, jfetch, steamMovieSources, pickDirect, vidLog, steamResolve, qVariants, simScore, vidSearch, vidDownload, vidDownloadSegs, steamMovieDownload };
}
module.exports = { create };
