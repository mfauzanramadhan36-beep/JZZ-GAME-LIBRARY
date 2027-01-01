"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Trailer game dari YouTube (untuk game di luar Steam). Memakai yt-dlp (komponen resmi, diunduh sekali ke folder data aplikasi)
// untuk mencari dan mengunduh video. YouTube sekarang butuh runtime JavaScript (Deno) untuk membuka tautan videonya;
// Deno juga diunduh sekali dan dipakai otomatis. Modul ini murni Node (tanpa Electron) supaya mudah diuji.
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const stream = require("stream");
const streamP = require("stream/promises");
const { spawn, execFile } = cp, { Readable } = stream, { pipeline } = streamP;
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
const DENO_URL = 'https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip';
const ID_RE = /^[\w-]{11}$/;
// ---------- Pemeringkat hasil pencarian (murni, bisa diuji) ----------
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && w !== 'the');
const BAD = /\b(reaction|reacts?|review|walkthrough|tutorial|how to|fan ?made|parody|speed ?run|full game|let'?s play|lets play|ost|soundtrack|top \d+|tier list|explained|breakdown|ranking)\b|#shorts/i;
const GOOD = /\b(launch|announce(ment)?|reveal|release date|cinematic|gameplay|story|overview|official)\b/i;
function rankResults(entries, q) {
    const qw = words(q), out = [];
    for (const e of entries || []) {
        if (!e || !ID_RE.test(String(e.id || '')))
            continue;
        const dur = +(e.duration || 0);
        if (dur < 15 || dur > 900)
            continue; // bukan klip trailer (siaran langsung tidak punya durasi)
        const title = String(e.title || '');
        if (BAD.test(title))
            continue; // reaksi, ulasan, panduan, dll bukan trailer
        const tw = new Set(words(title));
        const cover = qw.length ? qw.filter(w => tw.has(w)).length / qw.length : 0;
        let score = cover * 3 + (/\btrailer\b/i.test(title) ? 1.5 : 0) + (/\bofficial\b/i.test(title) ? 0.5 : 0) + (GOOD.test(title) ? 0.3 : 0);
        if (/\b(teaser|trailer|reveal|announce)/i.test(title) && dur <= 300)
            score += 0.3;
        out.push({ e, cover, score, dur });
    }
    const strong = out.filter(x => x.cover >= 0.6 && x.score > 0).sort((a, b) => b.score - a.score);
    const list = strong.length ? strong : [];
    return list.map(({ e, dur }) => {
        const m = Math.floor(dur / 60), s = String(Math.round(dur % 60)).padStart(2, '0');
        const ch = e.channel || e.uploader || '';
        return { id: 'yt' + e.id, ytid: e.id, title: String(e.title || 'Trailer'), sub: `${ch ? ch + ' · ' : ''}${m}:${s}`, thumb: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`, src: 'youtube' };
    });
}
// Format pilihan: video saja (tanpa suara; latar tidak butuh suara dan ffmpeg tidak diperlukan), H.264 didahulukan karena paling ringan diputar.
const formatFor = (h) => `bv*[height<=${h}][vcodec^=avc1]/bv*[height<=${h}][vcodec^=vp09]/bv*[height<=${h}][vcodec!^=av01]/b[height<=${h}]`;
// Pesan yang mudah dipahami dari keluaran error yt-dlp
function explain(err) {
    const t = String(err || '');
    if (/larger than max-filesize|File is larger/i.test(t))
        return 'Videonya terlalu besar. Pilih yang lain atau turunkan kualitas unduhan.';
    if (/Video unavailable|Private video|removed|not available in your country|blocked/i.test(t))
        return 'Video ini tidak tersedia (dihapus, privat, atau diblokir di wilayahmu). Pilih yang lain.';
    if (/Sign in to confirm|age|login/i.test(t))
        return 'YouTube meminta login untuk video ini. Pilih video lain.';
    if (/Requested format is not available/i.test(t))
        return 'Kualitas yang diminta tidak tersedia untuk video ini. Coba kualitas lain atau video lain.';
    if (/resolve|getaddrinfo|Network is unreachable|timed out|Connection/i.test(t))
        return 'Tidak bisa terhubung ke YouTube. Cek koneksi internet.';
    return 'Gagal mengunduh dari YouTube. Coba lagi atau pilih video lain. (Catatan teknis: vid-debug.log di folder data aplikasi.)';
}
function create(opts) {
    const dir = opts.dir; // folder komponen (userData\tools)
    const log = opts.log || ((_) => { });
    const exe = path.join(dir, 'yt-dlp.exe'), deno = path.join(dir, 'deno.exe');
    let updated = false, prep = null;
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
    async function fetchTo(url, dest, minBytes, onP, label) {
        const tmp = dest + '.part';
        try {
            const r = await fetch(url, { headers: { 'User-Agent': 'GameLibrary/1.0' }, signal: AbortSignal.timeout(10 * 60000) });
            if (!r.ok || !r.body)
                throw new Error('HTTP ' + r.status);
            const total = +(r.headers.get('content-length') || 0);
            let got = 0, last = -1;
            const rs = Readable.fromWeb(r.body);
            rs.on('data', (c) => { got += c.length; const p = total ? Math.min(99, Math.round(got / total * 100)) : 0; if (onP && p !== last) {
                last = p;
                onP(p, label);
            } });
            await pipeline(rs, fs.createWriteStream(tmp));
            if (fs.statSync(tmp).size < minBytes)
                throw new Error('berkas terlalu kecil');
            fs.renameSync(tmp, dest);
        }
        catch (e) {
            try {
                fs.unlinkSync(tmp);
            }
            catch { }
            throw e;
        }
    }
    const run = (bin, args, o = {}) => new Promise(res => {
        execFile(bin, args, { windowsHide: true, env, timeout: o.timeout || 60000, maxBuffer: 32 * 1024 * 1024, cwd: dir }, (err, out, serr) => res({ err, out: String(out || ''), serr: String(serr || '') }));
    });
    // Pasang komponen bila belum ada. onP(persen, teks) untuk laporan progres.
    async function ensure(onP, needJs) {
        if (process.platform !== 'win32')
            throw Object.assign(new Error('os'), { ytMsg: 'Trailer YouTube saat ini hanya tersedia di Windows.' });
        fs.mkdirSync(dir, { recursive: true });
        if (!fs.existsSync(exe) || fs.statSync(exe).size < 5e6) {
            try {
                await fetchTo(YTDLP_URL, exe, 5e6, onP, 'Menyiapkan komponen YouTube (sekali saja)');
            }
            catch (e) {
                log('yt-dlp gagal diunduh: ' + e?.message);
                throw Object.assign(e, { ytMsg: 'Komponen YouTube belum bisa diunduh. Cek koneksi internet lalu coba lagi.' });
            }
        }
        else if (!updated && Date.now() - fs.statSync(exe).mtimeMs > 14 * 864e5) {
            updated = true;
            await run(exe, ['-U'], { timeout: 120000 }); // YouTube sering berubah; komponen yang lama diperbarui otomatis
        }
        if (needJs && !fs.existsSync(deno)) {
            const zip = path.join(dir, 'deno.zip');
            try {
                await fetchTo(DENO_URL, zip, 5e6, onP, 'Menyiapkan pembuka tautan YouTube (sekali saja)');
                const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`], { timeout: 120000 });
                if (r.err || !fs.existsSync(deno))
                    throw new Error('Expand-Archive gagal: ' + (r.serr || r.err?.message));
            }
            catch (e) {
                log('deno gagal disiapkan: ' + e?.message);
            } // tidak fatal: yt-dlp tetap dicoba tanpa runtime
            try {
                fs.unlinkSync(zip);
            }
            catch { }
        }
    }
    const jsArgs = () => fs.existsSync(deno) ? ['--js-runtimes', 'deno:' + deno] : [];
    const common = ['--no-warnings', '--no-cache-dir'];
    async function search(q, n) {
        await (prep = prep || ensure(null, false)).catch((e) => { prep = null; throw e; });
        const r = await run(exe, [...common, '--flat-playlist', '-j', '--socket-timeout', '15', `ytsearch${n || 12}:${q} official trailer`], { timeout: 45000 });
        const entries = [];
        for (const line of r.out.split(/\r?\n/)) {
            if (!line.trim().startsWith('{'))
                continue;
            try {
                entries.push(JSON.parse(line));
            }
            catch { }
        }
        if (!entries.length) {
            if (r.err) {
                log('Pencarian YouTube gagal: ' + (r.serr || r.err.message || '').slice(0, 600));
                throw Object.assign(new Error('cari'), { ytMsg: explain(r.serr || r.err.message) });
            }
            return [];
        }
        return rankResults(entries, q);
    }
    // Unduh satu video -> path berkas. base = nama berkas tanpa ekstensi, h = tinggi maksimum, maxMB = batas ukuran.
    async function download(id, outDir, base, h, maxMB, onP) {
        if (!ID_RE.test(String(id)))
            throw Object.assign(new Error('id'), { ytMsg: 'Alamat video tidak dikenali.' });
        await ensure(onP, true);
        const attempt = () => new Promise(res => {
            const args = [...common, ...jsArgs(), '--no-playlist', '--no-part', '--no-mtime', '--newline', '--socket-timeout', '20', '--max-filesize', maxMB + 'M',
                '-f', formatFor(h), '--progress-template', 'download:YTP|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s',
                '-o', path.join(outDir, base + '.%(ext)s'), `https://www.youtube.com/watch?v=${id}`];
            const c = spawn(exe, args, { windowsHide: true, env, cwd: dir });
            let serr = '', last = -1;
            const to = setTimeout(() => { try {
                c.kill();
            }
            catch { } }, 10 * 60000);
            c.stdout.on('data', (d) => {
                for (const m of String(d).matchAll(/YTP\|(\d+|NA)\|(\d+|NA)\|(\d+|NA)/g)) {
                    const got = +m[1] || 0, tot = +m[2] || +m[3] || 0, p = tot ? Math.min(99, Math.round(got / tot * 100)) : 0;
                    if (onP && p !== last) {
                        last = p;
                        onP(p, '', got, tot);
                    }
                }
            });
            c.stderr.on('data', (d) => { serr = (serr + d).slice(-4000); });
            c.on('error', (e) => { clearTimeout(to); res({ code: -1, serr: String(e && e.message) }); });
            c.on('close', (code) => { clearTimeout(to); res({ code, serr }); });
        });
        let r = await attempt();
        if (r.code !== 0 && !/max-filesize|larger than/i.test(r.serr) && !/Video unavailable|Private video/i.test(r.serr) && !updated) {
            updated = true;
            log('Unduh YouTube gagal, memperbarui yt-dlp lalu mencoba lagi: ' + r.serr.slice(0, 400));
            await run(exe, ['-U'], { timeout: 120000 });
            r = await attempt();
        }
        const f = fs.readdirSync(outDir).filter((n) => n.startsWith(base + '.') && !/\.(part|ytdl)$/i.test(n)).map((n) => path.join(outDir, n))[0];
        if (r.code !== 0 || !f) {
            for (const n of fs.readdirSync(outDir))
                if (n.startsWith(base + '.')) {
                    try {
                        fs.unlinkSync(path.join(outDir, n));
                    }
                    catch { }
                }
            log('Unduh YouTube gagal: ' + r.serr.slice(0, 800));
            throw Object.assign(new Error('yt'), { ytMsg: explain(r.serr) });
        }
        return f;
    }
    return { search, download, ensure };
}
module.exports = { create, rankResults, formatFor, explain };
