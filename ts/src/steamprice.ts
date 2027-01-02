// Harga dan diskon Steam (rupiah, toko Indonesia) untuk daftar keinginan
interface Aplikasi { id?: number; type?: string; name?: string; }
interface Harga { init: number; fin: number; disc: number; }
interface Dep {
  jfetch: (url: string) => Promise<any>;
  varian: (nama: string) => string[];
  mirip: (a: string, b: string) => number;
}

function create(d: Dep) {
  // Kandidat game Steam untuk sebuah nama, yang paling mirip di depan
  async function find(name: unknown) {
    const q = String(name || '').slice(0, 80).trim();
    if (!q) return [];
    try {
      let apps: Aplikasi[] = [];
      for (const v of d.varian(q)) {
        const s = await d.jfetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(v)}&l=english&cc=ID`);
        apps = ((s.items || []) as Aplikasi[]).filter(x => x && x.id && x.type !== 'sub' && x.type !== 'bundle');
        if (apps.length) break;
      }
      return apps.sort((a, b) => d.mirip(b.name!, q) - d.mirip(a.name!, q)).slice(0, 5).map(x => ({ id: String(x.id), name: String(x.name || '') }));
    } catch { return []; }
  }
  // Satu permintaan bisa memuat banyak game sekaligus
  async function prices(ids: unknown) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(x => /^\d+$/.test(x)))].slice(0, 200);
    const out: Record<string, Harga | { none: true } | null> = {};
    for (let k = 0; k < list.length; k += 40) {
      const part = list.slice(k, k + 40);
      try {
        const j = await d.jfetch(`https://store.steampowered.com/api/appdetails?appids=${part.join(',')}&cc=id&filters=price_overview`);
        for (const id of part) {
          const e = j && j[id], po = e && e.success && e.data && e.data.price_overview;
          out[id] = po ? { init: +po.initial || 0, fin: +po.final || 0, disc: +po.discount_percent || 0 } : (e && e.success ? { none: true } : null);
        }
      } catch {}   // gagal (batas permintaan / jaringan): dicoba lagi pada pemeriksaan berikutnya
    }
    return out;
  }
  return { find, prices };
}

module.exports = { create };
