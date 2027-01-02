"use strict";
// Ukuran folder game. Murni Node supaya mudah diuji. Hanya membaca, tidak mengubah apa pun.
const fs = require("fs");
const path = require("path");
const SUB = /^(bin|binaries|x64|x86|win64|win32|shipping|retail)$/i; // exe sering berada di subfolder ini
const SHARED = /^(desktop|downloads|documents|program files|program files \(x86\)|programdata|appdata|local|roaming|windows|system32|games|common|steamapps|epic games)$/i;
// Folder utama game dari lokasi exe-nya; '' kalau folder itu dipakai bersama (ukurannya akan menyesatkan)
function folderOf(exe, home = require('os').homedir()) {
    let d = path.dirname(exe);
    while (SUB.test(path.basename(d)))
        d = path.dirname(d);
    if (path.dirname(d) === d || path.resolve(d) === path.resolve(home) || SHARED.test(path.basename(d)))
        return '';
    return d;
}
// Mesin Rust (folder rust/). Di aplikasi terpasang, .exe berada di luar app.asar.
const NATIVE = path.join(__dirname.replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked'), 'bin', process.platform === 'win32' ? 'jzz-core.exe' : 'jzz-core');
function sizeNative(dir, limit) {
    return new Promise((ok, fail) => {
        const { execFile } = require('child_process');
        execFile(NATIVE, ['size', dir, String(limit)], { windowsHide: true, timeout: 120000 }, (err, out) => {
            if (err)
                return fail(err);
            try {
                const r = JSON.parse(out);
                ok({ bytes: r.bytes, partial: r.partial });
            }
            catch (e) {
                fail(e);
            }
        });
    });
}
// Pakai Rust; kalau .exe tidak ada atau diblokir antivirus, kembali ke cara JavaScript
async function sizeOf(dir, limit = 400000) {
    try {
        return await sizeNative(dir, limit);
    }
    catch {
        return sizeJs(dir, limit);
    }
}
async function sizeJs(dir, limit = 400000) {
    let total = 0, n = 0;
    const stack = [dir];
    while (stack.length) {
        const d = stack.pop();
        let list;
        try {
            list = await fs.promises.readdir(d, { withFileTypes: true });
        }
        catch (e) {
            if (d === dir)
                throw e;
            continue;
        }
        for (const e of list) {
            const f = path.join(d, e.name);
            if (e.isDirectory())
                stack.push(f); // pintasan/junction tidak diikuti
            else if (e.isFile()) {
                try {
                    total += (await fs.promises.stat(f)).size;
                }
                catch { }
                if (++n > limit)
                    return { bytes: total, partial: true };
            }
        }
    }
    return { bytes: total, partial: false };
}
module.exports = { folderOf, sizeOf, sizeJs };
