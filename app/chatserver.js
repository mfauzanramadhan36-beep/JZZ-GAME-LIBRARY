// JZZ Chat Server: penghubung chat antar pemain JZZ Game Library.
// Tanpa library tambahan (hanya Node.js bawaan). Jalankan: node server.js
// Pengaturan lewat environment variable:
//   PORT       port (otomatis diisi oleh Render/Railway)
//   JZZ_KEY    kunci server (sangat disarankan): hanya aplikasi yang mengisi kunci sama yang bisa mendaftar
//   DATA_DIR   folder penyimpanan (bawaan ./data)
//   JZZ_NEARBY isi 1 untuk menyalakan daftar 'pemain di dekat' (khusus jaringan Wi-Fi sendiri)
// File ini juga dipakai aplikasi sebagai server Wi-Fi otomatis (lihat lan.js): require('./chatserver')(opsi).
'use strict';
Object.defineProperty(exports, "__esModule", { value: true });
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
function createServer(opsi) {
    const opt = opsi || {};
    const PORT = opt.port != null ? +opt.port : (+(process.env.PORT || 0) || 3000);
    const SRV_KEY = opt.key != null ? String(opt.key) : (process.env.JZZ_KEY || '');
    const DATA_DIR = opt.dataDir || process.env.DATA_DIR || path.join(__dirname, 'data');
    const NEARBY = !!opt.nearby || process.env.JZZ_NEARBY === '1';
    const FILE = path.join(DATA_DIR, 'state.json');
    const MAX_USERS = 5000, MAX_BODY = 20 * 1024, MAX_TEXT = 2000, QCAP = 300, QTTL = 14 * 864e5;
    const ID_RE = /^[A-Z2-9]{8}$/;
    const users = new Map(); // id -> { id, kh, name, avatar, ver, claims:Set }
    const queues = new Map(); // id -> [{ ts, ev, d }]
    const streams = new Map(); // id -> Set(res)
    let dirty = false;
    // ---------- penyimpanan sederhana (disimpan berkala; aman kalau hilang karena klien menyinkronkan ulang) ----------
    function load() {
        try {
            const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
            for (const u of j.users || [])
                users.set(u.id, { id: u.id, kh: u.kh, name: u.name, avatar: u.avatar, ver: u.ver, claims: new Set(u.claims || []) });
            for (const [id, q] of Object.entries(j.queues || {}))
                queues.set(id, q);
        }
        catch { }
    }
    function save() {
        if (!dirty)
            return;
        dirty = false;
        try {
            fs.mkdirSync(DATA_DIR, { recursive: true });
            const o = { users: [...users.values()].map(u => ({ id: u.id, kh: u.kh, name: u.name, avatar: u.avatar, ver: u.ver, claims: [...u.claims] })), queues: Object.fromEntries(queues) };
            fs.writeFileSync(FILE + '.tmp', JSON.stringify(o));
            fs.renameSync(FILE + '.tmp', FILE);
        }
        catch { }
    }
    const saveTimer = setInterval(save, 15000);
    saveTimer.unref();
    // ---------- util ----------
    const normId = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
    const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
    const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
    const avatarOf = (x) => { const v = String(x || ''); return v.length <= 12000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(v) ? v : ''; }; // foto kecil atau kosong
    const online = (id) => (streams.get(id) || new Set()).size > 0;
    const mutual = (a, b) => !!(a && b && a.claims.has(b.id) && b.claims.has(a.id));
    const pub = (u) => ({ id: u.id, name: u.name, avatar: u.avatar, ver: u.ver });
    const hits = new Map();
    function limit(key, max, ms) {
        const now = Date.now();
        let h = hits.get(key);
        if (!h || now - h.t > ms) {
            h = { t: now, n: 0 };
            hits.set(key, h);
        }
        return ++h.n > max;
    }
    const hitTimer = setInterval(() => { const now = Date.now(); for (const [k, h] of hits)
        if (now - h.t > 3600e3)
            hits.delete(k); }, 600e3);
    hitTimer.unref();
    // ---------- kirim event ----------
    function sse(res, ev, d) { try {
        res.write('event: ' + ev + '\ndata: ' + JSON.stringify(d) + '\n\n');
        return true;
    }
    catch {
        return false;
    } }
    function push(id, ev, d, queue = false) {
        const s = streams.get(id);
        if (s && s.size) {
            for (const r of s)
                sse(r, ev, d);
            return true;
        }
        if (queue) {
            const q = queues.get(id) || [];
            q.push({ ts: Date.now(), ev, d });
            while (q.length > QCAP)
                q.shift();
            queues.set(id, q);
            dirty = true;
        }
        return false;
    }
    function presence(u) {
        const o = online(u.id);
        for (const fid of u.claims) {
            const f = users.get(fid);
            if (f && mutual(u, f))
                push(fid, 'presence', { ...pub(u), online: o });
        }
    }
    // ---------- http ----------
    function body(req) {
        return new Promise((res, rej) => {
            let n = 0;
            const ch = [];
            req.on('data', (c) => { n += c.length; if (n > MAX_BODY) {
                rej(Object.assign(new Error('big'), { status: 413, code: 'toobig' }));
                req.destroy();
            }
            else
                ch.push(c); });
            req.on('end', () => { try {
                res(ch.length ? JSON.parse(Buffer.concat(ch).toString('utf8')) : {});
            }
            catch {
                rej(Object.assign(new Error('json'), { status: 400, code: 'badjson' }));
            } });
            req.on('error', rej);
        });
    }
    const out = (res, st, o) => { const b = JSON.stringify(o); res.writeHead(st, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(b); };
    const fail = (st, code) => Object.assign(new Error(code), { status: st, code });
    function auth(req, allowNew) {
        if (SRV_KEY && !eq(req.headers['x-srv'] || '', SRV_KEY))
            throw fail(403, 'badkey');
        const id = normId(req.headers['x-id']), key = String(req.headers['x-key'] || '');
        if (!ID_RE.test(id) || key.length < 16 || key.length > 128)
            throw fail(401, 'badauth');
        const u = users.get(id);
        if (!u) {
            if (allowNew)
                return { id, key, fresh: true };
            throw fail(401, 'unknown');
        }
        if (!eq(sha(key), u.kh))
            throw fail(401, 'badauth');
        return u;
    }
    const ip = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const routes = {
        async 'POST /api/hello'(req, res, b) {
            let u = auth(req, true);
            if (u.fresh) {
                if (users.size >= MAX_USERS)
                    throw fail(503, 'full');
                if (limit('reg:' + ip(req), 30, 3600e3))
                    throw fail(429, 'slow');
                u = { id: u.id, kh: sha(u.key), name: '', avatar: '', ver: '', claims: new Set() };
                users.set(u.id, u);
            }
            const wasName = u.name + u.avatar + u.ver;
            u.name = clean(b.name, 24) || 'Pemain';
            u.avatar = avatarOf(b.avatar);
            u.ver = clean(b.ver, 24);
            if (wasName !== u.name + u.avatar + u.ver) {
                dirty = true;
                presence(u);
            }
            out(res, 200, { ok: true, id: u.id });
        },
        async 'POST /api/sync'(req, res, b) {
            const u = auth(req);
            u.claims = new Set((Array.isArray(b.friends) ? b.friends : []).slice(0, 500).map(normId).filter(x => ID_RE.test(x) && x !== u.id));
            dirty = true;
            out(res, 200, { ok: true });
        },
        async 'POST /api/lookup'(req, res, b) {
            const u = auth(req);
            if (limit('lk:' + u.id, 20, 60e3))
                throw fail(429, 'slow');
            const t = users.get(normId(b.code));
            if (!t || t.id === u.id)
                throw fail(404, 'notfound');
            out(res, 200, { ...pub(t), online: online(t.id) });
        },
        async 'POST /api/friend/add'(req, res, b) {
            const u = auth(req);
            if (limit('fa:' + u.id, 20, 60e3))
                throw fail(429, 'slow');
            const t = users.get(normId(b.code));
            if (!t || t.id === u.id)
                throw fail(404, 'notfound');
            if (u.ver !== t.ver)
                throw fail(409, 'version');
            u.claims.add(t.id);
            dirty = true;
            if (mutual(u, t)) {
                push(t.id, 'friendacc', pub(u), true);
                out(res, 200, { ok: true, mutual: true, ...pub(t), online: online(t.id) });
                return;
            }
            push(t.id, 'friendreq', pub(u), true);
            out(res, 200, { ok: true, mutual: false, ...pub(t), online: online(t.id) });
        },
        async 'POST /api/friend/accept'(req, res, b) {
            const u = auth(req);
            const t = users.get(normId(b.code));
            if (!t || !t.claims.has(u.id))
                throw fail(404, 'norequest');
            if (u.ver !== t.ver)
                throw fail(409, 'version');
            u.claims.add(t.id);
            dirty = true;
            push(t.id, 'friendacc', pub(u), true);
            out(res, 200, { ok: true, ...pub(t), online: online(t.id) });
        },
        async 'POST /api/friend/remove'(req, res, b) {
            const u = auth(req);
            const id = normId(b.code);
            u.claims.delete(id);
            dirty = true;
            if (users.has(id))
                push(id, 'friendrm', { id: u.id }, true);
            out(res, 200, { ok: true });
        },
        async 'POST /api/send'(req, res, b) {
            const u = auth(req);
            if (limit('sd:' + u.id, 25, 10e3))
                throw fail(429, 'slow');
            const t = users.get(normId(b.to));
            if (!t)
                throw fail(404, 'notfound');
            if (!mutual(u, t))
                throw fail(403, 'notfriend');
            if (u.ver !== t.ver)
                throw fail(409, 'version');
            const text = String(b.text == null ? '' : b.text).replace(/\r\n?/g, '\n').slice(0, MAX_TEXT);
            if (!text.trim())
                throw fail(400, 'empty');
            const cid = clean(b.cid, 40), ts = Date.now();
            const now = push(t.id, 'msg', { from: u.id, text, cid, ts }, true);
            out(res, 200, { ok: true, st: now ? 'delivered' : 'queued', ts });
        },
        async 'POST /api/typing'(req, res, b) {
            const u = auth(req);
            const t = users.get(normId(b.to));
            if (t && mutual(u, t) && !limit('ty:' + u.id, 30, 10e3))
                push(t.id, 'typing', { id: u.id });
            out(res, 200, { ok: true });
        },
        async 'GET /api/stream'(req, res) {
            const u = auth(req);
            res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
            res.write(': ok\n\n');
            const set = streams.get(u.id) || new Set();
            streams.set(u.id, set);
            set.add(res);
            if (set.size === 1)
                presence(u);
            // gambaran awal: teman (saling) dan permintaan masuk
            const fr = [], inc = [];
            for (const fid of u.claims) {
                const f = users.get(fid);
                if (f && mutual(u, f))
                    fr.push({ ...pub(f), online: online(fid), mutual: true });
                else if (f)
                    fr.push({ ...pub(f), online: false, mutual: false });
            }
            for (const x of users.values())
                if (x.claims.has(u.id) && !u.claims.has(x.id))
                    inc.push(pub(x));
            sse(res, 'hello', { friends: fr, incoming: inc.slice(0, 100) });
            const q = queues.get(u.id) || [];
            queues.delete(u.id);
            if (q.length)
                dirty = true;
            const keep = Date.now() - QTTL;
            for (const e of q) {
                if (e.ts < keep)
                    continue;
                sse(res, e.ev, e.d);
                if (e.ev === 'msg' && e.d.cid)
                    push(e.d.from, 'dlv', { to: u.id, cid: e.d.cid });
            }
            const hb = setInterval(() => { try {
                res.write(': ping\n\n');
            }
            catch { } }, 20000);
            req.on('close', () => { clearInterval(hb); set.delete(res); if (!set.size) {
                streams.delete(u.id);
                presence(u);
            } });
        },
        async 'POST /api/nearby'(req, res) {
            const u = auth(req);
            if (!NEARBY)
                throw fail(404, 'notfound');
            if (limit('nb:' + u.id, 60, 60e3))
                throw fail(429, 'slow');
            const list = [];
            for (const t of users.values()) {
                if (t.id === u.id || !online(t.id))
                    continue;
                list.push({ ...pub(t), rel: mutual(u, t) ? 'ok' : u.claims.has(t.id) ? 'sent' : t.claims.has(u.id) ? 'got' : '' });
                if (list.length >= 60)
                    break;
            }
            out(res, 200, { users: list });
        },
        async 'GET /api/ping'(req, res) { out(res, 200, { ok: true, app: 'jzz-chat', v: 1, nearby: NEARBY }); },
        async 'GET /'(req, res) { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('JZZ Chat Server OK\n'); }
    };
    const server = http.createServer(async (req, res) => {
        const url = (req.url || '/').split('?')[0];
        const h = routes[req.method + ' ' + url];
        if (!h) {
            out(res, 404, { error: 'notfound' });
            return;
        }
        try {
            await h(req, res, req.method === 'POST' ? await body(req) : {});
        }
        catch (x) {
            const e = x;
            if (!res.headersSent)
                out(res, e.status || 500, { error: e.code || 'server' });
            else
                try {
                    res.end();
                }
                catch { }
        }
    });
    server.keepAliveTimeout = 65000;
    load();
    server.saveNow = () => { dirty = true; save(); };
    server.shutdown = () => { clearInterval(saveTimer); clearInterval(hitTimer); server.saveNow(); try {
        server.closeAllConnections();
    }
    catch { } try {
        server.close();
    }
    catch { } };
    server.jzzPort = PORT;
    server.jzzKey = SRV_KEY;
    return server;
}
module.exports = createServer;
if (require.main === module) {
    const srv = createServer();
    srv.listen(srv.jzzPort, () => console.log('JZZ Chat Server berjalan di port ' + srv.jzzPort + (srv.jzzKey ? ' (kunci server aktif)' : ' (TANPA kunci server: disarankan isi JZZ_KEY)')));
    for (const sig of ['SIGTERM', 'SIGINT'])
        process.on(sig, () => { srv.saveNow(); process.exit(0); });
}
