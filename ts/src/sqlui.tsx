// Bagian "Laporan SQL" di tab Statistik, dibuat dengan React (dimuat dari app/vendor)
(() => {
  const sta = document.getElementById('sta');
  if (!sta) return;
  type Tabel = Awaited<ReturnType<typeof api.statSql>>[number];

  const gaya = `#lsql{margin:24px 0;padding:18px 20px;border-radius:14px;background:rgba(20,22,28,.82);color:#eee;flex:none;grid-column:1/-1}
#lsql .h{display:flex;gap:12px;align-items:center}#lsql h3{margin:0;flex:1}#lsql h4{margin:18px 0 6px}#lsql table{width:100%;border-collapse:collapse;font-size:14px}
#lsql th,#lsql td{text-align:left;padding:7px 8px;border-top:1px solid rgba(255,255,255,.08)}`;

  function TabelLaporan({ data }: { data: Tabel }) {
    return (
      <>
        <h4>{data.judul}</h4>
        {data.baris.length === 0 ? <p>Belum ada data.</p> : (
          <table>
            <thead><tr>{data.kolom.map(k => <th key={k}>{k}</th>)}</tr></thead>
            <tbody>{data.baris.map((b, i) => <tr key={i}>{b.map((v, j) => <td key={j}>{String(v ?? '')}</td>)}</tr>)}</tbody>
          </table>
        )}
      </>
    );
  }

  function LaporanSql() {
    const [data, setData] = React.useState<Tabel[] | null>(null);
    const [sibuk, setSibuk] = React.useState(false);
    const [gagal, setGagal] = React.useState(false);
    const muat = async () => {
      setSibuk(true);
      const r = await api.statSql().catch(() => null);
      setData(r); setGagal(!r); setSibuk(false);
    };
    return (
      <>
        <style>{gaya}</style>
        <div className="h">
          <h3>Laporan SQL</h3>
          <button className="lrb" type="button" disabled={sibuk} onClick={muat}>{data ? 'Muat ulang' : 'Tampilkan'}</button>
        </div>
        {gagal && <p>Laporan gagal dibuat. Jalankan Pasang.bat lagi supaya sql.js terpasang.</p>}
        {data?.map(t => <TabelLaporan key={t.judul} data={t} />)}
      </>
    );
  }

  const el = document.createElement('div');
  el.id = 'lsql';
  const keep = () => { if (el.parentElement !== sta) sta.append(el); };   // halaman Statistik digambar ulang oleh aplikasi
  new MutationObserver(keep).observe(sta, { childList: true });
  keep();
  ReactDOM.createRoot(el).render(<LaporanSql />);
})();
