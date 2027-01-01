// Tampilan Media (YouTube, TikTok, dll) di dalam aplikasi, berikut pemblokir iklannya
import path = require('path');

const BAR = 56;   // tinggi bar atas milik aplikasi
// Pemblokir iklan tampilan Media: permintaan ke jaringan iklan dibatalkan (lapis 1; lapis 2 dan 3 ada di adblock-preload.js).
const AD_URLS = [
  '*://*.doubleclick.net/*', '*://*.googlesyndication.com/*', '*://*.googleadservices.com/*', '*://*.google-analytics.com/*', '*://adservice.google.com/*', '*://adservice.google.co.id/*',
  '*://imasdk.googleapis.com/*', '*://*.2mdn.net/*', '*://*.google.com/pagead/*', '*://*.google.co.id/pagead/*',
  '*://*.youtube.com/pagead/*', '*://*.youtube.com/api/stats/ads*', '*://*.youtube.com/ptracking*', '*://*.youtube.com/get_midroll_*', '*://*.youtube.com/api/stats/qoe*adformat*',
  '*://*.adnxs.com/*', '*://*.taboola.com/*', '*://*.outbrain.com/*', '*://*.criteo.com/*', '*://*.criteo.net/*', '*://*.adsrvr.org/*', '*://*.amazon-adsystem.com/*',
  '*://*.pubmatic.com/*', '*://*.rubiconproject.com/*', '*://*.openx.net/*', '*://*.moatads.com/*', '*://*.scorecardresearch.com/*', '*://*.adform.net/*', '*://*.casalemedia.com/*'
];
// Buka hasil pertama otomatis setelah halaman pencarian termuat (perintah suara: "buka lagu X di YouTube").
const AUTO_JS: Record<string, string> = {
  yt: `(async()=>{for(let i=0;i<48;i++){const a=document.querySelector('ytd-video-renderer a#video-title');const h=a&&a.getAttribute('href');if(h&&h.startsWith('/watch'))return new URL(h,location.origin).href;await new Promise(r=>setTimeout(r,250))}return ''})()`,
  g: `(async()=>{for(let i=0;i<32;i++){const a=[...document.querySelectorAll('#search a, #rso a')].find(x=>x.querySelector('h3')&&/^https?:/.test(x.href)&&!/\\.google\\./.test(x.hostname));if(a)return a.href;await new Promise(r=>setTimeout(r,250))}return ''})()`,
  tt: `(async()=>{for(let i=0;i<40;i++){const a=document.querySelector('a[href*="/video/"]');if(a)return a.href;await new Promise(r=>setTimeout(r,250))}return ''})()`,
  sp: `(async()=>{for(let i=0;i<40;i++){const b=document.querySelector('button[data-testid="play-button"]');if(b){b.click();return ''}await new Promise(r=>setTimeout(r,250))}return ''})()`
};

interface Isi {
  loadURL(u: string): void;
  getUserAgent(): string;
  setUserAgent(u: string): void;
  setWindowOpenHandler(f: (d: { url: string }) => { action: 'deny' }): void;
  on(e: string, f: (...a: any[]) => void): void;
  once(e: string, f: () => void): void;
  executeJavaScript(js: string): Promise<string>;
  isDestroyed(): boolean;
  close(): void;
  reload(): void;
  focus(): void;
  send(kanal: string): void;
  navigationHistory: { canGoBack(): boolean; goBack(): void };
}
interface Tampilan { webContents: Isi; setBounds(b: { x: number; y: number; width: number; height: number }): void; }
interface Jendela {
  isDestroyed(): boolean;
  isFullScreen(): boolean;
  setFullScreen(v: boolean): void;
  getContentSize(): number[];
  contentView: { addChildView(v: Tampilan): void; removeChildView(v: Tampilan): void };
  webContents: Isi;
}
interface DepMedia {
  jendela: () => Jendela;
  buatTampilan: (webPreferences: object) => Tampilan;
  sesi: () => { webRequest: { onBeforeRequest(f: { urls: string[] }, h: (detail: unknown, cb: (r: { cancel: boolean }) => void) => void): void } };
  blokirIklan: () => boolean;
}

function create(d: DepMedia) {
  let mv: Tampilan | null = null, mFull = false, mWasFs = false, adInit = false;

  function layout() {
    const w = d.jendela();
    if (!mv || w.isDestroyed()) return;
    const [cw, ch] = w.getContentSize();
    mv.setBounds(mFull ? { x: 0, y: 0, width: cw, height: ch } : { x: 0, y: BAR, width: cw, height: ch - BAR });
  }

  function closeMedia() {
    if (!mv) return;
    const w = d.jendela();
    try { w.contentView.removeChildView(mv); mv.webContents.close(); } catch {}
    mv = null;
    if (mFull) { mFull = false; if (!mWasFs) w.setFullScreen(false); }
  }

  function adblockInit() {
    if (adInit) return; adInit = true;
    try { d.sesi().webRequest.onBeforeRequest({ urls: AD_URLS }, (_, cb) => cb({ cancel: d.blokirIklan() })); } catch {}
  }

  function open(url: string, auto?: string) {
    if (!/^https?:\/\//i.test(url)) return;
    closeMedia();
    adblockInit();
    const w = d.jendela();
    // login tersimpan; video boleh langsung main; iklan diblokir
    const view = d.buatTampilan({ partition: 'persist:media', autoplayPolicy: 'no-user-gesture-required', preload: path.join(__dirname, 'adblock-preload.js'), additionalArguments: d.blokirIklan() ? ['--jzz-adblock=1'] : [] });
    mv = view;
    const wc = view.webContents;
    wc.setUserAgent(wc.getUserAgent().replace(/\s(game-library|Electron)\/\S+/g, ''));
    wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) wc.loadURL(url); return { action: 'deny' }; });
    wc.on('enter-html-full-screen', () => { mFull = true; mWasFs = w.isFullScreen(); w.setFullScreen(true); layout(); });
    wc.on('leave-html-full-screen', () => { mFull = false; if (!mWasFs) w.setFullScreen(false); layout(); });
    wc.on('before-input-event', (e: { preventDefault(): void }, inp: { type: string; key: string }) => {
      if (inp.type === 'keyDown' && inp.key === 'F10') {
        e.preventDefault(); closeMedia();
        if (!w.isDestroyed()) { w.webContents.send('mediaClosed'); w.webContents.focus(); }
      }
    });
    w.contentView.addChildView(view);
    layout();
    if (auto && AUTO_JS[auto]) wc.once('did-finish-load', () => {
      wc.executeJavaScript(AUTO_JS[auto]).then(h => { if (h && /^https?:\/\//i.test(h) && mv && mv.webContents === wc && !wc.isDestroyed()) wc.loadURL(h); }).catch(() => {});
    });
    wc.loadURL(url);
  }

  function nav(a: string) {
    if (!mv) return;
    const wc = mv.webContents;
    if (a === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    if (a === 'reload') wc.reload();
  }

  return { layout, closeMedia, open, nav };
}

export = { create };
