"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const readText = (f) => {
    const b = fs.readFileSync(f);
    if (b.length > 1024 * 1024)
        return '';
    let t;
    if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF)
        t = b.toString('utf8', 3);
    else if (b[0] === 0xFF && b[1] === 0xFE)
        t = b.toString('utf16le', 2);
    else if (b[0] === 0xFE && b[1] === 0xFF)
        t = Buffer.from(b.subarray(2)).swap16().toString('utf16le');
    else {
        t = b.toString('utf8');
        if (t.includes('\uFFFD'))
            t = b.toString('latin1');
    }
    return t.replace(/\r\n?/g, '\n');
};
function findLyrics(t) {
    const base = String(t.path).replace(/\.[^./\\]+$/, '');
    for (const f of [t.lrc, base + '.lrc', base + '.txt']) {
        try {
            if (f && fs.existsSync(f)) {
                const text = readText(f);
                if (text.trim())
                    return { text, name: path.basename(f) };
            }
        }
        catch { }
    }
    return null;
}
// Cara utama: Rust (rust/src/locallyrics.rs). Kalau gagal, pakai findLyrics.
function findLyricsFast(t) {
    const bin = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
    try {
        return JSON.parse(cp.execFileSync(bin, ['locallyrics', String(t.path), String(t.lrc || '')], { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }));
    }
    catch {
        return findLyrics(t);
    }
}
module.exports = { readText, findLyrics, findLyricsFast };
