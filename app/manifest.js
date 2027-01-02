"use strict";
const attr = (s, n) => { const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s || ''); return m ? m[1] : ''; };
function parseXml(src) {
    const root = { tag: '#root', attrs: '', children: [], text: '' }, stack = [root];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z0-9:_.-]+)([^>]*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(src))) {
        if (m[0].startsWith('<!--') || m[0].startsWith('<?'))
            continue;
        if (m[5] !== undefined) {
            const t = m[5].trim();
            if (t)
                stack[stack.length - 1].text += t;
            continue;
        }
        if (m[1]) {
            if (stack.length > 1)
                stack.pop();
            continue;
        }
        const el = { tag: m[2].replace(/^\w+:/, ''), attrs: m[3], children: [], text: '' };
        stack[stack.length - 1].children.push(el);
        if (!m[4])
            stack.push(el);
    }
    return root;
}
const kids = (e, tag) => e.children.filter(c => c.tag === tag);
const first = (e, tag) => kids(e, tag)[0];
const isoDur = (s) => { const m = /^P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(s || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
const fillTpl = (t, v) => t.replace(/\$(\w+)(?:%0(\d+)d)?\$/g, (_, k, w) => { if (v[k] === undefined)
    return ''; const x = String(v[k]); return w ? x.padStart(+w, '0') : x; }).replace(/\$\$/g, '$');
// Daftar URL (inisialisasi + segmen, atau satu berkas utuh) untuk satu representasi video DASH
function dashRepUrls(as, rp, base, dur) {
    const rb = first(rp, 'BaseURL'), rbase = rb && rb.text ? new URL(rb.text, base).href : base;
    const vars = { RepresentationID: attr(rp.attrs, 'id'), Bandwidth: attr(rp.attrs, 'bandwidth') };
    const st = first(rp, 'SegmentTemplate') || first(as, 'SegmentTemplate'), sl = first(rp, 'SegmentList') || first(as, 'SegmentList');
    const out = [];
    if (st) {
        const ts = +attr(st.attrs, 'timescale') || 1, init = attr(st.attrs, 'initialization'), media = attr(st.attrs, 'media');
        const sn = attr(st.attrs, 'startNumber'), start = sn === '' ? 1 : +sn, tl = first(st, 'SegmentTimeline');
        if (!media)
            return null;
        if (init)
            out.push(new URL(fillTpl(init, vars), rbase).href);
        if (tl) {
            let t = 0, n = start;
            for (const S of kids(tl, 'S')) {
                const tt = attr(S.attrs, 't');
                if (tt !== '')
                    t = +tt;
                const d = +attr(S.attrs, 'd'), r = +attr(S.attrs, 'r') || 0;
                for (let i = 0; i <= r; i++) {
                    out.push(new URL(fillTpl(media, { ...vars, Number: n, Time: t }), rbase).href);
                    t += d;
                    n++;
                }
            }
        }
        else {
            const d = +attr(st.attrs, 'duration');
            if (!d || !dur)
                return null;
            const cnt = Math.ceil(dur / (d / ts));
            for (let i = 0; i < cnt; i++)
                out.push(new URL(fillTpl(media, { ...vars, Number: start + i }), rbase).href);
        }
        return out.length ? out : null;
    }
    if (sl) {
        const ini = first(sl, 'Initialization');
        if (ini && attr(ini.attrs, 'sourceURL'))
            out.push(new URL(attr(ini.attrs, 'sourceURL'), rbase).href);
        for (const u of kids(sl, 'SegmentURL')) {
            const m = attr(u.attrs, 'media');
            if (m)
                out.push(new URL(m, rbase).href);
        }
        return out.length ? out : null;
    }
    return rb && rb.text ? [rbase] : null; // BaseURL tunggal = satu berkas MP4 utuh (profil DASH on-demand)
}
function dashSegments(xml, mpdUrl, maxH) {
    const mpd = first(parseXml(xml), 'MPD');
    if (!mpd)
        return null;
    const total = isoDur(attr(mpd.attrs, 'mediaPresentationDuration'));
    const mb = first(mpd, 'BaseURL'), base = mb && mb.text ? new URL(mb.text, mpdUrl).href : mpdUrl;
    for (const per of kids(mpd, 'Period')) {
        const pb = first(per, 'BaseURL'), pbase = pb && pb.text ? new URL(pb.text, base).href : base, dur = isoDur(attr(per.attrs, 'duration')) || total;
        const reps = [];
        for (const as of kids(per, 'AdaptationSet')) {
            const ct = attr(as.attrs, 'contentType') || attr(as.attrs, 'mimeType');
            for (const rp of kids(as, 'Representation')) {
                const mime = attr(rp.attrs, 'mimeType') || ct, h = +attr(rp.attrs, 'height') || +attr(as.attrs, 'height') || 0;
                if (/video/i.test(mime) || (!/audio|text/i.test(mime) && h > 0))
                    reps.push({ as, rp, h, bw: +attr(rp.attrs, 'bandwidth') || 0 });
            }
        }
        if (!reps.length)
            continue;
        // tinggi terbesar yang tidak melebihi batas; kalau semuanya lebih tinggi, ambil yang terkecil
        const pick = reps.filter(r => r.h <= maxH).sort((a, b) => b.h - a.h || b.bw - a.bw)[0] || reps.slice().sort((a, b) => a.h - b.h)[0];
        const urls = dashRepUrls(pick.as, pick.rp, pbase, dur);
        if (urls && urls.length)
            return { urls, h: pick.h };
    }
    return null;
}
async function hlsSegments(masterUrl, maxH, getText) {
    const txt = await getText(masterUrl);
    if (!/#EXTM3U/.test(txt))
        return null;
    let mediaUrl = masterUrl, mtxt = txt;
    if (/#EXT-X-STREAM-INF/.test(txt)) {
        const lines = txt.split(/\r?\n/), vs = [];
        for (let i = 0; i < lines.length; i++) {
            if (!lines[i].startsWith('#EXT-X-STREAM-INF'))
                continue;
            const res = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i]), bw = /(?:^|[:,])BANDWIDTH=(\d+)/.exec(lines[i]);
            let j = i + 1;
            while (j < lines.length && (!lines[j].trim() || lines[j].startsWith('#')))
                j++;
            if (lines[j])
                vs.push({ h: res ? +res[2] : 0, bw: bw ? +bw[1] : 0, u: new URL(lines[j].trim(), masterUrl).href });
        }
        if (!vs.length)
            return null;
        const ok = vs.filter(v => v.h <= maxH).sort((a, b) => b.h - a.h || b.bw - a.bw)[0] || vs.slice().sort((a, b) => a.h - b.h)[0];
        mediaUrl = ok.u;
        mtxt = await getText(mediaUrl);
    }
    const urls = [];
    let ts = false;
    for (const l of mtxt.split(/\r?\n/)) {
        const mp = /^#EXT-X-MAP:.*URI="([^"]+)"/.exec(l);
        if (mp) {
            urls.push(new URL(mp[1], mediaUrl).href);
            continue;
        }
        if (l.trim() && !l.startsWith('#')) {
            if (/\.ts(\?|$)/i.test(l))
                ts = true;
            urls.push(new URL(l.trim(), mediaUrl).href);
        }
    }
    if (ts || !urls.length)
        return null; // MPEG-TS tidak bisa diputar langsung
    const uniq = [...new Set(urls)];
    return uniq.length === 1 ? uniq : urls; // satu berkas (byte-range) cukup diunduh sekali
}
module.exports = { dashSegments, hlsSegments };
