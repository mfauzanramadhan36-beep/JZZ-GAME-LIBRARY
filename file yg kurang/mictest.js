"use strict";
// Pilih mikrofon + tes mikrofon. Pilihan dipakai oleh semua perekaman suara di aplikasi.
(() => {
    const md = navigator.mediaDevices;
    if (!md)
        return;
    const real = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => {
        const id = localStorage.getItem('micid');
        if (id && c && c.audio) {
            const a = c.audio === true ? {} : c.audio;
            try {
                return await real({ ...c, audio: { ...a, deviceId: { exact: id } } });
            }
            catch (x) {
                const e = x;
                if (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError')
                    throw e;
            } // mikrofon pilihan dicabut: pakai default
        }
        return real(c);
    };
    const vo = document.getElementById('vo'), fix = document.getElementById('vo-fix');
    if (!vo || !fix)
        return;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'lrb';
    open.textContent = 'Pilih & tes mikrofon';
    fix.after(open);
    const el = document.createElement('div');
    el.id = 'mct';
    el.hidden = true;
    el.innerHTML = `<style>#mct{position:fixed;inset:0;z-index:9100;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;color:#eee}#mct[hidden]{display:none}
#mct .box{width:min(520px,92vw);background:#14161c;border-radius:16px;padding:22px;display:flex;flex-direction:column;gap:12px}#mct select{padding:10px;background:#0b0d11;color:#eee;border:1px solid #333;border-radius:8px}
#mct .m{height:14px;background:#0b0d11;border-radius:7px;overflow:hidden}#mct .m i{display:block;height:100%;width:0;background:#2fbf6b}#mct .row{display:flex;gap:8px;flex-wrap:wrap}</style>
<div class="box"><h2 style="margin:0">Tes Mikrofon</h2><select aria-label="Pilih mikrofon"></select><div class="m"><i></i></div><div data-s></div>
<div class="row"><button class="lrb pri" data-a="rec">Rekam 3 detik lalu putar</button><button class="lrb" data-a="close">Selesai</button></div></div>`;
    document.body.append(el);
    const sel = el.querySelector('select'), bar = el.querySelector('.m i'), stat = el.querySelector('[data-s]'), rec = el.querySelector('[data-a=rec]');
    let s = null, ctx = null, raf = 0, peak = 0, t0 = 0, gen = 0;
    function stop() { gen++; cancelAnimationFrame(raf); try {
        s && s.getTracks().forEach(t => t.stop());
    }
    catch { } try {
        ctx && ctx.close();
    }
    catch { } s = ctx = null; }
    async function listen() {
        stop();
        const my = gen;
        peak = 0;
        t0 = performance.now();
        stat.textContent = 'Coba bicara…';
        let st;
        try {
            st = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        }
        catch (x) {
            const e = x;
            stat.textContent = e.name === 'NotAllowedError' ? 'Diblokir Windows. Buka Pengaturan > Privasi > Mikrofon, lalu izinkan aplikasi desktop.' : 'Mikrofon tidak bisa dibuka (' + e.name + ').';
            return;
        }
        if (my !== gen) {
            st.getTracks().forEach(t => t.stop());
            return;
        }
        s = st;
        const list = (await md.enumerateDevices()).filter(d => d.kind === 'audioinput'), now = st.getAudioTracks()[0].getSettings().deviceId;
        if (my !== gen)
            return;
        sel.replaceChildren(...list.map((d, n) => new Option(d.label || 'Mikrofon ' + (n + 1), d.deviceId, false, d.deviceId === (localStorage.getItem('micid') || now))));
        ctx = new AudioContext();
        ctx.resume();
        const an = ctx.createAnalyser(), buf = new Float32Array(1024);
        an.fftSize = 1024;
        ctx.createMediaStreamSource(st).connect(an);
        const tick = () => {
            an.getFloatTimeDomainData(buf);
            let m = 0;
            for (const v of buf)
                m = Math.max(m, Math.abs(v));
            peak = Math.max(peak, m);
            bar.style.width = Math.min(100, m * 250) + '%';
            if (performance.now() - t0 > 2500)
                stat.textContent = peak < .01 ? 'Tidak ada suara masuk. Pilih mikrofon lain di atas.' : peak < .06 ? 'Suara sangat pelan. Naikkan volume mikrofon di Pengaturan Windows.' : 'Mikrofon menangkap suara ✓';
            raf = requestAnimationFrame(tick);
        };
        tick();
    }
    function record() {
        if (!s)
            return;
        rec.disabled = true;
        rec.textContent = 'Merekam… bicara sekarang';
        const r = new MediaRecorder(s), parts = [];
        r.ondataavailable = e => parts.push(e.data);
        r.onstop = () => { rec.disabled = false; rec.textContent = 'Rekam 3 detik lalu putar'; if (parts.length) {
            const u = URL.createObjectURL(new Blob(parts)), a = new Audio(u);
            a.onended = () => URL.revokeObjectURL(u);
            a.play().catch(() => { });
        } };
        r.start();
        setTimeout(() => { if (r.state !== 'inactive')
            r.stop(); }, 3000);
    }
    sel.onchange = () => { localStorage.setItem('micid', sel.value); listen(); };
    open.onclick = e => { e.stopPropagation(); try {
        voiceClose();
    }
    catch { } el.hidden = false; listen(); };
    el.addEventListener('click', e => { const a = e.target.dataset.a; if (a === 'close') {
        stop();
        el.hidden = true;
    }
    else if (a === 'rec')
        record(); });
    addEventListener('keydown', e => { if (el.hidden)
        return; e.stopImmediatePropagation(); if (e.key === 'Escape') {
        stop();
        el.hidden = true;
    } }, true);
})();
