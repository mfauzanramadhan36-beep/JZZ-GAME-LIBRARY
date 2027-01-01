"use strict";
// Perintah tambahan (ketik atau suara): tab Kode, Tes Gamepad, situs buatan sendiri di Media, dan "mulai ngoding <bahasa>".
(() => {
    VT.push(['kod', 'Kode', ['kode', 'code', 'koding', 'menu kode']]);
    VC.push([['buka gamepad', 'tes gamepad', 'test gamepad', 'buka stik', 'tes stik'], 'Membuka Tes Gamepad', () => gpTestOpen()]);
    // urutan penting: c++ dan c# dikenali sebelum c biasa
    const LANG = [['C++', /c\s*\+\+|\bc plus plus\b|\bsi plas plas\b|\bcpp\b/], ['C#', /c\s*#|\bc sharp\b/], ['JavaScript', /\bjavascript\b|\bjava script\b|\bjs\b/], ['TypeScript', /\btypescript\b/], ['Java', /\bjava\b/], ['Python', /\bpython\b|\bpiton\b/], ['PHP', /\bphp\b/], ['HTML', /\bhtml\b/], ['web (satu file HTML)', /\bweb(site)?\b/], ['Lua', /\blua\b/], ['SQL', /\bsql\b/], ['Kotlin', /\bkotlin\b/], ['Go', /\bgolang\b/], ['Rust', /\brust\b/], ['C', /\bbahasa c\b|\bngoding c\b|\bcoding c\b/]];
    function ai(prompt) {
        view('kod');
        const open = [...document.querySelectorAll('#kod .shbtns button')].find(b => /AI/.test(b.textContent || ''));
        if (!open)
            return;
        open.click();
        api.aiHasKey().then(has => setTimeout(() => {
            const t = document.querySelector('#aic textarea');
            t.value = prompt;
            if (has)
                document.querySelector('#aic [data-a=new]').click();
            else
                toast('Masukkan API key dulu, lalu klik Buat');
        }, 250));
    }
    function code(t) {
        if (!/\b(ngoding|coding|koding|buatkan|bikin(?:kan)?|buat)\b/.test(t) || /\b(youtube|google|tutorial|video|lagu)\b/.test(t))
            return null;
        const hit = LANG.find(l => l[1].test(t));
        if (!hit)
            return null;
        // sisa kalimat setelah nama bahasa = apa yang ingin dibuat
        const m = hit[1].exec(t), rest = t.slice(m.index + m[0].length).replace(/^\s*(untuk|buat|tentang|yang)?\s*/, '').trim();
        const prompt = rest ? `Buatkan program ${hit[0]}: ${rest}` : `Buatkan contoh program ${hit[0]} sederhana untuk pemula, beserta penjelasannya`;
        return { label: 'Mulai ngoding ' + hit[0], run: () => ai(prompt) };
    }
    // kartu di menu Media, termasuk yang baru ditambahkan pengguna
    function site(t) {
        const m = /^(?:buka(?:kan)?|open|ke|pergi ke)\s+(.+)$/.exec(t);
        if (!m)
            return null;
        const want = m[1].replace(/\s+/g, '');
        const c = MED.find(c => c.dataset.saved && String(c.dataset.n).toLowerCase().replace(/\s+/g, '') === want);
        return c ? { label: 'Membuka ' + c.dataset.n, run: () => openMedia(c.dataset.u, c.dataset.n) } : null;
    }
    const base = voiceParse;
    // "... di apk" = hanya cari di dalam aplikasi, tidak pernah lari ke YouTube/Google
    const DI_APK = /\s*\b(?:(?:yang )?(?:ada )?(?:di|dalam)\s+)(?:apk|aplikasi|app|jzz)(?:\s+(?:saya|ku|ini))?\b/;
    function inApp(t) {
        const q = t.replace(DI_APK, '').trim();
        const rest = q.replace(/^(?:buka(?:kan)?|open|ke|pergi ke|putar(?:kan)?|play|mainkan|jalankan|dengar(?:kan)?)\s+/, '').trim();
        const tab = VT.find(x => x[2].includes(rest));
        if (tab)
            return { label: 'Membuka ' + tab[1] + ' di aplikasi', run: () => { if (tab[0] === 'set')
                    $('#st').hidden = false;
                else
                    view(tab[0]); } };
        const song = rest.replace(/^(?:lagu|musik|music|song)\s+/, '');
        if (/^(?:putar|play|dengar)/.test(q) || song !== rest) {
            const n = song.replace(/\s+/g, ' '), tr = n.length > 1 && M.tracks.find(x => `${x.artist || ''} ${x.name}`.toLowerCase().includes(n));
            if (tr)
                return { label: 'Memutar “' + tr.name + '” dari Musik', run: () => { view('mus'); qPlay([tr.id], 0, ''); } };
        }
        const c = MED.find(c => String(c.dataset.n).toLowerCase() === rest);
        if (c)
            return { label: 'Membuka ' + c.dataset.n, run: () => openMedia(c.dataset.u, c.dataset.n) };
        const k = vFindGame(rest, 70);
        if (k >= 0)
            return { label: 'Membuka ' + games[k].name, run: () => vGame(k) };
        const other = base(q);
        if (other && !/(YouTube|Google)/.test(other.label))
            return other;
        return { label: '“' + rest + '” tidak ada di aplikasi', run: () => toast('“' + rest + '” tidak ditemukan di aplikasi') };
    }
    // "buka musik youtube" / "buka youtube" = halaman YouTube, bukan memutar video acak berjudul "musik"
    function yt(t) {
        if (!/^(?:buka(?:kan)?|open)\s+(?:(?:musik|music|lagu)\s+)?(?:di\s+)?(?:youtube|you tube|yutub|ytutub|yt)(?:\s+(?:musik|music))?$/.test(t))
            return null;
        const music = /musik|music|lagu/.test(t);
        return { label: music ? 'Membuka YouTube Music' : 'Membuka YouTube', run: () => vWeb(music ? 'https://music.youtube.com' : 'https://www.youtube.com', music ? 'YouTube Music' : 'YouTube') };
    }
    voiceParse = function (raw, opt) {
        const t = String(raw || '').toLowerCase().trim().replace(/^(tolong|coba|ayo)\s+/, '').replace(/[.!?]+$/, '');
        if (DI_APK.test(t))
            return inApp(t);
        return code(t) || yt(t) || site(t) || base(raw, opt);
    };
})();
