"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Pengenal suara SEMUA BAHASA, berjalan di komputer sendiri (offline, tanpa akun / kunci API): Whisper lewat whisper.cpp.
// Whisper mengenali sekitar 99 bahasa dan menebak bahasa yang diucapkan secara otomatis. Mesin (±8 MB) dan model suara
// (base ±150 MB, atau small ±470 MB yang lebih akurat) diunduh SEKALI ke folder data aplikasi, lalu dipakai tanpa internet.
// Modul ini murni Node (tanpa Electron) supaya mudah diuji.
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
const stream = require("stream");
const streamP = require("stream/promises");
const { execFile } = cp, { Readable } = stream, { pipeline } = streamP;
// Versi dipatok: rilis terbaru whisper.cpp tidak selalu menyertakan biner Windows.
const ZIP_URL = 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip';
const MODELS = { base: { file: 'ggml-base.bin', min: 1.3e8 }, small: { file: 'ggml-small.bin', min: 4.2e8 } };
const modelUrl = (f) => 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + f;
const DLL_MISSING = new Set([3221225781, 3221225595]); // 0xC0000135 / 0xC000007B: DLL tidak ada / tidak cocok (Visual C++ Redistributable)
// ---------- Ekstrak zip tanpa PowerShell (murni Node, hanya berkas yang dibutuhkan) ----------
// Expand-Archive sering gagal di Windows tertentu (kebijakan PowerShell, antivirus, nama pengguna berkarakter khusus),
// jadi zip dibaca langsung. Semua berkas diratakan ke satu folder (whisper-cli.exe dan DLL-nya harus sefolder).
function unzipNeeded(zipFile, destDir, want) {
    const zlib = require('zlib');
    const b = fs.readFileSync(zipFile);
    let e = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--)
        if (b.readUInt32LE(i) === 0x06054b50) {
            e = i;
            break;
        }
    if (e < 0)
        throw new Error('zip rusak (tidak ada direktori pusat)');
    const n = b.readUInt16LE(e + 10);
    let p = b.readUInt32LE(e + 16);
    fs.mkdirSync(destDir, { recursive: true });
    const out = [];
    for (let k = 0; k < n; k++) {
        if (b.readUInt32LE(p) !== 0x02014b50)
            throw new Error('zip rusak (entri tidak valid)');
        const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
        const name = b.toString('utf8', p + 46, p + 46 + nl);
        p += 46 + nl + el + cl;
        const base = path.basename(name.replace(/\\/g, '/'));
        if (!base || name.endsWith('/') || !want(base))
            continue;
        if (b.readUInt32LE(lo) !== 0x04034b50)
            throw new Error('zip rusak (header lokal)');
        const ds = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28), raw = b.subarray(ds, ds + csize);
        const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
        if (!data)
            throw new Error('metode kompresi ' + method + ' tidak didukung');
        const dest = path.join(destDir, base), tmp = dest + '.tmp';
        fs.writeFileSync(tmp, data);
        try {
            fs.unlinkSync(dest);
        }
        catch { }
        fs.renameSync(tmp, dest);
        out.push(base);
    }
    return out;
}
const needFile = (f) => /^whisper-cli\.exe$/i.test(f) || /\.dll$/i.test(f);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const fail = (sttMsg, code) => Object.assign(new Error(sttMsg), { sttMsg, code });
// ---------- Pembersih hasil (murni, bisa diuji) ----------
// Buang penanda bunyi non-ucapan seperti [BLANK_AUDIO], [Music], (musik), *tepuk tangan*.
function cleanText(raw) {
    return String(raw || '').replace(/\r/g, '').split('\n')
        .map((l) => l.replace(/\[[^\]]{0,40}\]|\*[^*]{0,40}\*|\((?:music|musik|silence|noise|applause|laughs?|laughter|inaudible)[^)]{0,30}\)/gi, ' ').replace(/\s+/g, ' ').trim())
        .filter(Boolean).join(' ').trim();
}
function parseLang(stderr) {
    const m = /auto-detected language:\s*([a-z]{2,3})\s*\(p\s*=\s*([\d.]+)\)/i.exec(String(stderr || ''));
    return m ? { lang: m[1].toLowerCase(), p: +m[2] } : { lang: '', p: 0 };
}
function create(opts) {
    const root = path.join(opts.dir, 'whisper'), rel = path.join(root, 'Release'), mdir = path.join(root, 'models');
    const cli = path.join(rel, 'whisper-cli.exe');
    const log = opts.log || ((_) => { });
    const MD = opts.models || MODELS, zipUrl = opts.zipUrl || ZIP_URL, mUrl = opts.modelUrl || modelUrl; // bisa diganti untuk pengujian
    const threads = Math.max(2, Math.min(8, (os.cpus() || []).length - 1 || 2));
    const ready = {}; // model -> true (sudah diperiksa pada sesi ini)
    async function fetchTo(url, dest, minBytes, onP, label) {
        const tmp = dest + '.part';
        let have = 0;
        try {
            have = fs.statSync(tmp).size;
        }
        catch { }
        const headers = { 'User-Agent': 'GameLibrary/1.0' };
        if (have > 0)
            headers.Range = 'bytes=' + have + '-';
        const r = await fetch(url, { headers, signal: AbortSignal.timeout(40 * 60000) });
        if (r.status === 416 && have >= minBytes) {
            fs.renameSync(tmp, dest);
            return;
        } // sisa unduhan sudah lengkap
        if (!(r.ok || r.status === 206) || !r.body)
            throw new Error('HTTP ' + r.status);
        const resume = r.status === 206 && have > 0;
        if (!resume)
            have = 0;
        const total = (+(r.headers.get('content-length') || 0)) + have;
        let got = have, last = -1;
        const rs = Readable.fromWeb(r.body);
        rs.on('data', (c) => { got += c.length; const p = total ? Math.min(99, Math.round(got / total * 100)) : 0; if (onP && p !== last) {
            last = p;
            onP(p, label, got, total);
        } });
        await pipeline(rs, fs.createWriteStream(tmp, { flags: resume ? 'a' : 'w' })); // bila gagal di tengah, sisa unduhan dilanjutkan lain kali
        if (fs.statSync(tmp).size < minBytes) {
            try {
                fs.unlinkSync(tmp);
            }
            catch { }
            throw new Error('berkas terlalu kecil');
        }
        fs.renameSync(tmp, dest);
    }
    const run = (bin, args, o = {}) => new Promise(res => {
        execFile(bin, args, { windowsHide: true, cwd: o.cwd || rel, timeout: o.timeout || 60000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (err, out, serr) => res({ err, out: String(out || ''), serr: String(serr || '') }));
    });
    const vcMsg = 'Mesin suara butuh “Microsoft Visual C++ Redistributable (x64)”. Pasang dari https://aka.ms/vs/17/release/vc_redist.x64.exe lalu coba lagi.';
    // Pasang mesin + model bila belum ada. onP(persen, teks, byteSekarang, byteTotal).
    async function ensure(model, onP) {
        if (process.platform !== 'win32')
            throw fail('Pengenal suara semua bahasa saat ini hanya tersedia di Windows.');
        const M = MD[model] || MD.base;
        if (ready[M.file] && fs.existsSync(cli))
            return;
        fs.mkdirSync(mdir, { recursive: true });
        if (!fs.existsSync(cli) || !fs.existsSync(path.join(rel, 'whisper.dll'))) {
            const zip = path.join(root, 'whisper.zip');
            try {
                await fetchTo(zipUrl, zip, 5e6, onP, 'Menyiapkan mesin suara (sekali saja)');
            }
            catch (e) {
                log('whisper.zip gagal diunduh: ' + e?.message);
                throw fail('Mesin suara belum bisa diunduh. Cek koneksi internet lalu coba lagi.');
            }
            let got = [];
            try {
                got = unzipNeeded(zip, rel, needFile);
            }
            catch (e) {
                log('Ekstrak mesin suara gagal: ' + e?.message);
                try {
                    fs.unlinkSync(zip);
                }
                catch { }
                throw fail('Mesin suara gagal dipasang (berkas unduhan rusak). Coba lagi; unduhan diulang dari awal.');
            }
            try {
                fs.unlinkSync(zip);
            }
            catch { }
            await sleep(1500); // beri waktu antivirus: berkas .exe baru sering dikarantina beberapa detik setelah ditulis
            if (!got.some(f => /^whisper-cli\.exe$/i.test(f)) || !fs.existsSync(cli) || !fs.existsSync(path.join(rel, 'whisper.dll'))) {
                log('Mesin suara hilang setelah diekstrak: ' + got.join(','));
                throw fail('Mesin suara terhapus setelah dipasang, kemungkinan oleh antivirus (Windows Security). Izinkan folder ' + root + ' di pengecualian antivirus, lalu coba lagi.', 'antivirus');
            }
        }
        const t = await run(cli, ['-h'], { timeout: 20000 }); // uji cepat: gagal total berarti DLL Visual C++ belum terpasang
        if (t.err && DLL_MISSING.has(t.err.code))
            throw fail(vcMsg, 'vcredist');
        const mp = path.join(mdir, M.file);
        if (!fs.existsSync(mp) || fs.statSync(mp).size < M.min) {
            try {
                await fetchTo(mUrl(M.file), mp, M.min, onP, 'Mengunduh model suara (sekali saja)');
            }
            catch (e) {
                log('Model suara gagal diunduh: ' + e?.message);
                throw fail('Model suara belum selesai diunduh. Cek koneksi internet lalu coba lagi (unduhan akan dilanjutkan).');
            }
        }
        ready[M.file] = true;
    }
    // wav: nama berkas di folder mesin (nama relatif ASCII, supaya aman untuk nama pengguna Windows yang memakai huruf khusus)
    async function transcribe({ wav, model, translate, prompt, lang }) {
        const M = MD[model] || MD.base;
        const args = ['-m', path.join('..', 'models', M.file), '-f', wav, '-l', lang || 'auto', '-nt', '-t', String(threads), '-bs', '3', '-bo', '3', '-sns']; // beam 3: lebih akurat untuk ucapan pendek, biayanya kecil
        if (translate)
            args.push('-tr'); // terjemahkan ke bahasa Inggris: perintah dalam bahasa apa pun bisa dipahami
        if (prompt)
            args.push('--prompt', String(prompt).slice(0, 400)); // petunjuk ejaan (nama game)
        const r = await run(cli, args, { timeout: 90000 });
        if (r.err && DLL_MISSING.has(r.err.code))
            throw fail(vcMsg, 'vcredist');
        if (r.err && !r.out.trim()) {
            log('whisper-cli gagal: ' + (r.serr || r.err.message).slice(-600));
            throw fail('Pengenal suara gagal memproses audio.');
        }
        return { text: cleanText(r.out), ...parseLang(r.serr) };
    }
    const wavPath = (name) => path.join(rel, name);
    return { ensure, transcribe, wavPath, dir: rel };
}
module.exports = { create, cleanText, parseLang, MODELS, unzipNeeded, needFile };
