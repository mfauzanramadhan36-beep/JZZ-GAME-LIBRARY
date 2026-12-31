"use strict";
// Riwayat game yang pernah ditambahkan, termasuk yang sudah dihapus dari library. Murni Node (tanpa Electron) supaya mudah diuji.
// Disimpan terpisah (gamehistory.json) agar menghapus game tidak menghapus catatannya. Game yang dihapus SEBELUM fitur ini ada
// dipulihkan dari berkas cadangan harian library (hanya nama dan info yang masih tersimpan di sana).
const fs = require("fs");
const path = require("path");
const keyOf = (g) => String((g && g.exe) || '').toLowerCase();
function create({ file, backupDirs, thumb }) {
    let data = null;
    let timer;
    const th = typeof thumb === 'function' ? thumb : () => '';
    const load = () => {
        if (data)
            return data;
        try {
            const j = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (j && j.items)
                data = j;
        }
        catch { }
        return data || (data = { v: 1, scanned: false, items: {} });
    };
    const write = () => {
        const t = file + '.tmp';
        try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(t, JSON.stringify(data));
            try {
                fs.renameSync(t, file);
            }
            catch {
                fs.copyFileSync(t, file);
                fs.unlinkSync(t);
            }
        }
        catch { }
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(write, 800); };
    const small = (c) => (typeof c === 'string' && c.startsWith('data:')) ? th(c) : '';
    // Game yang ada sekarang di library: dicatat (atau diperbarui) dan ditandai masih ada
    function note(list) {
        const d = load();
        let ch = false;
        for (const g of list || []) {
            const k = keyOf(g);
            if (!k || !g.name)
                continue;
            const e = d.items[k] || (d.items[k] = { key: k, name: g.name, exe: g.exe, added: g.added || Date.now() });
            if (e.removed || e.lost) {
                e.removed = null;
                e.lost = false;
                ch = true;
            }
            const up = { name: g.name, plays: g.plays || 0, ms: g.ms || 0, last: g.last || 0, cat: g.cat || '' };
            const rec = e;
            for (const f in up)
                if (rec[f] !== up[f]) {
                    rec[f] = up[f];
                    ch = true;
                }
            if (g.added && (!e.added || g.added < e.added)) {
                e.added = g.added;
                ch = true;
            }
            if (!e.thumb) {
                const t = small(g.cover);
                if (t) {
                    e.thumb = t;
                    ch = true;
                }
            }
            e.lastSeen = Date.now();
        }
        if (ch)
            later();
        else if (list && list.length)
            later();
    }
    // Game baru saja dihapus pengguna
    function removed(g) {
        const k = keyOf(g);
        if (!k)
            return;
        const d = load(), e = d.items[k] || (d.items[k] = { key: k, name: g.name, exe: g.exe, added: g.added || 0 });
        e.name = g.name;
        e.removed = Date.now();
        e.lost = false;
        e.plays = g.plays || e.plays || 0;
        e.ms = g.ms || e.ms || 0;
        e.last = g.last || e.last || 0;
        e.cat = g.cat || e.cat || '';
        e.log = g.log || e.log || {};
        e.hist = g.hist || e.hist || []; // waktu main per hari dan riwayat sesi tetap tersimpan untuk Statistik
        if (!e.thumb) {
            const t = small(g.cover);
            if (t)
                e.thumb = t;
        }
        clearTimeout(timer);
        write();
    }
    // File .exe diganti: catatan lama ikut pindah, supaya tidak dianggap game yang sudah dihapus
    function moved(oldExe, g) {
        const a = keyOf({ exe: oldExe }), b = keyOf(g);
        if (!a || !b || a === b)
            return;
        const d = load(), e = d.items[a];
        if (!e)
            return;
        d.items[b] = { ...d.items[b], ...e, key: b, exe: g.exe, removed: null, lost: false };
        delete d.items[a];
        clearTimeout(timer);
        write();
    }
    // Sekali jalan: cari game di cadangan lama yang tidak ada lagi di library dan belum tercatat
    function backfill(current) {
        const d = load();
        if (d.scanned)
            return 0;
        const have = new Set((current || []).map(keyOf));
        let n = 0;
        const files = [];
        for (const dir of (typeof backupDirs === 'function' ? backupDirs() : backupDirs || [])) {
            try {
                for (const f of fs.readdirSync(dir))
                    if (/^library-.*\.json$/.test(f))
                        files.push(path.join(dir, f));
            }
            catch { }
        }
        files.push(path.join(path.dirname(file), 'games.json.bak'));
        for (const f of files) {
            let list = null, mt = 0;
            try {
                list = JSON.parse(fs.readFileSync(f, 'utf8'));
                mt = fs.statSync(f).mtimeMs;
            }
            catch { }
            if (!Array.isArray(list))
                continue;
            for (const g of list) {
                const k = keyOf(g);
                if (!k || !g.name || have.has(k))
                    continue;
                const e = d.items[k];
                if (e) {
                    if (e.lost && mt > (e.lastSeen || 0))
                        e.lastSeen = mt;
                    continue;
                } // sudah dikenal
                d.items[k] = { key: k, name: g.name, exe: g.exe, added: g.added || 0, removed: null, lost: true, lastSeen: mt, plays: g.plays || 0, ms: g.ms || 0, last: g.last || 0, cat: g.cat || '', log: g.log || {}, hist: g.hist || [], thumb: small(g.cover) };
                n++;
            }
        }
        d.scanned = true;
        write();
        return n;
    }
    function list(current) {
        const d = load(), have = new Set((current || []).map(keyOf));
        return Object.values(d.items).map(({ ...e }) => ({ ...e, active: have.has(e.key) }))
            .sort((a, b) => (Number(a.active) - Number(b.active)) || ((b.removed || b.lastSeen || b.added || 0) - (a.removed || a.lastSeen || a.added || 0)));
    }
    // Game yang sudah tidak ada di library tetapi pernah dimainkan: waktu mainnya tetap dihitung di Statistik
    function ghosts(current) {
        const have = new Set((current || []).map(keyOf));
        return Object.values(load().items).filter(e => !have.has(e.key) && ((e.ms || 0) > 0 || (e.plays || 0) > 0))
            .map(e => ({ id: 'x:' + e.key, key: e.key, name: e.name, exe: e.exe, ms: e.ms || 0, plays: e.plays || 0, last: e.last || 0, log: e.log || {}, hist: e.hist || [], cover: e.thumb || '', ghost: true }));
    }
    function forget(k) { const d = load(); if (d.items[k]) {
        delete d.items[k];
        write();
    } }
    const get = (k) => load().items[k] || null;
    return { note, moved, removed, backfill, list, ghosts, forget, get, flush: write };
}
module.exports = { create, keyOf };
