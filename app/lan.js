// Chat satu Wi-Fi: aplikasi mencari server chat di jaringan yang sama lewat UDP broadcast.
// Kalau belum ada, aplikasi ini otomatis jadi "pusat chat" (menjalankan chatserver.js) dan menjawab pencarian dari yang lain.
// Tanpa Electron, tanpa library tambahan: create({ dataDir, ver }) -> { find, stop, isHost, addresses }.
'use strict';
const dgram = require("dgram");
const os = require("os");
const createServer = require('./chatserver');
const UDP_PORT = 47830, HTTP_PORT = 47831, MAGIC = 'JZZCHAT';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function addresses() {
    const out = [];
    for (const list of Object.values(os.networkInterfaces()))
        for (const i of list || [])
            if (i.family === 'IPv4' && !i.internal)
                out.push({ ip: i.address, mask: i.netmask });
    return out;
}
function broadcasts() {
    const set = new Set(['255.255.255.255', '127.0.0.1']);
    for (const { ip, mask } of addresses()) {
        const a = ip.split('.').map(Number), m = mask.split('.').map(Number);
        if (a.length === 4 && m.length === 4)
            set.add(a.map((x, k) => (x | (~m[k] & 255)) & 255).join('.'));
    }
    return [...set];
}
// Cari server chat di jaringan. Mengembalikan 'http://ip:port' atau ''.
function discover(ms = 1200) {
    return new Promise(resolve => {
        let done = false, sock;
        const finish = (v) => { if (done)
            return; done = true; try {
            sock.close();
        }
        catch { } resolve(v); };
        try {
            sock = dgram.createSocket('udp4');
        }
        catch {
            resolve('');
            return;
        }
        sock.on('error', () => finish(''));
        sock.on('message', (msg, r) => {
            const t = String(msg);
            if (!t.startsWith(MAGIC + '!'))
                return;
            try {
                const j = JSON.parse(t.slice(MAGIC.length + 1));
                if (j && j.t === 'jzz-chat' && +j.port > 0)
                    finish('http://' + r.address + ':' + (+j.port));
            }
            catch { }
        });
        sock.bind(0, () => {
            try {
                sock.setBroadcast(true);
            }
            catch { }
            const ping = () => { if (done)
                return; for (const b of broadcasts()) {
                try {
                    sock.send(Buffer.from(MAGIC + '?'), UDP_PORT, b);
                }
                catch { }
            } };
            ping();
            setTimeout(ping, 350);
            setTimeout(ping, 800);
            setTimeout(() => finish(''), ms);
        });
    });
}
function create({ dataDir, ver }) {
    let host = null, finding = null;
    async function becomeHost() {
        const sock = dgram.createSocket({ type: 'udp4', reuseAddr: false });
        await new Promise((ok, no) => { sock.once('error', no); sock.bind(UDP_PORT, () => { sock.removeListener('error', no); ok(); }); });
        sock.on('error', () => { });
        let srv;
        try {
            srv = createServer({ port: HTTP_PORT, key: '', dataDir, nearby: true });
            const s = srv;
            await new Promise((ok, no) => { s.once('error', no); s.listen(HTTP_PORT, () => { s.removeListener('error', no); ok(); }); });
        }
        catch (e) {
            try {
                sock.close();
            }
            catch { }
            try {
                srv && srv.shutdown();
            }
            catch { }
            throw e;
        }
        sock.on('message', (msg, r) => {
            if (String(msg) !== MAGIC + '?')
                return;
            try {
                sock.send(Buffer.from(MAGIC + '!' + JSON.stringify({ t: 'jzz-chat', port: HTTP_PORT, v: ver })), r.port, r.address);
            }
            catch { }
        });
        host = { sock, srv };
    }
    async function doFind() {
        let url = await discover(1200);
        if (url)
            return url;
        if (!host) {
            try {
                await becomeHost();
            }
            catch { }
            if (host)
                return 'http://127.0.0.1:' + HTTP_PORT;
            // kalah balapan: laptop lain baru saja jadi pusat chat
            for (let k = 0; k < 3; k++) {
                await sleep(700);
                url = await discover(1200);
                if (url)
                    return url;
            }
            return '';
        }
        return 'http://127.0.0.1:' + HTTP_PORT;
    }
    const find = () => finding || (finding = doFind().finally(() => { finding = null; }));
    function stop() {
        if (!host)
            return;
        const h = host;
        host = null;
        try {
            h.sock.close();
        }
        catch { }
        try {
            h.srv.shutdown();
        }
        catch { }
    }
    return { find, stop, isHost: () => !!host, addresses: () => addresses().map(a => 'http://' + a.ip + ':' + HTTP_PORT), HTTP_PORT, UDP_PORT };
}
module.exports = { create, discover, UDP_PORT, HTTP_PORT };
