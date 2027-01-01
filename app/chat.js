// Chat antar pemain JZZ Game Library lewat server sendiri (lihat folder ChatServer).
// Modul ini tidak bergantung pada Electron supaya mudah diuji: create({ file, version, emit, notify, unfocused }).
'use strict';
Object.defineProperty(exports, "__esModule", { value: true });
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAXMSG = 500;
const normId = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const newId = () => { const b = crypto.randomBytes(8); let s = ''; for (const x of b)
    s += ALPH[x % 32]; return s; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const avOk = (x) => { const v = String(x || ''); return v.length <= 12000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(v) ? v : ''; };
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
function create({ file, version, emit = () => { }, notify = () => { }, unfocused = () => true, lan = null }) {
    let S = { cfg: null, friends: {}, msgs: {}, unread: {} };
    try {
        const j = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (j && typeof j === 'object')
            S = { cfg: j.cfg || null, friends: j.friends || {}, msgs: j.msgs || {}, unread: j.unread || {} };
    }
    catch { }
    let wt = null;
    const save = () => { if (wt)
        return; wt = setTimeout(() => { wt = null; flush(); }, 600); };
    const flush = () => { try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file + '.tmp', JSON.stringify(S));
        fs.renameSync(file + '.tmp', file);
    }
    catch { } };
    let conn = 'off', err = '', run = 0, ctl = null, active = '';
    let lanUrl = ''; // alamat server hasil pencarian otomatis (mode Wi-Fi)
    const isLan = () => !!(S.cfg && S.cfg.lan && lan);
    const configured = () => !!(S.cfg && S.cfg.id && S.cfg.secret && (isLan() || S.cfg.url));
    const base = () => isLan() ? lanUrl : String(S.cfg.url).replace(/\/+$/, '');
    function snapshot() {
        const fr = Object.entries(S.friends).map(([id, f]) => {
            const m = S.msgs[id] || [], last = m.length ? m[m.length - 1] : null;
            return { id, name: f.name || id, avatar: avOk(f.avatar), ver: f.ver || '', st: f.st, online: !!f.online, unread: S.unread[id] || 0, last: last ? { t: last.t, ts: last.ts, m: last.m } : null, at: f.at || 0 };
        });
        const unread = fr.reduce((a, f) => a + (f.st === 'ok' ? f.unread : 0) + (f.st === 'got' ? 1 : 0), 0);
        return { on: configured(), conn, err, ver: version, me: S.cfg ? { id: S.cfg.id, name: S.cfg.name, avatar: avOk(S.cfg.avatar), url: isLan() ? '' : S.cfg.url, lan: isLan(), lanHost: isLan() && lan.isHost(), lanUrls: isLan() && lan.isHost() ? lan.addresses() : [], hasKey: !!S.cfg.key } : null, friends: fr, unread };
    }
    const pushState = () => emit('chatEv', { t: 'state', st: snapshot() });
    const setConn = (c, e) => { if (conn !== c || err !== (e || '')) {
        conn = c;
        err = e || '';
        pushState();
    } };
    async function api(p, b) {
        const r = await fetch(base() + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Id': S.cfg.id, 'X-Key': S.cfg.secret, 'X-Srv': S.cfg.key || '' }, body: JSON.stringify(b || {}), signal: AbortSignal.timeout(12000) });
        let j = {};
        try {
            j = await r.json();
        }
        catch { }
        if (!r.ok)
            throw Object.assign(new Error(j.error || ('http ' + r.status)), { code: j.error || 'http', status: r.status, data: j });
        return j;
    }
    const fatal = (c) => c === 'badkey' || c === 'badauth';
    const errText = (c) => ({ badkey: 'Kunci server salah.', badauth: 'Akun chat ditolak server. Atur ulang chat.', full: 'Server penuh.', slow: 'Terlalu cepat, tunggu sebentar.', nolan: 'Belum menemukan teman di Wi-Fi ini. Mencari lagi…' }[c || ''] || 'Tidak bisa terhubung ke server.');
    // ---------- teman ----------
    function upsert(p, st) {
        const id = normId(p.id);
        if (!id || id === S.cfg.id)
            return null;
        const f = S.friends[id] || (S.friends[id] = { st: st || 'sent', at: Date.now() });
        if (p.name != null)
            f.name = p.name;
        if (p.avatar != null)
            f.avatar = avOk(p.avatar);
        if (p.ver != null)
            f.ver = p.ver;
        if (p.online != null)
            f.online = !!p.online;
        if (st)
            f.st = st;
        return f;
    }
    function onHello(d) {
        const seen = new Set();
        for (const p of d.friends || []) {
            const id = normId(p.id);
            seen.add(id);
            const mine = S.friends[id];
            if (p.mutual)
                upsert(p, 'ok');
            else if (mine && mine.st === 'sent')
                upsert(p, 'sent');
            else if (mine && mine.st === 'ok')
                upsert(p, 'sent');
        }
        for (const p of d.incoming || []) {
            const id = normId(p.id);
            seen.add(id);
            const mine = S.friends[id];
            if (!mine || mine.st === 'got')
                upsert(p, 'got');
        }
        for (const [id, f] of Object.entries(S.friends))
            if (!seen.has(id) && f.st === 'got')
                delete S.friends[id]; // permintaan sudah dibatalkan pengirimnya
        for (const f of Object.values(S.friends))
            if (!f.st)
                f.st = 'ok';
        save();
        pushState();
    }
    function addMsg(id, m) {
        const a = S.msgs[id] || (S.msgs[id] = []);
        if (m.c && a.some(x => x.c === m.c))
            return false;
        a.push(m);
        if (a.length > MAXMSG)
            a.splice(0, a.length - MAXMSG);
        return true;
    }
    const onMsg = (d) => {
        const id = normId(d.from), f = S.friends[id];
        if (!f || f.st !== 'ok')
            return;
        const m = { c: clip(d.cid, 40) || ('r' + Date.now()), m: 0, t: String(d.text || '').slice(0, 2000), ts: +d.ts || Date.now() };
        if (!addMsg(id, m))
            return;
        const here = active === id && !unfocused();
        if (!here)
            S.unread[id] = (S.unread[id] || 0) + 1;
        save();
        emit('chatEv', { t: 'msg', id, msg: m, name: f.name, here });
        pushState();
        if (!here && unfocused())
            notify(f.name || 'Chat', m.t.slice(0, 120), id);
    };
    const onEvent = (ev, d) => {
        if (ev === 'hello')
            onHello(d);
        else if (ev === 'msg')
            onMsg(d);
        else if (ev === 'friendreq') {
            const f = S.friends[normId(d.id)];
            if (!f || f.st === 'got') {
                upsert(d, 'got');
                save();
                pushState();
                emit('chatEv', { t: 'req', name: d.name });
                if (unfocused())
                    notify('Permintaan pertemanan', (d.name || 'Seseorang') + ' ingin berteman di chat.', '');
            }
        }
        else if (ev === 'friendacc') {
            upsert(d, 'ok');
            save();
            pushState();
            emit('chatEv', { t: 'acc', name: d.name });
        }
        else if (ev === 'friendrm') {
            const id = normId(d.id), f = S.friends[id];
            if (f) {
                if (f.st === 'ok') {
                    f.st = 'sent';
                    f.online = false;
                }
                else
                    delete S.friends[id];
                save();
                pushState();
            }
        }
        else if (ev === 'presence') {
            const f = S.friends[normId(d.id)];
            if (f) {
                upsert(d, f.st === 'sent' ? 'ok' : null);
                save();
                pushState();
            }
        } // presence hanya dikirim ke teman yang saling menambahkan
        else if (ev === 'typing')
            emit('chatEv', { t: 'typing', id: normId(d.id) });
        else if (ev === 'dlv') {
            const a = S.msgs[normId(d.to)] || [];
            const m = a.find(x => x.c === d.cid);
            if (m && m.m === 1 && m.s !== 'd') {
                m.s = 'd';
                save();
                emit('chatEv', { t: 'up', id: normId(d.to), c: m.c, s: 'd' });
            }
        }
    };
    // ---------- koneksi (SSE lewat fetch) ----------
    async function stream(tok) {
        ctl = new AbortController();
        const res = await fetch(base() + '/api/stream', { headers: { 'X-Id': S.cfg.id, 'X-Key': S.cfg.secret, 'X-Srv': S.cfg.key || '' }, signal: ctl.signal });
        if (!res.ok) {
            let j = {};
            try {
                j = await res.json();
            }
            catch { }
            throw Object.assign(new Error(j.error || 'http'), { code: j.error || 'http' });
        }
        let idle = Date.now(), buf = '', ev = '', data = '', first = true;
        const wd = setInterval(() => { if (Date.now() - idle > 70000) {
            try {
                ctl.abort();
            }
            catch { }
        } }, 10000);
        try {
            const dec = new TextDecoder();
            for await (const chunk of res.body) {
                if (tok !== run)
                    return;
                idle = Date.now();
                buf += dec.decode(chunk, { stream: true });
                let k;
                while ((k = buf.indexOf('\n')) >= 0) {
                    const line = buf.slice(0, k).replace(/\r$/, '');
                    buf = buf.slice(k + 1);
                    if (line === '') {
                        if (ev && data) {
                            if (first) {
                                first = false;
                                setConn('on');
                            }
                            try {
                                onEvent(ev, JSON.parse(data));
                            }
                            catch { }
                        }
                        ev = '';
                        data = '';
                    }
                    else if (line.startsWith('event:'))
                        ev = line.slice(6).trim();
                    else if (line.startsWith('data:'))
                        data += line.slice(5).trim();
                }
            }
        }
        finally {
            clearInterval(wd);
        }
    }
    async function loop(tok) {
        let wait = 1500;
        while (tok === run) {
            try {
                setConn('connecting');
                if (isLan()) {
                    lanUrl = await lan.find();
                    if (tok !== run)
                        return;
                    if (!lanUrl)
                        throw Object.assign(new Error('nolan'), { code: 'nolan' });
                }
                await api('/api/hello', { name: S.cfg.name, avatar: avOk(S.cfg.avatar), ver: version });
                await api('/api/sync', { friends: Object.entries(S.friends).filter(([, f]) => f.st === 'ok' || f.st === 'sent').map(([id]) => id) });
                wait = 1500;
                flushQueue(tok);
                await stream(tok);
            }
            catch (x) {
                const e = x;
                if (tok !== run)
                    return;
                if (fatal(e.code)) {
                    setConn('err', errText(e.code));
                    run++;
                    return;
                }
                setConn('retry', errText(e.code));
            }
            if (tok !== run)
                return;
            for (const f of Object.values(S.friends))
                f.online = false;
            pushState();
            await sleep(wait);
            wait = Math.min(30000, Math.round(wait * 1.7));
        }
    }
    function start() { stop(); if (!configured()) {
        setConn('off');
        return;
    } const tok = ++run; loop(tok); }
    function stop() { run++; try {
        ctl && ctl.abort();
    }
    catch { } ctl = null; setConn('off'); }
    // ---------- kirim ----------
    async function sendOne(id, m) {
        try {
            const r = await api('/api/send', { to: id, text: m.t, cid: m.c, ts: m.ts });
            m.s = r.st === 'delivered' ? 'd' : 's';
        }
        catch (x) {
            const e = x;
            if (e.code === 'version')
                m.s = 'f', m.e = 'Versi aplikasi berbeda';
            else if (e.code === 'notfriend' || e.code === 'notfound')
                m.s = 'f', m.e = 'Dia belum menerima pertemanan';
            else if (e.code === 'slow')
                m.s = 'q';
            else if (e.status)
                m.s = 'f', m.e = 'Pesan ditolak server';
            else
                m.s = 'q'; // jaringan: coba lagi saat tersambung
        }
        save();
        emit('chatEv', { t: 'up', id, c: m.c, s: m.s, e: m.e || '' });
    }
    async function flushQueue(tok) {
        await sleep(800);
        for (const [id, a] of Object.entries(S.msgs))
            for (const m of a) {
                if (tok !== run)
                    return;
                if (m.m === 1 && m.s === 'q')
                    await sendOne(id, m);
            }
    }
    return {
        snapshot, start, stop, flush,
        configured,
        setup(c) {
            c = c || {};
            if (c.mode === 'lan') {
                if (!lan)
                    return { error: 'Mode Wi-Fi tidak tersedia.' };
                const old = S.cfg || {};
                if (old.url && !old.lan) {
                    S.friends = {};
                    S.msgs = {};
                    S.unread = {};
                }
                S.cfg = { lan: true, url: '', key: '', name: clip(c.name, 24) || 'Pemain', avatar: avOk(c.avatar == null ? old.avatar : c.avatar), id: old.id || newId(), secret: old.secret || crypto.randomBytes(24).toString('hex') };
                save();
                flush();
                start();
                return { ok: true };
            }
            let url = clip(c.url, 200).replace(/\/+$/, '');
            if (url && !/^https?:\/\//i.test(url))
                url = 'https://' + url;
            if (!url)
                return { error: 'Isi alamat server dulu.' };
            try {
                new URL(url);
            }
            catch {
                return { error: 'Alamat server tidak valid.' };
            }
            const old = S.cfg || {};
            const key = c.key == null ? (old.key || '') : clip(c.key, 128);
            const changed = old.lan || old.url !== url || (old.key || '') !== key;
            S.cfg = { url, key, name: clip(c.name, 24) || 'Pemain', avatar: avOk(c.avatar == null ? old.avatar : c.avatar), id: old.id || newId(), secret: old.secret || crypto.randomBytes(24).toString('hex') };
            if (changed && (old.url || old.lan)) {
                S.friends = {};
                S.msgs = {};
                S.unread = {};
            }
            save();
            flush();
            start();
            return { ok: true };
        },
        reset() { stop(); S = { cfg: null, friends: {}, msgs: {}, unread: {} }; flush(); pushState(); return { ok: true }; },
        msgs(id) { return (S.msgs[normId(id)] || []).slice(-300); },
        focus(id) { active = normId(id); if (active && S.unread[active]) {
            S.unread[active] = 0;
            save();
            pushState();
        } },
        async send(to, text) {
            to = normId(to);
            const f = S.friends[to];
            text = String(text == null ? '' : text).replace(/\r\n?/g, '\n').slice(0, 2000);
            if (!configured() || !f || f.st !== 'ok' || !text.trim())
                return { error: 'Tidak bisa mengirim.' };
            const m = { c: 'm' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), m: 1, t: text, ts: Date.now(), s: 'q' };
            addMsg(to, m);
            save();
            emit('chatEv', { t: 'msg', id: to, msg: m, mine: true });
            if (conn === 'on')
                await sendOne(to, m);
            return { ok: true, c: m.c };
        },
        async retry(to, cid) { const m = (S.msgs[normId(to)] || []).find(x => x.c === cid); if (m && m.m === 1 && m.s === 'f') {
            m.s = 'q';
            delete m.e;
            await sendOne(normId(to), m);
        } return { ok: true }; },
        typing(to) { if (conn === 'on')
            api('/api/typing', { to: normId(to) }).catch(() => { }); },
        async nearby() {
            if (!configured() || !isLan())
                return { error: 'Mode Wi-Fi belum aktif.' };
            if (conn !== 'on')
                return { error: 'Belum tersambung. Tunggu sebentar.' };
            try {
                const r = await api('/api/nearby', {});
                return { ok: true, users: (r.users || []).map((u) => ({ id: u.id, name: u.name, avatar: avOk(u.avatar), ver: u.ver || '', rel: u.rel || '', sameVer: u.ver === version })), ver: version };
            }
            catch (x) {
                const e = x;
                return { error: e.status ? errText(e.code) : 'Tidak bisa terhubung ke server.' };
            }
        },
        async lookup(code) {
            if (!configured())
                return { error: 'Chat belum diatur.' };
            const id = normId(code);
            if (id.length !== 8)
                return { error: 'Kode teman harus 8 karakter.' };
            if (id === S.cfg.id)
                return { error: 'Itu kode kamu sendiri.' };
            try {
                const r = await api('/api/lookup', { code: id });
                return { ok: true, user: r, sameVer: r.ver === version };
            }
            catch (x) {
                const e = x;
                return { error: e.code === 'notfound' ? 'Kode tidak ditemukan di server ini. Temanmu harus memakai alamat server yang sama dengan kamu dan sudah tersambung sekali. Alamat localhost hanya jalan di laptop sendiri.' : (e.status ? errText(e.code) : 'Tidak bisa terhubung ke server.') };
            }
        },
        async add(code) {
            const id = normId(code);
            try {
                const r = await api('/api/friend/add', { code: id });
                upsert(r, r.mutual ? 'ok' : 'sent');
                save();
                pushState();
                return { ok: true, mutual: !!r.mutual };
            }
            catch (x) {
                const e = x;
                return { error: e.code === 'version' ? 'Versi aplikasi kalian berbeda. Samakan versi dulu.' : e.code === 'notfound' ? 'Kode tidak ditemukan.' : e.status ? errText(e.code) : 'Tidak bisa terhubung ke server.' };
            }
        },
        async accept(code) {
            const id = normId(code);
            try {
                const r = await api('/api/friend/accept', { code: id });
                upsert(r, 'ok');
                save();
                pushState();
                return { ok: true };
            }
            catch (x) {
                const e = x;
                return { error: e.code === 'version' ? 'Versi aplikasi kalian berbeda. Samakan versi dulu.' : e.code === 'norequest' ? 'Permintaan sudah dibatalkan.' : 'Tidak bisa terhubung ke server.' };
            }
        },
        async remove(code, keepMsgs) {
            const id = normId(code);
            try {
                await api('/api/friend/remove', { code: id });
            }
            catch { }
            delete S.friends[id];
            delete S.unread[id];
            if (!keepMsgs)
                delete S.msgs[id];
            save();
            pushState();
            return { ok: true };
        }
    };
}
module.exports = { create, normId };
