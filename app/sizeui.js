"use strict";
// Bagian "Ukuran game" di tab Statistik
(() => {
    const sta = document.getElementById('sta');
    if (!sta)
        return;
    const el = document.createElement('div');
    el.id = 'gsz';
    el.innerHTML = `<style>#gsz{margin:24px 0 40px;padding:18px 20px;border-radius:14px;background:rgba(20,22,28,.82);color:#eee;flex:none;grid-column:1/-1}
#gsz .h{display:flex;gap:12px;align-items:center;flex-wrap:wrap}#gsz h3{margin:0;flex:1}#gsz .r{display:grid;grid-template-columns:1fr 110px 190px;gap:12px;padding:9px 0;border-top:1px solid rgba(255,255,255,.08);font-size:14px}
#gsz .r b{text-align:right}#gsz .r small{opacity:.65;text-align:right}#gsz i{display:block;height:4px;border-radius:2px;background:var(--accent,#4aa3ff);margin-top:5px}</style>
<div class="h"><h3>Ukuran game</h3><span data-s></span><button class="lrb" type="button">Hitung ukuran</button></div><div data-l></div>`;
    const btn = el.querySelector('button'), stat = el.querySelector('[data-s]'), list = el.querySelector('[data-l]');
    const gb = (b) => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB';
    const ago = (t) => { if (!t)
        return 'belum pernah dimainkan'; const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'dimainkan hari ini' : 'terakhir ' + d + ' hari lalu'; };
    let busy = false;
    function draw(res) {
        const max = Math.max(1, ...res.map(r => r.bytes || 0));
        list.replaceChildren(...[...res].sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1)).map(r => {
            const row = document.createElement('div');
            row.className = 'r';
            const n = document.createElement('span'), bar = document.createElement('i'), s = document.createElement('b'), w = document.createElement('small');
            n.textContent = r.g.name;
            bar.style.width = (r.bytes || 0) / max * 100 + '%';
            n.append(bar);
            s.textContent = r.bytes == null ? '—' : (r.partial ? '> ' : '') + gb(r.bytes);
            w.textContent = r.bytes == null ? r.why ?? '' : ago(r.g.last);
            row.append(n, s, w);
            return row;
        }));
    }
    btn.onclick = async () => {
        if (busy)
            return;
        busy = true;
        btn.disabled = true;
        const res = [], all = [...games];
        for (const g of all) {
            stat.textContent = `Menghitung ${res.length + 1} dari ${all.length}: ${g.name}`;
            const r = await api.gameSize(g.id).catch(() => ({ why: 'gagal dibaca' }));
            res.push({ g, ...r });
            draw(res);
        }
        // folder yang sama dipakai dua entri hanya dijumlahkan sekali
        const seen = new Map();
        res.forEach(r => { if (r.bytes != null)
            seen.set(r.dir, r.bytes); });
        stat.textContent = 'Total ' + gb([...seen.values()].reduce((a, b) => a + b, 0));
        btn.textContent = 'Hitung ulang';
        btn.disabled = false;
        busy = false;
    };
    // halaman Statistik digambar ulang oleh aplikasi: pasang kembali bagian ini
    const keep = () => { if (el.parentElement !== sta || sta.lastElementChild !== el)
        sta.append(el); };
    new MutationObserver(keep).observe(sta, { childList: true });
    keep();
})();
