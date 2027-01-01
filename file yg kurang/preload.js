"use strict";
const { contextBridge, ipcRenderer: r, webUtils, webFrame: bingkai } = require('electron');
let cb = () => { }, mcb = () => { }, acb = null, gcb = null;
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const paths = [...e.dataTransfer.files].map(f => webUtils.getPathForFile(f));
    const AUD = /\.(mp3|wav|ogg|opus|m4a|flac|aac)$/i;
    const au = paths.filter(p => AUD.test(p)), rest = paths.filter(p => !AUD.test(p));
    if (au.length)
        mcb(await r.invoke('mDrop', au)); // file lagu -> perpustakaan musik
    let rest2 = rest;
    if (acb) { // dialog edit sampul sedang terbuka: gambar yang diseret jadi sampul
        const im = rest.filter(p => /\.(jpe?g|png|webp|gif|bmp)$/i.test(p));
        if (im.length) {
            acb(await r.invoke('mArtFile', im[0]));
            rest2 = rest.filter(p => !im.includes(p));
        }
    }
    if (gcb) { // galeri screenshot sedang terbuka: gambar yang diseret masuk galeri
        const im = rest2.filter(p => /\.(jpe?g|png|webp|gif|bmp)$/i.test(p));
        if (im.length) {
            gcb(im);
            rest2 = rest2.filter(p => !im.includes(p));
        }
    }
    if (rest2.length)
        cb(await r.invoke('drop', rest2)); // selain itu -> game (seperti sebelumnya)
});
// Pulihkan pengaturan dari file sebelum halaman dimuat
try {
    const saved = r.sendSync('loadSettings') || {};
    for (const k of Object.keys(saved)) {
        try {
            localStorage.setItem(k, saved[k]);
        }
        catch { }
    }
}
catch { }
contextBridge.exposeInMainWorld('api', {
    list: () => r.invoke('list'),
    favIcon: (d) => r.invoke('favIcon', d),
    pickExe: () => r.invoke('pickExe'),
    pickFolder: () => r.invoke('pickFolder'),
    pickImg: () => r.invoke('pickImg'),
    add: (g) => r.invoke('add', g),
    disks: () => r.invoke('disks'),
    health: () => r.invoke('health'),
    bigFiles: (id) => r.invoke('bigFiles', id),
    pcInfo: (kind) => r.invoke('pcInfo', kind),
    report: (kind, id) => r.invoke('report', kind, id),
    setExe: (id) => r.invoke('setExe', id),
    remove: (id) => r.invoke('remove', id),
    rename: (id, n, a, c, d, x) => r.invoke('rename', id, n, a, c, d, x),
    launchOpts: (id, o) => r.invoke('launchOpts', id, o),
    osNote: (t, b) => r.send('osNote', t, b),
    nowPlaying: (i) => r.send('nowPlaying', i),
    mRead: (p) => r.invoke('mRead', p),
    shotList: (id) => r.invoke('shotList', id),
    shotPick: (id) => r.invoke('shotPick', id),
    shotAdd: (id, p) => r.invoke('shotAdd', id, p),
    shotScan: (id) => r.invoke('shotScan', id),
    shotDel: (id, s) => r.invoke('shotDel', id, s),
    shotBg: (id, s) => r.invoke('shotBg', id, s),
    onShotMsg: (f) => r.on('shotMsg', (_, m, id) => f(m, id)),
    galDrop: (f) => { gcb = f; },
    onGameMode: (f) => r.on('gameMode', (_, s) => f(s)),
    steamFind: (n) => r.invoke('steamFind', n),
    steamPrices: (ids) => r.invoke('steamPrices', ids),
    hubInfo: (id, force) => r.invoke('hubInfo', id, force),
    hubLink: (id, appId) => r.invoke('hubLink', id, appId),
    hubUnlink: (id) => r.invoke('hubUnlink', id),
    hubSearch: (n) => r.invoke('hubSearch', n),
    hubOpen: (u) => r.send('hubOpen', u),
    ttsId: (t) => r.invoke('ttsId', t),
    cloudInfo: () => r.invoke('cloudInfo'),
    cloudUse: (d) => r.invoke('cloudUse', d),
    cloudPick: () => r.invoke('cloudPick'),
    cloudOn: (o) => r.invoke('cloudOn', o),
    cloudNow: () => r.invoke('cloudNow'),
    cloudClear: () => r.invoke('cloudClear'),
    cloudOpen: () => r.send('cloudOpen'),
    cloudRestore: (n) => r.invoke('cloudRestore', n),
    cloudSettings: () => r.invoke('cloudSettings'),
    onInfoMsg: (f) => r.on('infoMsg', (_, m) => f(m)),
    onMusicCmd: (f) => r.on('musicCmd', (_, c) => f(c)),
    relink: (id) => r.invoke('relink', id),
    scan: () => r.invoke('scan'),
    importStores: () => r.invoke('importStores'),
    perfStart: () => r.send('perfStart'),
    perfStop: () => r.send('perfStop'),
    perfGet: () => r.invoke('perfGet'),
    saveSetting: (k, v) => r.send('saveSetting', k, v),
    flushSettings: () => r.invoke('flushSettings'),
    diag: () => r.invoke('diag'),
    openData: () => r.send('openData'),
    refreshAll: () => r.invoke('refreshAll'),
    setZoom: (f) => bingkai.setZoomFactor(+f || 1),
    restoreGame: (g) => r.invoke('restoreGame', g),
    shutdownTimer: (m) => r.send('shutdownTimer', m),
    shutdownCancel: () => r.send('shutdownCancel'),
    pickWall: () => r.invoke('pickWall'),
    pickMusicBg: () => r.invoke('pickMusicBg'),
    rescan: () => r.invoke('rescan'),
    makeShortcut: () => r.invoke('makeShortcut'),
    getAutostart: () => r.invoke('getAutostart'),
    setAutostart: (on) => r.invoke('setAutostart', on),
    pickMusic: () => r.invoke('pickMusic'),
    setField: (id, k, v) => r.invoke('setField', id, k, v),
    openBackups: () => r.send('openBackups'),
    setPrefs: (p) => r.send('setPrefs', p),
    setOpenKey: (a) => r.invoke('setOpenKey', a),
    gameHistory: () => r.invoke('gameHistory'),
    ghReadd: (k) => r.invoke('ghReadd', k),
    ghForget: (k) => r.invoke('ghForget', k),
    statGhosts: () => r.invoke('statGhosts'),
    onShown: (f) => r.on('shown', () => f()),
    mediaOpen: (u, o) => r.send('mediaOpen', u, o),
    mediaClose: () => r.send('mediaClose'),
    mediaNav: (a) => r.send('mediaNav', a),
    onMediaClosed: (f) => r.on('mediaClosed', () => f()),
    onSession: (f) => r.on('session', (_, d) => f(d)),
    exportLib: () => r.invoke('exportLib'),
    importLib: () => r.invoke('importLib'),
    setCover: (id, reset) => r.invoke('setCover', id, reset),
    fav: (id) => r.invoke('fav', id),
    openDir: (id) => r.send('openDir', id),
    wifi: () => r.invoke('wifi'),
    wifiSettings: () => r.send('wifiSettings'),
    quit: () => r.send('quit'),
    power: (k) => r.send('power', k),
    play: (id) => r.invoke('play', id),
    full: () => r.send('fs'),
    autoBg: (id, t) => r.invoke('autoBg', id, t),
    pickBg: (id) => r.invoke('pickBg', id),
    diagSesi: () => r.invoke('diagSesi'),
    onMusicArt: (f) => r.on('musicArt', (_, x) => f(x)),
    aiHasKey: () => r.invoke('aiHasKey'),
    aiSetKey: (k) => r.invoke('aiSetKey', k),
    aiCode: (m) => r.invoke('aiCode', m),
    aiSave: (c, l, v) => r.invoke('aiSave', c, l, v),
    logoOff: (id) => r.invoke('logoOff', id),
    titleLogo: (id, m) => r.invoke('titleLogo', id, m),
    gameSize: (id) => r.invoke('gameSize', id),
    statSql: () => r.invoke('statSql'),
    onRefresh: (f) => r.on('refresh', (_, l) => f(l)),
    onDrop: (f) => { cb = f; },
    onMusicDrop: (f) => { mcb = f; },
    mList: () => r.invoke('mList'),
    mPick: () => r.invoke('mPick'),
    mFolder: () => r.invoke('mFolder'),
    mImport: (l) => r.invoke('mImport', l),
    mRemove: (ids) => r.invoke('mRemove', ids),
    mLike: (id) => r.invoke('mLike', id),
    mTouch: (id) => r.invoke('mTouch', id),
    mEdit: (ids, patch) => r.invoke('mEdit', ids, patch),
    mLyrics: (id, dur, web, force) => r.invoke('mLyrics', id, dur, web, force),
    mLyricsAll: () => r.invoke('mLyricsAll'),
    voiceListen: (g) => r.invoke('voiceListen', g),
    voicePrep: (g) => r.invoke('voicePrep', g),
    sttPrep: (m) => r.invoke('sttPrep', m),
    voiceStt: (b, o) => r.invoke('voiceStt', b, o),
    voiceStop: () => r.send('voiceStop'),
    openWinSettings: (k) => r.send('openWinSettings', k),
    chatState: () => r.invoke('chatState'),
    chatSetup: (c) => r.invoke('chatSetup', c),
    chatReset: () => r.invoke('chatReset'),
    chatMsgs: (id) => r.invoke('chatMsgs', id),
    chatSend: (to, t) => r.invoke('chatSend', to, t),
    chatRetry: (to, c) => r.invoke('chatRetry', to, c),
    chatNearby: () => r.invoke('chatNearby'),
    chatLookup: (c) => r.invoke('chatLookup', c),
    chatAdd: (c) => r.invoke('chatAdd', c),
    chatAccept: (c) => r.invoke('chatAccept', c),
    chatRemove: (c, k) => r.invoke('chatRemove', c, k),
    chatFocus: (id) => r.send('chatFocus', id),
    chatTyping: (id) => r.send('chatTyping', id),
    onChatEv: (f) => r.on('chatEv', (_, e) => f(e)),
    onVoiceCmd: (f) => r.on('voiceCmd', (_, c) => f(c)),
    onGreet: (f) => r.on('greet', () => f()),
    onVoiceState: (f) => r.on('voiceState', (_, st) => f(st)),
    onSttProg: (f) => r.on('sttProg', (_, d) => f(d)),
    mPickLyrics: (id) => r.invoke('mPickLyrics', id),
    mPickArt: () => r.invoke('mPickArt'),
    mArtReset: (id) => r.invoke('mArtReset', id),
    mArtData: (u) => r.invoke('mArtData', u),
    vidSearch: (q, s, k) => r.invoke('vidSearch', q, s, k),
    vidGet: (o) => r.invoke('vidGet', o),
    onVidProg: (f) => r.on('vidProg', (_, d) => f(d)),
    onArtDrop: (f) => { acb = f; },
    mDur: (m) => r.invoke('mDur', m),
    plNew: (n, ids) => r.invoke('plNew', n, ids),
    plRename: (id, n) => r.invoke('plRename', id, n),
    plDel: (id) => r.invoke('plDel', id),
    plAdd: (id, ids) => r.invoke('plAdd', id, ids),
    plRemove: (id, ids) => r.invoke('plRemove', id, ids)
});
