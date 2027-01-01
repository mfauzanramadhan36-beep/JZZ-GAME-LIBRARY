"use strict";
// Pemblokir iklan untuk tampilan Media (YouTube). Dimuat sebagai preload; kode halaman dijalankan di "main world" sebelum skrip YouTube.
// Tiga lapis: (1) permintaan jaringan iklan diblokir di main.js, (2) data iklan dibuang dari respons pemutar sebelum dipakai,
// (3) sisa iklan di pemutar disembunyikan, dilewati, atau dipercepat sampai habis.
const { webFrame } = require('electron');
if (process.argv.includes('--jzz-adblock=1') && /(^|\.)youtube\.com$/.test(location.hostname)) {
    function pageCode() {
        const KEYS = ['adPlacements', 'playerAds', 'adSlots'];
        const prune = (o, d) => {
            try {
                if (!o || typeof o !== 'object' || d > 4)
                    return o;
                if (Array.isArray(o)) {
                    for (const x of o)
                        prune(x, d + 1);
                    return o;
                }
                for (const k of KEYS)
                    if (k in o)
                        delete o[k];
                if (o.playerResponse)
                    prune(o.playerResponse, d + 1);
                if (o.response)
                    prune(o.response, d + 1);
            }
            catch (e) { }
            return o;
        };
        // data awal halaman dan semua JSON dari server dibersihkan sebelum pemutar membacanya
        const P = JSON.parse;
        JSON.parse = function (t, r) { return prune(P.call(this, t, r), 0); };
        if (window.Response && Response.prototype.json) {
            const RJ = Response.prototype.json;
            Response.prototype.json = function () { return RJ.call(this).then(j => prune(j, 0)); };
        }
        try {
            let ipr;
            Object.defineProperty(window, 'ytInitialPlayerResponse', { get() { return ipr; }, set(v) { ipr = prune(v, 0); }, configurable: true });
        }
        catch (e) { }
        const CSS = '#masthead-ad,#player-ads,.video-ads,.ytp-ad-module,.ytp-ad-overlay-container,.ytp-ad-image-overlay,.ytp-ad-text-overlay,'
            + 'ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-display-ad-renderer,ytd-promoted-sparkles-web-renderer,ytd-promoted-video-renderer,'
            + 'ytd-banner-promo-renderer,ytd-statement-banner-renderer,ytd-companion-slot-renderer,ytd-action-companion-ad-renderer,ytd-player-legacy-desktop-watch-ads-renderer,'
            + 'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],ytd-merch-shelf-renderer,ytd-ads-engagement-panel-content-renderer,'
            + '.ytd-ad-slot-renderer,.ytd-display-ad-renderer,.ytd-promoted-sparkles-web-renderer,tp-yt-paper-dialog:has(ytd-enforcement-message-view-model)'
            + '{display:none!important}';
        const addCss = () => { if (document.getElementById('jzz-adcss'))
            return; const s = document.createElement('style'); s.id = 'jzz-adcss'; s.textContent = CSS; (document.head || document.documentElement).appendChild(s); };
        addCss();
        document.addEventListener('DOMContentLoaded', addCss);
        let inAd = false, prevMuted = false, prevRate = 1;
        setInterval(() => {
            addCss();
            const p = document.querySelector('.html5-video-player');
            if (!p)
                return;
            const v = p.querySelector('video');
            if (p.classList.contains('ad-showing')) {
                if (v) {
                    if (!inAd) {
                        inAd = true;
                        prevMuted = v.muted;
                        prevRate = v.playbackRate || 1;
                    }
                    v.muted = true;
                    v.playbackRate = 16;
                    if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2)
                        v.currentTime = v.duration - 0.1;
                }
                document.querySelectorAll('.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,.ytp-ad-skip-button-container button').forEach(b => b.click());
            }
            else if (inAd) {
                inAd = false;
                if (v) {
                    v.muted = prevMuted;
                    v.playbackRate = prevRate;
                }
            }
            p.querySelectorAll('.ytp-ad-overlay-close-button').forEach(b => b.click());
            const wall = document.querySelectorAll('ytd-enforcement-message-view-model'); // peringatan "pemblokir iklan tidak diizinkan"
            if (wall.length) {
                wall.forEach(e => (e.closest('tp-yt-paper-dialog') || e).remove());
                document.querySelectorAll('tp-yt-iron-overlay-backdrop').forEach(e => e.remove());
                if (v && v.paused && !inAd)
                    v.play().catch(() => { });
            }
        }, 250);
    }
    try {
        webFrame.executeJavaScript('(' + pageCode.toString() + ')()');
    }
    catch (e) { }
}
