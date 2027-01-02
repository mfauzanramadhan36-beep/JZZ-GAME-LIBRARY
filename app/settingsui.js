"use strict";
// Pengaturan bergaya menu game: kategori di kiri, isinya di kanan. Elemen lama hanya dipindahkan, jadi fungsinya tetap.
(() => {
    const box = document.querySelector('#st .box');
    if (!box)
        return;
    const title = box.querySelector('h2');
    const wrap = document.createElement('div');
    wrap.className = 'sg';
    const nav = document.createElement('nav'), body = document.createElement('div');
    body.className = 'sg-body';
    const foot = [], groups = [];
    let cur = null;
    for (const el of [...box.children]) {
        if (el === title)
            continue;
        if (el.tagName === 'H4') {
            const p = document.createElement('section');
            p.append(el);
            body.append(p);
            cur = { p, b: document.createElement('button'), name: (el.textContent ?? '').trim() };
            groups.push(cur);
        }
        else if (el.classList.contains('act') || !cur)
            foot.push(el);
        else
            cur.p.append(el);
    }
    if (!groups.length)
        return;
    const pick = (n) => groups.forEach((g, k) => { g.p.hidden = k !== n; g.b.classList.toggle('on', k === n); if (k === n)
        body.scrollTop = 0; });
    groups.forEach((g, k) => { g.b.type = 'button'; g.b.textContent = g.name; g.b.onclick = () => pick(k); nav.append(g.b); });
    wrap.append(nav, body);
    box.append(wrap, ...foot);
    box.classList.add('sg-box');
    pick(0);
    const css = document.createElement('style');
    css.textContent = `#st .box.sg-box{width:min(940px,94vw);max-width:none;height:min(640px,88vh);max-height:none;display:flex;flex-direction:column;overflow:hidden;padding:24px 28px}
#st .sg-box>h2{margin:0 0 16px}
#st .sg{flex:1;min-height:0;display:flex;gap:22px}
#st .sg nav{width:210px;flex:none;display:flex;flex-direction:column;gap:4px;overflow:auto;border-right:1px solid rgba(255,255,255,.1);padding-right:14px}
#st .sg nav button{margin:0;width:100%;text-align:left;background:none;border:0;border-left:3px solid transparent;border-radius:8px;padding:11px 14px;font-size:14px;font-weight:600;color:#aaa;cursor:pointer}
#st .sg nav button:hover,#st .sg nav button:focus-visible{background:rgba(255,255,255,.07);color:#fff}
#st .sg nav button.on{background:rgba(255,255,255,.12);border-left-color:var(--accent,#fff);color:#fff}
#st .sg-body{flex:1;min-width:0;overflow:auto;padding-right:8px}
#st .sg-body h4{margin:2px 0 12px;font-size:18px;text-transform:none;letter-spacing:0;color:#fff;opacity:1}
#st .sg-body label.sw{display:flex;align-items:center;justify-content:space-between;gap:18px;min-height:50px;margin:0 0 6px;padding:6px 16px;border:1px solid transparent;border-radius:10px;background:rgba(255,255,255,.04)}
#st .sg-body label.sw:hover,#st .sg-body label.sw:focus-within{background:rgba(255,255,255,.09);border-color:rgba(255,255,255,.22)}
#st .sg-body label.sw>select{width:220px;flex:none}
#st .sg-body label.sw>input[type=checkbox]{flex:none}
#st .sg-body section>button{margin:0 8px 8px 0}
#st .sg-box>.act{margin-top:14px}
@media(max-width:700px){#st .sg{flex-direction:column}#st .sg nav{width:auto;flex-direction:row;border:0;padding:0}}`;
    document.head.append(css);
})();
