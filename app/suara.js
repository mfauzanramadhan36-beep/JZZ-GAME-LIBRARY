"use strict";
// Suara antarmuka v2.8: potongan bunyi dari video milik pengguna (suara-data.js). Untuk pemakaian pribadi.
(() => {
    const buf = {}, now = {};
    let ready, lastMove = 0, hold = 0;
    function load() {
        return ready || (ready = Promise.all(Object.entries(SUARA_PS).map(async ([n, b]) => {
            buf[n] = await ac.decodeAudioData(Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer);
        })));
    }
    async function play(n, vol = .8) {
        if (mute || (performance.now() < hold && n !== 'error'))
            return;
        try {
            sEng();
            lastSnd = performance.now();
            await load();
            try {
                now[n]?.stop();
            }
            catch { }
            const s = ac.createBufferSource(), g = ac.createGain();
            s.buffer = buf[n] ?? null;
            g.gain.value = vol;
            s.connect(g).connect(ac.destination);
            s.start();
            now[n] = s;
        }
        catch { }
    }
    window.bunyiNotif = () => play('notif');
    const move = () => { if (performance.now() - lastMove < 60)
        return; lastMove = performance.now(); play('move', .7); };
    snd = (_f, d = .08) => { if (d < .07)
        move();
    else
        play('ok'); };
    sClick = k => { play(k === 'soft' ? 'toggle' : 'ok'); };
    document.addEventListener('click', e => {
        const b = e.target instanceof Element ? e.target.closest('button') : null;
        if (!b)
            return;
        if (b.id === 'play') {
            play('launch');
            hold = performance.now() + 600;
        }
        else if (/^(tutup|batal|kembali)/i.test((b.title || b.textContent || '').trim()))
            play('back');
    }, true);
    addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            if (!e.repeat)
                play('back');
        }
        else if (e.target instanceof Element && e.target.matches('input[type=text],input[type=search],input:not([type]),textarea') && (e.key.length === 1 || e.key === 'Backspace'))
            play('key', .45);
    }, true);
    addEventListener('gamepadconnected', () => play('notif'));
    // panel Pengaturan terbuka
    const st = document.getElementById('st');
    if (st) {
        let open = false;
        new MutationObserver(() => { const v = st.checkVisibility(); if (v && !open)
            play('panel'); open = v; }).observe(st, { attributes: true });
    }
})();
