"use strict";
const path = require("path");
const cp = require("child_process");
const PC = { system: 'Info PC', memory: 'Pemakai RAM terbesar', power: 'Baterai dan daya', refresh: 'Refresh rate layar', gpu: 'Kartu grafis', uptime: 'Lama PC menyala', controller: 'Cek controller' };
const REPORTS = { arch: 'Cek 32/64-bit', types: 'Rincian isi folder', junk: 'Berkas sisa', dupes: 'Berkas kembar', recent: 'Berkas terbaru', snapshot: 'Catat kondisi folder', compare: 'Cek perubahan', folders: 'Folder terbesar', problems: 'Cek folder bermasalah' };
const program = (nama) => path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', nama);
function create(d) {
    function jalankan(nama, args, timeout, selesai) {
        return cp.execFile(program(nama), args, { windowsHide: true, timeout }, (err, out) => selesai(!!err, String(out)));
    }
    const cari = (id) => d.load().find(x => x.id == id);
    const folderGame = (g) => g.dir || d.ukuran.folderOf(g.exe);
    function disks() {
        const show = (detail) => d.tampil('Ruang disk', 'Sisa ruang penyimpanan', detail);
        jalankan('jzz-proc.exe', ['--disk'], 10000, (gagal, out) => {
            if (gagal)
                return show('jzz-proc.exe tidak bisa dijalankan.');
            const gb = (b) => (b / 1073741824).toFixed(1) + ' GB';
            show(out.trim().split(/\r?\n/).filter(Boolean).map(l => {
                const [drive, free, total] = l.split('|');
                return 'Drive ' + drive + ':  kosong ' + gb(+free) + ' dari ' + gb(+total);
            }).join('\n') || 'Tidak ada drive yang terbaca.');
        });
    }
    function pcInfo(kind) {
        if (!Object.prototype.hasOwnProperty.call(PC, kind))
            return;
        jalankan('jzz-proc.exe', ['--' + kind], 15000, (gagal, out) => d.tampil(PC[kind], PC[kind], gagal ? 'jzz-proc.exe tidak bisa dijalankan.' : out));
    }
    function health() {
        const list = d.load().filter(g => g.exe && !(g.store && !g.direct)); // game toko dijalankan lewat Steam/Epic
        const show = (detail) => d.tampil('Kesehatan game', 'Diperiksa: ' + list.length + ' game', detail);
        const child = jalankan('jzz-core.exe', ['health'], 60000, (gagal, out) => {
            if (gagal)
                return show('jzz-core.exe tidak bisa dijalankan.');
            const bad = out.split('\n').filter(Boolean).map(l => { const [i, why] = l.split('\t'); return list[+i].name + ': ' + why; });
            show(bad.length ? bad.join('\n') + '\n\nPakai "Ganti file .exe" untuk memperbaikinya.' : 'Semua sehat.');
        });
        child.stdin.on('error', () => { });
        child.stdin.end(list.map(g => g.exe).join('\n'));
    }
    function report(kind, id) {
        const g = cari(id);
        if (!g || !Object.prototype.hasOwnProperty.call(REPORTS, kind))
            return;
        const show = (detail) => d.tampil(REPORTS[kind], g.name, detail);
        if (kind === 'arch')
            return void jalankan('jzz-core.exe', [kind, g.exe], 20000, (gagal, out) => show(gagal ? 'File game tidak bisa dibaca atau bukan program .exe.' : out));
        const dir = folderGame(g);
        if (!dir)
            return show('Folder game tidak bisa ditentukan.');
        const args = kind === 'snapshot' || kind === 'compare'
            ? [kind, dir, path.join(d.dataDir(), 'snapshots', String(g.id).replace(/[^\w-]/g, '_') + '.txt')]
            : [kind, dir];
        jalankan('jzz-core.exe', args, 180000, (gagal, out) => show(gagal ? 'Gagal membaca folder, atau jzz-core.exe tidak bisa dijalankan.' : out));
    }
    function bigFiles(id) {
        const g = cari(id);
        if (!g)
            return;
        const show = (detail) => d.tampil('Berkas terbesar', g.name, detail);
        const dir = folderGame(g);
        if (!dir)
            return show('Folder game tidak bisa ditentukan.');
        jalankan('jzz-core.exe', ['biggest', dir], 60000, (gagal, out) => {
            if (gagal)
                return show('Gagal membaca folder, atau jzz-core.exe tidak bisa dijalankan.');
            show(out.split('\n').filter(Boolean).map(l => {
                const [size, file] = l.split('\t');
                return (+size / 1048576).toFixed(1) + ' MB  -  ' + path.relative(dir, file);
            }).join('\n') || 'Folder kosong.');
        });
    }
    // ukuran folder satu game (untuk tab Statistik)
    async function gameSize(id) {
        const g = cari(id);
        if (!g)
            return { why: 'game tidak ada' };
        try {
            let dir = g.store && g.dir ? g.dir : '';
            if (!dir && d.isRoblox(g) && process.env.LOCALAPPDATA)
                dir = path.join(process.env.LOCALAPPDATA, 'Roblox');
            if (!dir) {
                let exe = g.exe;
                if (/\.lnk$/i.test(exe))
                    exe = d.pintasan(exe).target;
                if (!/\.(exe|bat|cmd)$/i.test(exe))
                    return { why: 'pintasan, lokasi game tidak diketahui' };
                dir = d.ukuran.folderOf(exe);
            }
            if (!dir)
                return { why: 'exe ada di folder umum' };
            return { dir, ...(await d.ukuran.sizeOf(dir)) };
        }
        catch {
            return { why: 'folder tidak ditemukan' };
        }
    }
    return { disks, pcInfo, health, report, bigFiles, gameSize };
}
module.exports = { create };
