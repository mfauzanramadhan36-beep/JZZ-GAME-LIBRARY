"use strict";
// Tes gamepad: semua tombol, stik, pelatuk, dan getaran. Selama terbuka, navigasi aplikasi lewat gamepad dimatikan (window.gpTest).
(() => {
    const NAMES = ['A / ✕', 'B / ○', 'X / □', 'Y / △', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2', 'Select', 'Start', 'L3 (tekan stik kiri)', 'R3 (tekan stik kanan)', 'D-pad atas', 'D-pad bawah', 'D-pad kiri', 'D-pad kanan', 'Home'];
    const css = document.createElement('style');
    css.textContent = `#gpt{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;color:#eee}
#gpt[hidden]{display:none}#gpt .box{width:min(880px,94vw);max-height:90vh;overflow:auto;background:#14161c;border-radius:16px;padding:22px;display:flex;flex-direction:column;gap:14px}
#gpt .model{width:100%;max-width:600px;height:auto;align-self:center;flex:none;background:radial-gradient(closest-side,rgba(74,163,255,.14),transparent)}
#gpt [data-b] .k0{stroke:#5b6278;stroke-width:1.5;transition:fill .08s}#gpt [data-b] .sh{fill:#000;opacity:.45}#gpt [data-b] .ar{fill:#9aa3ba}
#gpt [data-b] text{fill:#e8ecf5;font:800 14px system-ui;text-anchor:middle;dominant-baseline:central;pointer-events:none}
#gpt .model .f[data-b="0"] text{fill:#7fb2ff}#gpt .model .f[data-b="1"] text{fill:#ff7b7b}#gpt .model .f[data-b="2"] text{fill:#f29be0}#gpt .model .f[data-b="3"] text{fill:#6fe6b0}
#gpt [data-b].ok .k0{stroke:#2fbf6b;stroke-width:2.5}
#gpt .model [data-b].on .k0{fill:#2fbf6b;stroke:#b6ffd4;filter:drop-shadow(0 0 7px #2fbf6b)}#gpt .model [data-b].on text{fill:#04160c}#gpt .model [data-b].on .ar{fill:#04160c}
#gpt .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}#gpt .btns{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
#gpt .k{border:1px solid #333;border-radius:10px;padding:9px 12px;font-size:13px;display:flex;justify-content:space-between;gap:8px}
#gpt .k.ok{border-color:#2fbf6b;color:#8ff0b6}#gpt .k.on{background:#2fbf6b;color:#04160c}
#gpt .stk{text-align:center;font:12px/1.6 Consolas,monospace}#gpt .c{width:130px;height:130px;border-radius:50%;border:2px solid #444;position:relative;margin:0 auto 6px}
#gpt .d{position:absolute;width:18px;height:18px;border-radius:50%;background:#fff;left:54px;top:54px}`;
    document.head.append(css);
    const el = document.createElement('div');
    el.id = 'gpt';
    el.hidden = true;
    el.innerHTML = `<div class="box"><div class="row"><h2 style="flex:1;margin:0">Tes Gamepad</h2><button class="lrb" data-a="reset">Ulangi tes</button><button class="lrb" data-a="close">Tutup (Esc)</button></div>
<div data-s></div>
<svg class="model" viewBox="0 0 600 392" aria-label="Model stik"><defs><linearGradient id="gBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5064"/><stop offset=".45" stop-color="#2b2f3c"/><stop offset="1" stop-color="#171920"/></linearGradient><linearGradient id="gBtn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f4e"/><stop offset="1" stop-color="#1b1d25"/></linearGradient><radialGradient id="gWell"><stop offset=".5" stop-color="#07080b"/><stop offset="1" stop-color="#1c1f28"/></radialGradient><radialGradient id="gCap" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#565d70"/><stop offset="1" stop-color="#181a22"/></radialGradient><radialGradient id="gDish" cx=".55" cy=".65" r=".7"><stop offset="0" stop-color="#3b4050"/><stop offset="1" stop-color="#15171e"/></radialGradient></defs><ellipse cx="300" cy="372" rx="215" ry="13" fill="#000" opacity=".35"/><g data-b="6"><rect class="k0" x="128" y="6" width="104" height="38" rx="14" fill="url(#gBtn)"/><text x="180.0" y="25.0"></text></g><g data-b="7"><rect class="k0" x="368" y="6" width="104" height="38" rx="14" fill="url(#gBtn)"/><text x="420.0" y="25.0"></text></g><g data-b="4"><rect class="k0" x="118" y="50" width="126" height="26" rx="13" fill="url(#gBtn)"/><text x="181.0" y="63.0"></text></g><g data-b="5"><rect class="k0" x="356" y="50" width="126" height="26" rx="13" fill="url(#gBtn)"/><text x="419.0" y="63.0"></text></g><path d="M196 92 C224 84 250 96 300 96 C350 96 376 84 404 92 C452 76 500 94 522 146 C548 208 578 300 562 346 C548 386 500 392 472 352 C450 320 432 292 392 288 C360 285 340 300 300 300 C260 300 240 285 208 288 C168 292 150 320 128 352 C100 392 52 386 38 346 C22 300 52 208 78 146 C100 94 148 76 196 92 Z" fill="url(#gBody)" stroke="#626a82" stroke-width="2.5"/><path d="M196 92 C224 84 250 96 300 96 C350 96 376 84 404 92 C452 76 500 94 522 146 C548 208 578 300 562 346 C548 386 500 392 472 352 C450 320 432 292 392 288 C360 285 340 300 300 300 C260 300 240 285 208 288 C168 292 150 320 128 352 C100 392 52 386 38 346 C22 300 52 208 78 146 C100 94 148 76 196 92 Z" fill="none" stroke="#fff" stroke-opacity=".10" stroke-width="7" transform="translate(12 9) scale(.96)"/><rect x="232" y="106" width="136" height="64" rx="14" fill="#12141b" stroke="#3b4050"/><rect x="258" y="176" width="84" height="4" rx="2" fill="#4aa3ff" opacity=".9"/><circle cx="158" cy="166" r="47" fill="#141620" opacity=".65"/><circle cx="442" cy="166" r="55" fill="#141620" opacity=".65"/><g data-b="12"><path class="k0" d="M146 126 h24 a5 5 0 0 1 5 5 v17 l-17 15 -17 -15 v-17 a5 5 0 0 1 5 -5z" fill="url(#gBtn)"/><path class="ar" d="M158 133 l6 8 h-12z"/></g><g data-b="13"><path class="k0" d="M146 206 h24 a5 5 0 0 0 5 -5 v-17 l-17 -15 -17 15 v17 a5 5 0 0 0 5 5z" fill="url(#gBtn)"/><path class="ar" d="M158 199 l6 -8 h-12z"/></g><g data-b="14"><path class="k0" d="M118 154 v24 a5 5 0 0 0 5 5 h17 l15 -17 -15 -17 h-17 a5 5 0 0 0 -5 5z" fill="url(#gBtn)"/><path class="ar" d="M125 166 l8 -6 v12z"/></g><g data-b="15"><path class="k0" d="M198 154 v24 a5 5 0 0 1 -5 5 h-17 l-15 -17 15 -17 h17 a5 5 0 0 1 5 5z" fill="url(#gBtn)"/><path class="ar" d="M191 166 l-8 -6 v12z"/></g><g data-b="3" class="f"><circle class="sh" cx="442" cy="132" r="19"/><circle class="k0" cx="442" cy="129" r="19" fill="url(#gBtn)"/><text x="442" y="129"></text></g><g data-b="1" class="f"><circle class="sh" cx="479" cy="169" r="19"/><circle class="k0" cx="479" cy="166" r="19" fill="url(#gBtn)"/><text x="479" y="166"></text></g><g data-b="2" class="f"><circle class="sh" cx="405" cy="169" r="19"/><circle class="k0" cx="405" cy="166" r="19" fill="url(#gBtn)"/><text x="405" y="166"></text></g><g data-b="0" class="f"><circle class="sh" cx="442" cy="206" r="19"/><circle class="k0" cx="442" cy="203" r="19" fill="url(#gBtn)"/><text x="442" y="203"></text></g><g data-b="8"><rect class="k0" x="206" y="108" width="18" height="34" rx="9" fill="url(#gBtn)"/></g><g data-b="9"><rect class="k0" x="376" y="108" width="18" height="34" rx="9" fill="url(#gBtn)"/></g><g data-b="16"><circle class="k0" cx="300" cy="212" r="17" fill="url(#gBtn)"/><path class="ar" d="M292 213 l8 -8 8 8 v7 h-16z"/></g><circle cx="226" cy="250" r="46" fill="url(#gWell)" stroke="#0a0b0f" stroke-width="3"/><circle cx="226" cy="250" r="41" fill="none" stroke="#2c303c" stroke-width="1.5"/><g data-stick="0"><g data-b="10"><circle class="sh" cx="226" cy="255" r="31"/><circle class="k0" cx="226" cy="250" r="31" fill="url(#gCap)"/><circle cx="226" cy="250" r="22" fill="url(#gDish)"/><circle cx="226" cy="250" r="26" fill="none" stroke="#ffffff" stroke-opacity=".12" stroke-width="2" stroke-dasharray="2 5"/><text x="226" y="250">L3</text></g></g><circle cx="374" cy="250" r="46" fill="url(#gWell)" stroke="#0a0b0f" stroke-width="3"/><circle cx="374" cy="250" r="41" fill="none" stroke="#2c303c" stroke-width="1.5"/><g data-stick="1"><g data-b="11"><circle class="sh" cx="374" cy="255" r="31"/><circle class="k0" cx="374" cy="250" r="31" fill="url(#gCap)"/><circle cx="374" cy="250" r="22" fill="url(#gDish)"/><circle cx="374" cy="250" r="26" fill="none" stroke="#ffffff" stroke-opacity=".12" stroke-width="2" stroke-dasharray="2 5"/><text x="374" y="250">R3</text></g></g></svg><div class="btns">${NAMES.map(n => `<div class="k"><span>${n}</span><i></i></div>`).join('')}</div>
<div class="row" style="justify-content:space-around"><div class="stk"><div class="c"><div class="d"></div></div>Stik kiri<br><span></span></div><div class="stk"><div class="c"><div class="d"></div></div>Stik kanan<br><span></span></div></div>
<div class="row"><button class="lrb" data-a="v1">Getar halus</button><button class="lrb" data-a="v2">Getar kuat</button><button class="lrb" data-a="v3">Getar keduanya</button><span data-v></span></div>
<small>Tahan tombol B / ○ selama 2 detik untuk menutup lewat gamepad.</small></div>`;
    document.body.append(el);
    const q = (s) => el.querySelector(s), keys = [...el.querySelectorAll('.k')], dots = [...el.querySelectorAll('.d')], vals = [...el.querySelectorAll('.stk span')];
    let raf = 0, bAt = 0, seen = new Set();
    const pad = () => [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(x => x);
    function draw() {
        const p = pad();
        q('[data-s]').textContent = p ? `${p.id} · tombol teruji ${seen.size} dari ${Math.min(p.buttons.length, NAMES.length)}` : 'Belum ada gamepad. Colokkan atau sambungkan, lalu tekan salah satu tombolnya.';
        keys.forEach((k, n) => {
            const b = p && p.buttons[n], on = !!(b && (b.pressed || b.value > .1));
            if (on)
                seen.add(n);
            k.hidden = !!p && !b;
            k.classList.toggle('on', on);
            k.classList.toggle('ok', seen.has(n));
            k.lastElementChild.textContent = (n === 6 || n === 7) && b ? Math.round(b.value * 100) + '%' : seen.has(n) ? '✓' : '';
        });
        // model stik: tombol menyala, analog ikut bergerak; lambang mengikuti jenis gamepad
        const ps = !!p && /054c|dualsense|dualshock|playstation|wireless controller/i.test(p.id);
        el.querySelectorAll('.model [data-b]').forEach(g => {
            const n = +g.dataset.b, k = keys[n], t = g.querySelector('text');
            g.classList.toggle('on', k.classList.contains('on'));
            g.classList.toggle('ok', seen.has(n));
            if (t && n < 8 && n !== 4 && n !== 5 && n !== 6 && n !== 7)
                t.textContent = (ps ? ['✕', '○', '□', '△'] : ['A', 'B', 'X', 'Y'])[n];
            if (t && (n === 4 || n === 5))
                t.textContent = (ps ? ['L1', 'R1'] : ['LB', 'RB'])[n - 4];
            if (t && (n === 6 || n === 7)) {
                const v = p && p.buttons[n] ? Math.round(p.buttons[n].value * 100) : 0;
                t.textContent = (ps ? ['L2', 'R2'] : ['LT', 'RT'])[n - 6] + (v ? ' ' + v + '%' : '');
            }
        });
        el.querySelectorAll('.model [data-stick]').forEach(g => { const n = +g.dataset.stick; g.setAttribute('transform', `translate(${(p && p.axes[n * 2] || 0) * 13} ${(p && p.axes[n * 2 + 1] || 0) * 13})`); });
        dots.forEach((d, n) => {
            const x = p && p.axes[n * 2] || 0, y = p && p.axes[n * 2 + 1] || 0;
            d.style.transform = `translate(${x * 54}px,${y * 54}px)`;
            vals[n].textContent = `X ${x.toFixed(2)}  Y ${y.toFixed(2)}`;
        });
        // tahan B 2 detik = tutup
        if (p && p.buttons[1] && p.buttons[1].pressed) {
            bAt = bAt || performance.now();
            if (performance.now() - bAt > 2000)
                return close();
        }
        else
            bAt = 0;
        raf = requestAnimationFrame(draw);
    }
    function rumble(weak, strong) {
        const a = pad()?.vibrationActuator, msg = q('[data-v]');
        if (!a) {
            msg.textContent = 'Gamepad ini tidak melaporkan dukungan getar.';
            return;
        }
        msg.textContent = 'Bergetar…';
        a.playEffect('dual-rumble', { duration: 800, weakMagnitude: weak, strongMagnitude: strong }).then(() => { msg.textContent = 'Selesai. Kalau tidak terasa, getarannya mungkin tidak didukung.'; }).catch(() => { msg.textContent = 'Getaran gagal dijalankan.'; });
    }
    function close() {
        cancelAnimationFrame(raf);
        el.hidden = true;
        // tunggu tombol dilepas supaya B tidak diteruskan ke aplikasi
        const wait = () => { const p = pad(); if (p && p.buttons.some(b => b.pressed))
            return setTimeout(wait, 60); window.gpTest = false; };
        wait();
    }
    window.gpTestOpen = () => { window.gpTest = true; seen = new Set(); bAt = 0; q('[data-v]').textContent = ''; el.hidden = false; cancelAnimationFrame(raf); draw(); };
    el.addEventListener('click', e => {
        const a = e.target.dataset.a;
        if (a === 'close')
            close();
        else if (a === 'reset')
            seen = new Set();
        else if (a === 'v1')
            rumble(1, 0);
        else if (a === 'v2')
            rumble(0, 1);
        else if (a === 'v3')
            rumble(1, 1);
    });
    addEventListener('keydown', e => { if (el.hidden)
        return; e.stopImmediatePropagation(); if (e.key === 'Escape')
        close(); }, true);
})();
