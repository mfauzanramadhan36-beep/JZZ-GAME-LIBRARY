"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.create = create;
function create(d) {
    let timer = null;
    function stopBreak() {
        if (timer)
            clearInterval(timer);
        timer = null;
    }
    function startBreak(name) {
        stopBreak();
        const min = d.menit();
        if (!min)
            return;
        const mulai = Date.now();
        timer = setInterval(() => {
            const m = Math.round((Date.now() - mulai) / 60000);
            d.notifikasi('Waktunya istirahat sebentar', `Kamu sudah bermain ${name} sekitar ${m} menit.`);
        }, min * 60000);
    }
    return { startBreak, stopBreak };
}
