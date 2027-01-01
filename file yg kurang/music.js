"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Pembaca metadata lagu tanpa pustaka tambahan: judul, artis, album, dan sampul.
// Mendukung MP3 (ID3v2.2/2.3/2.4 dan ID3v1), FLAC, dan M4A/MP4. Format lain memakai nama file.
const fs = require("fs");
const path = require("path");
const AUDIO = /\.(mp3|wav|ogg|oga|opus|m4a|flac|aac)$/i;
const readAt = (fd, pos, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return n < len ? b.subarray(0, n) : b; };
const syncsafe = (b, p) => ((b[p] & 127) << 21) | ((b[p + 1] & 127) << 14) | ((b[p + 2] & 127) << 7) | (b[p + 3] & 127);
// Teks ID3: 0 = Latin-1, 1 = UTF-16 (BOM), 2 = UTF-16BE, 3 = UTF-8
function decode(buf, enc) {
    let s;
    if (enc === 1 || enc === 2) {
        let b = Buffer.from(buf);
        if (b[0] === 0xFE && b[1] === 0xFF)
            b = b.subarray(2).swap16();
        else if (b[0] === 0xFF && b[1] === 0xFE)
            b = b.subarray(2);
        else if (enc === 2)
            b = b.swap16();
        if (b.length % 2)
            b = b.subarray(0, b.length - 1);
        s = b.toString('utf16le');
    }
    else
        s = buf.toString(enc === 3 ? 'utf8' : 'latin1');
    return s.split('\u0000').map((x) => x.trim()).filter(Boolean).join(', ');
}
function skipTerm(b, p, enc) {
    if (enc === 1 || enc === 2) {
        while (p + 1 < b.length && !(b[p] === 0 && b[p + 1] === 0))
            p += 2;
        return p + 2;
    }
    while (p < b.length && b[p] !== 0)
        p++;
    return p + 1;
}
function id3v2(fd) {
    const head = readAt(fd, 0, 10);
    if (head.length < 10 || head.toString('latin1', 0, 3) !== 'ID3')
        return null;
    const ver = head[3], flags = head[5], size = syncsafe(head, 6);
    const body = readAt(fd, 10, Math.min(size, 16 * 1024 * 1024));
    let p = 0;
    if ((flags & 0x40) && ver >= 3 && body.length > 4)
        p = ver === 4 ? syncsafe(body, 0) : body.readUInt32BE(0) + 4;
    const idLen = ver === 2 ? 3 : 4, hLen = ver === 2 ? 6 : 10, out = {};
    let artType = -1;
    while (p + hLen <= body.length) {
        const id = body.toString('latin1', p, p + idLen);
        if (!/^[A-Z0-9]+$/.test(id))
            break;
        const fl = ver === 2 ? (body[p + 3] << 16) | (body[p + 4] << 8) | body[p + 5] : ver === 4 ? syncsafe(body, p + 4) : body.readUInt32BE(p + 4);
        const a = p + hLen, z = a + fl;
        if (fl <= 0 || z > body.length)
            break;
        const fr = body.subarray(a, z);
        const text = () => decode(fr.subarray(1), fr[0]);
        if (id === 'TIT2' || id === 'TT2')
            out.title = text();
        else if (id === 'TPE1' || id === 'TP1')
            out.artist = text();
        else if ((id === 'TPE2' || id === 'TP2') && !out.albumArtist)
            out.albumArtist = text();
        else if (id === 'TALB' || id === 'TAL')
            out.album = text();
        else if ((id === 'USLT' || id === 'ULT') && !out.lyrics && fr.length > 5) {
            try {
                const q = skipTerm(fr, 4, fr[0]);
                const lt = decode(fr.subarray(q), fr[0]);
                if (lt && lt.trim())
                    out.lyrics = lt;
            }
            catch { }
        }
        else if (id === 'APIC' || id === 'PIC') {
            const enc = fr[0];
            let q, type;
            if (id === 'PIC') {
                q = 5;
                type = fr[4];
            }
            else {
                let e = 1;
                while (e < fr.length && fr[e] !== 0)
                    e++;
                q = e + 2;
                type = fr[e + 1];
            }
            q = skipTerm(fr, q, enc);
            const data = fr.subarray(q);
            if (data.length > 64 && (artType < 0 || (type === 3 && artType !== 3))) {
                out.art = Buffer.from(data);
                artType = type;
            }
        }
        p = z;
    }
    if (!out.artist && out.albumArtist)
        out.artist = out.albumArtist;
    return out;
}
function id3v1(fd, size) {
    if (size < 128)
        return null;
    const b = readAt(fd, size - 128, 128);
    if (b.toString('latin1', 0, 3) !== 'TAG')
        return null;
    const f = (a, z) => b.toString('latin1', a, z).replace(/\u0000.*$/, '').trim();
    return { title: f(3, 33), artist: f(33, 63), album: f(63, 93) };
}
function flac(fd) {
    if (readAt(fd, 0, 4).toString('latin1') !== 'fLaC')
        return null;
    const out = {};
    let pos = 4;
    for (let g = 0; g < 64; g++) {
        const bh = readAt(fd, pos, 4);
        if (bh.length < 4)
            break;
        const last = bh[0] & 0x80, type = bh[0] & 0x7f, len = (bh[1] << 16) | (bh[2] << 8) | bh[3];
        pos += 4;
        if (type === 4 && len < 4 * 1024 * 1024) {
            const b = readAt(fd, pos, len);
            let p = 4 + b.readUInt32LE(0);
            const n = b.readUInt32LE(p);
            p += 4;
            for (let k = 0; k < n && p + 4 <= b.length; k++) {
                const l = b.readUInt32LE(p);
                p += 4;
                const s = b.toString('utf8', p, p + l);
                p += l;
                const e = s.indexOf('=');
                if (e < 0)
                    continue;
                const key = s.slice(0, e).toUpperCase(), val = s.slice(e + 1).trim();
                if (key === 'TITLE')
                    out.title = val;
                else if (key === 'ARTIST')
                    out.artist = out.artist ? out.artist + ', ' + val : val;
                else if (key === 'ALBUM')
                    out.album = val;
                else if ((key === 'LYRICS' || key === 'UNSYNCEDLYRICS' || key === 'UNSYNCED LYRICS') && val)
                    out.lyrics = val;
                else if (key === 'ALBUMARTIST' && !out.albumArtist)
                    out.albumArtist = val;
            }
        }
        else if (type === 6 && len < 16 * 1024 * 1024 && !out.art) {
            const b = readAt(fd, pos, len);
            let p = 8 + b.readUInt32BE(4);
            p += 4 + b.readUInt32BE(p) + 16;
            const dl = b.readUInt32BE(p);
            p += 4;
            if (dl > 64)
                out.art = Buffer.from(b.subarray(p, p + dl));
        }
        pos += len;
        if (last)
            break;
    }
    if (!out.artist && out.albumArtist)
        out.artist = out.albumArtist;
    return out;
}
function findBox(buf, type, from = 0) {
    let p = from;
    while (p + 8 <= buf.length) {
        const s = buf.readUInt32BE(p);
        if (s < 8)
            break;
        if (buf.toString('latin1', p + 4, p + 8) === type)
            return buf.subarray(p + 8, Math.min(p + s, buf.length));
        p += s;
    }
    return null;
}
function mp4(fd, size) {
    let pos = 0;
    for (let g = 0; g < 300 && pos + 8 <= size; g++) {
        const h = readAt(fd, pos, 16);
        let bs = h.readUInt32BE(0), hl = 8;
        const type = h.toString('latin1', 4, 8);
        if (bs === 1) {
            bs = Number(h.readBigUInt64BE(8));
            hl = 16;
        }
        else if (bs === 0)
            bs = size - pos;
        if (type === 'moov' && bs < 64 * 1024 * 1024) {
            const moov = readAt(fd, pos + hl, bs - hl), udta = findBox(moov, 'udta');
            let meta = udta && findBox(udta, 'meta');
            if (!meta)
                return null;
            meta = meta.subarray(meta.toString('latin1', 4, 8) === 'hdlr' ? 0 : 4);
            const ilst = findBox(meta, 'ilst');
            if (!ilst)
                return null;
            const out = {};
            let p = 0;
            while (p + 8 <= ilst.length) {
                const s = ilst.readUInt32BE(p);
                if (s < 8)
                    break;
                const t = ilst.toString('latin1', p + 4, p + 8), item = ilst.subarray(p + 8, p + s), d = findBox(item, 'data');
                if (d && d.length > 8) {
                    const payload = d.subarray(8);
                    if (t === '\u00a9nam')
                        out.title = payload.toString('utf8').trim();
                    else if (t === '\u00a9ART')
                        out.artist = payload.toString('utf8').trim();
                    else if (t === 'aART' && !out.albumArtist)
                        out.albumArtist = payload.toString('utf8').trim();
                    else if (t === '\u00a9alb')
                        out.album = payload.toString('utf8').trim();
                    else if (t === '\u00a9lyr')
                        out.lyrics = payload.toString('utf8').trim();
                    else if (t === 'covr' && payload.length > 64)
                        out.art = Buffer.from(payload);
                }
                p += s;
            }
            if (!out.artist && out.albumArtist)
                out.artist = out.albumArtist;
            return out;
        }
        if (bs < 8)
            break;
        pos += bs;
    }
    return null;
}
const folderArtCache = new Map();
function folderArt(dir) {
    if (folderArtCache.has(dir))
        return folderArtCache.get(dir);
    let buf = null;
    try {
        const names = fs.readdirSync(dir);
        for (const base of ['cover', 'folder', 'front', 'album', 'albumart', 'albumartsmall']) {
            const hit = names.find((n) => n.toLowerCase().startsWith(base + '.') && /\.(jpe?g|png)$/i.test(n));
            if (hit) {
                const st = fs.statSync(path.join(dir, hit));
                if (st.size < 12 * 1024 * 1024) {
                    buf = fs.readFileSync(path.join(dir, hit));
                    break;
                }
            }
        }
    }
    catch { }
    folderArtCache.set(dir, buf);
    return buf;
}
function titleFromName(file) {
    let n = path.basename(file).replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    n = n.replace(/^\d{1,3}\s*[.\-)]\s*/, '').trim() || n;
    const m = /^(.+?)\s+-\s+(.+)$/.exec(n);
    return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: n };
}
// Cara utama: Rust (rust/src/tags.rs). Kalau gagal, pakai readTagsJs.
function readTags(file) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        const t = JSON.parse(require('child_process').execFileSync(bin, ['tags', file], { windowsHide: true, timeout: 15000, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }));
        if (t.art)
            t.art = Buffer.from(t.art, 'base64');
        return t;
    }
    catch {
        return readTagsJs(file);
    }
}
// Banyak lagu dalam satu panggilan Rust. Hasilnya berurutan sesuai daftar files.
function readMany(files) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    return new Promise(resolve => {
        const fallback = () => resolve(files.map(readTagsJs));
        const child = require('child_process').execFile(bin, ['tags-batch'], { windowsHide: true, timeout: 60000, maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' }, (err, out) => {
            try {
                const lines = String(out).split('\n').filter(Boolean);
                if (err || lines.length !== files.length)
                    return fallback();
                resolve(lines.map((line) => { const t = JSON.parse(line); if (t.art)
                    t.art = Buffer.from(t.art, 'base64'); return t; }));
            }
            catch {
                fallback();
            }
        });
        child.stdin.on('error', () => { });
        child.stdin.end(files.join('\n') + '\n');
    });
}
function readTagsJs(file) {
    let fd;
    try {
        fd = fs.openSync(file, 'r');
        const size = fs.fstatSync(fd).size, ext = path.extname(file).toLowerCase();
        let tg = null;
        if (ext === '.flac')
            tg = flac(fd);
        else if (ext === '.m4a' || ext === '.mp4')
            tg = mp4(fd, size);
        if (!tg)
            tg = id3v2(fd);
        if (!tg && ext === '.mp3')
            tg = id3v1(fd, size);
        tg = tg || {};
        if (!tg.art) {
            const fa = folderArt(path.dirname(file));
            if (fa)
                tg.art = fa;
        }
        return tg;
    }
    catch {
        return {};
    }
    finally {
        if (fd !== undefined)
            try {
                fs.closeSync(fd);
            }
            catch { }
    }
}
// Cari semua file lagu di dalam folder (maks. kedalaman 8, maks. 5000 file)
// Cara utama: Rust (rust/src/music.rs). Kalau gagal, pakai scanDirJs.
function scanDir(root, max = 5000) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        return require('child_process').execFileSync(bin, ['music', root, String(max)], { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' })
            .split('\n').filter(Boolean);
    }
    catch {
        return scanDirJs(root, max);
    }
}
function scanDirJs(root, max) {
    const out = [];
    (function walk(d, depth) {
        if (out.length >= max || depth > 8)
            return;
        let items;
        try {
            items = fs.readdirSync(d, { withFileTypes: true });
        }
        catch {
            return;
        }
        items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        for (const it of items) {
            if (out.length >= max)
                return;
            if (it.name.startsWith('.'))
                continue;
            const p = path.join(d, it.name);
            if (it.isDirectory())
                walk(p, depth + 1);
            else if (AUDIO.test(it.name))
                out.push(p);
        }
    })(root, 0);
    return out;
}
module.exports = { AUDIO, readTags, readMany, scanDir, titleFromName };
