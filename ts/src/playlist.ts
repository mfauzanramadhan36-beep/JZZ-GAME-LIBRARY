// Playlist musik: buat, ganti nama, hapus, tambah dan keluarkan lagu
interface Playlist { id: string; name: string; ids: string[]; created: number; }
interface Pustaka { tracks: { id: string }[]; playlists: Playlist[]; }
interface DepPlaylist { lib: () => Pustaka; save: () => void; newId: () => string; }

function buatPlaylist(d: DepPlaylist) {
  const nama = (s: unknown) => String(s || '').trim().slice(0, 60);
  const cari = (id: unknown) => d.lib().playlists.find(x => x.id === id);
  const adaLagu = () => new Set(d.lib().tracks.map(t => t.id));
  function baru(name: unknown, ids?: string[]) {
    const L = d.lib(), have = adaLagu();
    const p: Playlist = { id: d.newId(), name: nama(name) || 'Playlist baru', ids: (ids || []).filter(id => have.has(id)), created: Date.now() };
    L.playlists.push(p); d.save();
    return { lib: L, id: p.id };
  }
  function ganti(id: unknown, name: unknown) {
    const p = cari(id), n = nama(name);
    if (p && n) p.name = n;
    d.save(); return d.lib();
  }
  function hapus(id: unknown) {
    const L = d.lib();
    L.playlists = L.playlists.filter(x => x.id !== id);
    d.save(); return L;
  }
  function tambah(id: unknown, ids?: string[]) {
    const L = d.lib(), p = cari(id), have = adaLagu();
    let n = 0;
    if (p) for (const t of ids || []) if (have.has(t) && !p.ids.includes(t)) { p.ids.push(t); n++; }
    d.save(); return { lib: L, added: n };
  }
  function keluarkan(id: unknown, ids?: string[]) {
    const L = d.lib(), p = cari(id), gone = new Set(ids || []);
    if (p) p.ids = p.ids.filter(t => !gone.has(t));
    d.save(); return L;
  }
  return { baru, ganti, hapus, tambah, keluarkan };
}

module.exports = { create: buatPlaylist };
