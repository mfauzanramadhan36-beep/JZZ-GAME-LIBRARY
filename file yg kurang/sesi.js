"use strict";
// Pelacak waktu main: sesi berjalan, game dari Steam/Epic, proses .exe, dan Roblox
const fs = require("fs");
const path = require("path");
function create(d) {
    // Sesi main berjalan: waktu dicatat tiap menit (bukan hanya saat game selesai) supaya tidak hilang kalau aplikasi ditutup/crash
    // dan sesi yang melewati tengah malam terbagi ke hari yang benar. Selisih besar (komputer tidur) dianggap 1 menit.
    const sessions = new Map(); // pid -> { id, t0, last }
    function sessionTick(pid, final, at) {
        const s = sessions.get(pid);
        if (!s)
            return -1;
        const now = Math.min(at || Date.now(), Date.now()), selang = Math.min(now - s.last, now - s.last > 90000 ? 60000 : 90000);
        if (selang > 0) {
            d.touch(s.id, selang);
            s.last = now;
        }
        if (final)
            sessions.delete(pid);
        return now - s.t0;
    }
    setInterval(() => { for (const pid of [...sessions.keys()])
        sessionTick(pid); }, 60000);
    // Riwayat sesi: waktu mulai dan lama tiap sesi main (maksimal 60 terakhir per game; sesi di bawah 30 detik diabaikan)
    function recordSession(id, t0, ms) {
        if (!(ms >= 30000))
            return;
        const l = d.load(), g = l.find(x => x.id == id);
        if (!g)
            return;
        if (g.hist && g.hist[0] && Math.abs(g.hist[0].s - t0) < 15000)
            return; // jangan tercatat dua kali
        g.hist = [{ s: t0, ms }, ...(g.hist || [])].slice(0, 60);
        d.save(l);
    }
    // Akhir sesi main (dipakai game .exe langsung maupun game yang dibuka lewat Steam/Epic)
    function sessionEnded(g, ms, at) {
        recordSession(g.id, (at || Date.now()) - ms, ms);
        d.gmUpdate();
        if (ms > 120000)
            d.stopBreak();
        d.kirim('refresh', d.load());
        if (ms >= 60000)
            d.kirim('session', { name: g.name, ms }); // ringkasan sesi main
    }
    // Game yang dibuka lewat Steam/Epic: launcher tidak memberi PID, jadi cukup pantau apakah game-nya sedang berjalan
    const STORE = { steam: { name: 'Steam', scheme: 'steam' }, epic: { name: 'Epic Games Launcher', scheme: 'com.epicgames.launcher' } };
    const watchers = new Set(); // id game yang sesinya sedang dipantau
    function watchStore(g) {
        const key = 'st:' + g.id, t0 = Date.now();
        const step = d.launchers.createTracker([g.dir], 0, t0); // proses di folder game (dan turunannya) ikut dihitung, jadi game yang punya launcher sendiri tetap terdeteksi
        let started = false, miss = 0, busy = false, alive = t0;
        watchers.add(g.id);
        const stop = () => { clearInterval(iv); watchers.delete(g.id); };
        const iv = setInterval(async () => {
            if (busy)
                return;
            busy = true;
            let run = null;
            try {
                run = await d.launchers.isRunning(g, step);
            }
            catch { }
            busy = false;
            if (run === null)
                return; // daftar proses gagal dibaca: jangan anggap game sudah ditutup
            if (run) {
                miss = 0;
                alive = Date.now();
                if (!started) {
                    started = true;
                    sessions.set(key, { id: g.id, t0: Date.now(), last: Date.now() });
                    d.startBreak(g.name);
                    d.gmUpdate();
                }
            }
            else if (started) {
                if (++miss >= 3) {
                    stop();
                    const ms = sessionTick(key, true, alive);
                    if (ms >= 0)
                        sessionEnded(g, ms, alive);
                } // 3x berturut-turut tidak terdeteksi = game sudah ditutup
            }
            else if (Date.now() - t0 > 15 * 60000)
                stop(); // game tidak pernah muncul (dibatalkan, atau launcher masih memperbarui)
        }, g.store === 'steam' ? 5000 : 8000);
    }
    // Game .exe langsung (termasuk yang exe-nya hanya launcher): pantau proses yang dibuka, semua proses turunannya, dan proses lain
    // dari folder game. Sesi baru berakhir kalau semuanya sudah tertutup, jadi launcher yang membuka game lalu menutup dirinya
    // tidak lagi dianggap "game sudah selesai".
    function watchProcs(g, rootPid, exitedAt) {
        if (isRobloxGame(g))
            return; // Roblox punya pemantau sendiri (watchRoblox), supaya tidak terhitung dua kali
        if (watchers.has(g.id))
            return; // game ini sudah dipantau (misalnya tombol Main ditekan dua kali)
        const key = 'pr:' + g.id, t0 = Date.now();
        const step = d.launchers.createTracker([path.dirname(g.exe), g.dir], rootPid, t0);
        let miss = 0, fails = 0, seen = false, alive = t0, timer;
        watchers.add(g.id);
        sessions.set(key, { id: g.id, t0, last: t0 });
        const finish = (at) => { clearTimeout(timer); watchers.delete(g.id); const ms = sessionTick(key, true, at); if (ms >= 0)
            sessionEnded(g, ms, at); };
        const tick = async () => {
            let procs = null;
            try {
                procs = await d.launchers.listProcs();
            }
            catch { }
            if (!procs) {
                // daftar proses tidak bisa dibaca (PowerShell diblokir, dll): setelah beberapa kali gagal, pakai waktu berhentinya proses awal
                const ex = exitedAt();
                if (++fails >= 3 && ex)
                    return finish(ex);
            }
            else {
                fails = 0;
                const r = step(procs);
                if (r.total > 1)
                    seen = true;
                if (r.alive > 0) {
                    miss = 0;
                    alive = Date.now();
                }
                else {
                    // exe awal yang langsung berhenti tanpa ada proses lain = kemungkinan launcher yang menyerahkan ke game: beri waktu lebih lama
                    const grace = (seen || Date.now() - t0 > 30000) ? 3 : 12;
                    if (++miss >= grace)
                        return finish(alive);
                }
            }
            timer = setTimeout(tick, 5000);
        };
        timer = setTimeout(tick, 1500);
    }
    // ===== Roblox: dipantau terus, dibuka dari mana pun (kartu game, pintasan desktop, atau tombol Play di website) =====
    const linkTarget = (f) => /\.lnk$/i.test(f) ? (l => `${l.target} ${l.args}`)(d.pintasan(f)) : fs.readFileSync(f, 'utf8');
    const isRobloxGame = (g) => d.roblox.isRoblox(g, linkTarget);
    let rbx = null, rbxBusy = false; // { g, key, miss, alive } selama Roblox berjalan
    async function watchRoblox() {
        if (rbxBusy || process.platform !== 'win32')
            return;
        rbxBusy = true;
        try {
            // kalau ada beberapa entri Roblox, waktu masuk ke yang terakhir dibuka
            const g = rbx ? rbx.g : d.load().filter(isRobloxGame).sort((a, b) => (b.last || 0) - (a.last || 0))[0];
            if (!g)
                return;
            const run = await d.roblox.isRunning();
            if (run === null)
                return;
            if (run) {
                if (!rbx) {
                    if (Date.now() - (g.last || 0) > 3 * 60000)
                        d.touch(g.id); // dibuka dari luar aplikasi: hitung sebagai satu kali main
                    rbx = { g, key: 'rbx:' + g.id, miss: 0, alive: Date.now() };
                    sessions.set(rbx.key, { id: g.id, t0: Date.now(), last: Date.now() });
                    d.startBreak(g.name);
                    d.gmUpdate();
                }
                rbx.miss = 0;
                rbx.alive = Date.now();
            }
            else if (rbx && ++rbx.miss >= 3) {
                const { key, alive } = rbx;
                rbx = null;
                const ms = sessionTick(key, true, alive);
                if (ms >= 0)
                    sessionEnded(g, ms, alive);
            }
        }
        finally {
            rbxBusy = false;
        }
    }
    setInterval(() => { watchRoblox().catch(() => { }); }, 5000);
    return { sessions, sessionTick, recordSession, watchers, watchStore, watchProcs, isRobloxGame, STORE };
}
module.exports = { create };
