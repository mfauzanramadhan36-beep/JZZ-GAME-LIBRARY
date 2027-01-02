"use strict";
// Panel "Buat dengan AI" di tab Kode
(() => {
    const bar = document.querySelector('#kod .shbtns');
    if (!bar)
        return;
    const open = document.createElement('button');
    open.className = 'lrb pri';
    open.textContent = 'Buat dengan AI';
    bar.prepend(open);
    const css = document.createElement('style');
    css.textContent = `#aic{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center}
#aic[hidden]{display:none}#aic .box{width:min(900px,94vw);max-height:90vh;overflow:auto;background:#14161c;color:#eee;border-radius:14px;padding:18px;display:flex;flex-direction:column;gap:10px}
#aic textarea,#aic input{flex:none;background:#0b0d11;color:#eee;border:1px solid #333;border-radius:8px;padding:10px;font:14px/1.5 inherit;width:100%;box-sizing:border-box}
#aic pre{background:#0b0d11;border-radius:8px;padding:12px;overflow:auto;max-height:42vh;min-height:60px;user-select:text;font:13px/1.5 Consolas,monospace;margin:0}
#aic iframe{width:100%;height:46vh;flex:none;border:0;border-radius:8px;background:#fff;align-self:center}#aic iframe.hp{width:min(390px,100%)}
#aic .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}#aic .row input{flex:1}`;
    document.head.append(css);
    const el = document.createElement('div');
    el.id = 'aic';
    el.hidden = true;
    el.innerHTML = `<div class="box"><div class="row"><b style="flex:1">Buat kode dengan AI</b><button class="lrb" data-a="close">Tutup</button></div>
<div class="row" data-k><input type="password" placeholder="Tempel API key (Google Gemini atau Claude)"><button class="lrb" data-a="key">Simpan kunci</button></div>
<textarea rows="3" placeholder="Contoh: buatkan web toko sepatu warna hitam"></textarea>
<div class="row"><button class="lrb pri" data-a="new">Buat</button><button class="lrb" data-a="edit" disabled>Ubah hasil ini</button><button class="lrb" data-a="chg">Ganti kunci</button><span data-s></span></div>
<div data-n style="white-space:pre-wrap;user-select:text"></div>
<div class="row" data-t hidden><button class="lrb" data-a="look">Tampilan</button><button class="lrb" data-a="src">Kode</button><button class="lrb" data-a="hp">Ukuran HP</button></div>
<iframe sandbox="allow-scripts" title="Tampilan hasil" hidden></iframe><pre></pre>
<div class="row" data-r hidden><button class="lrb" data-a="copy">Salin</button><button class="lrb" data-a="keep">Simpan ke Kode</button><button class="lrb" data-a="file">Simpan jadi file</button><button class="lrb" data-a="view">Coba di browser</button></div></div>`;
    document.body.append(el);
    const q = (s) => el.querySelector(s), ta = q('textarea'), keyRow = q('[data-k]'), stat = q('[data-s]');
    let res = null, history = [], busy = false;
    const frame = q('iframe');
    // Halaman buatan AI dijalankan di bingkai terkurung: tidak bisa menyentuh aplikasi
    function show(look) { frame.hidden = !look; q('pre').hidden = look; q('[data-a=hp]').hidden = !look; }
    el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') {
        el.hidden = true;
        frame.srcdoc = '';
    } }); // pintasan aplikasi tidak ikut jalan saat mengetik
    open.onclick = async () => { el.hidden = false; if (res && !frame.hidden)
        frame.srcdoc = res.code; keyRow.hidden = await api.aiHasKey(); (keyRow.hidden ? ta : q('input')).focus(); };
    async function run(edit) {
        const p = ta.value.trim();
        if (!p || busy) {
            if (!p)
                ta.focus();
            return;
        }
        busy = true;
        stat.textContent = 'AI sedang menulis kode… (bisa 1–3 menit)';
        const msgs = [...(edit ? history : []), { role: 'user', content: p }];
        const r = await api.aiCode(msgs).catch(() => ({ error: 'Gagal menghubungi AI.', code: '', lang: '', raw: '' }));
        busy = false;
        if (r.error) {
            stat.textContent = r.error;
            if (r.needKey) {
                keyRow.hidden = false;
            }
            return;
        }
        res = r;
        history = [...msgs, { role: 'assistant', content: r.raw }];
        q('pre').textContent = r.code;
        q('[data-n]').textContent = r.note ?? '';
        q('[data-r]').hidden = false;
        q('[data-a=edit]').disabled = false;
        const web = /html/.test(r.lang) || /^\s*(<!doctype html|<html)/i.test(r.code);
        q('[data-a=view]').hidden = !web;
        q('[data-t]').hidden = !web;
        frame.srcdoc = web ? r.code : '';
        show(web);
        stat.textContent = r.cut ? 'Selesai, tetapi kodenya terpotong. Minta bagian yang lebih kecil.' : 'Selesai';
    }
    el.addEventListener('click', async (e) => {
        const a = e.target.dataset.a;
        if (!a)
            return;
        if (a === 'close') {
            el.hidden = true;
            frame.srcdoc = '';
        } // hentikan suara/animasi pratinjau
        else if (a === 'look') {
            if (res)
                frame.srcdoc = res.code;
            show(true);
        }
        else if (a === 'src')
            show(false);
        else if (a === 'hp')
            frame.classList.toggle('hp');
        else if (a === 'chg') {
            keyRow.hidden = false;
            q('input').focus();
        }
        else if (a === 'key') {
            const r = await api.aiSetKey(q('input').value);
            if (r) {
                q('input').value = '';
                keyRow.hidden = true;
                stat.textContent = 'Kunci disimpan';
                ta.focus();
            }
            else
                stat.textContent = 'Kunci belum diisi atau gagal disimpan';
        }
        else if (a === 'new' || a === 'edit')
            run(a === 'edit');
        else if (!res)
            return;
        else if (a === 'copy') {
            await navigator.clipboard.writeText(res.code);
            toast('Kode disalin');
        }
        else if (a === 'keep') {
            const names = { js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript', py: 'Python', python: 'Python', html: 'HTML', css: 'CSS', json: 'JSON', sql: 'SQL', bash: 'Bash', sh: 'Bash', csharp: 'C#', 'c#': 'C#', cpp: 'C++', 'c++': 'C++', java: 'Java', php: 'PHP', lua: 'Lua' };
            const l = kdLoad(), now = Date.now();
            l.push({ id: 'k' + now.toString(36), title: ta.value.trim().slice(0, 50) || 'Kode AI', lang: names[res.lang] || 'Lainnya', folder: 'AI', code: res.code, at: now, upd: now });
            if (kdStore(l)) {
                kdRender();
                toast('Disimpan di folder AI');
            }
        }
        else if (a === 'file' || a === 'view') {
            const r = await api.aiSave(res.code, res.lang, a === 'view');
            if (r)
                toast(r);
        }
    });
})();
