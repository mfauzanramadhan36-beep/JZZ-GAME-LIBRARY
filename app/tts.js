"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Suara jawaban berbahasa Indonesia (mp3); disimpan di memori dan disk supaya bisa diputar ulang tanpa internet
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const dataUrl = (b) => 'data:audio/mpeg;base64,' + b.toString('base64');
function create(dir) {
    const cache = new Map();
    return async (input) => {
        const text = String(input || '').replace(/\s+/g, ' ').trim().slice(0, 180);
        if (!text)
            return null;
        const hit = cache.get(text);
        if (hit)
            return hit;
        const file = path.join(dir(), crypto.createHash('sha1').update(text).digest('hex') + '.mp3');
        try {
            const b = fs.readFileSync(file);
            if (b.length > 500) {
                const d = dataUrl(b);
                cache.set(text, d);
                return d;
            }
        }
        catch { }
        try {
            const r = await fetch('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=id&q=' + encodeURIComponent(text), {
                headers: { 'User-Agent': UA, Referer: 'https://translate.google.com/' }, signal: AbortSignal.timeout(3500)
            });
            if (!r.ok)
                return null;
            const b = Buffer.from(await r.arrayBuffer());
            if (b.length < 500)
                return null;
            try {
                fs.mkdirSync(dir(), { recursive: true });
                fs.writeFileSync(file, b);
            }
            catch { }
            const d = dataUrl(b);
            if (cache.size > 40)
                cache.clear();
            cache.set(text, d);
            return d;
        }
        catch {
            return null;
        }
    };
}
module.exports = { create };
