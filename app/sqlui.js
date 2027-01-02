"use strict";
// Bagian "Laporan SQL" di tab Statistik, dibuat dengan React (dimuat dari app/vendor)
(() => {
    const sta = document.getElementById('sta');
    if (!sta)
        return;
    const gaya = `#lsql{margin:24px 0;padding:18px 20px;border-radius:14px;background:rgba(20,22,28,.82);color:#eee;flex:none;grid-column:1/-1}
#lsql .h{display:flex;gap:12px;align-items:center}#lsql h3{margin:0;flex:1}#lsql h4{margin:18px 0 6px}#lsql table{width:100%;border-collapse:collapse;font-size:14px}
#lsql th,#lsql td{text-align:left;padding:7px 8px;border-top:1px solid rgba(255,255,255,.08)}`;
    function TabelLaporan({ data }) {
        return (React.createElement(React.Fragment, null,
            React.createElement("h4", null, data.judul),
            data.baris.length === 0 ? React.createElement("p", null, "Belum ada data.") : (React.createElement("table", null,
                React.createElement("thead", null,
                    React.createElement("tr", null, data.kolom.map(k => React.createElement("th", { key: k }, k)))),
                React.createElement("tbody", null, data.baris.map((b, i) => React.createElement("tr", { key: i }, b.map((v, j) => React.createElement("td", { key: j }, String(v ?? ''))))))))));
    }
    function LaporanSql() {
        const [data, setData] = React.useState(null);
        const [sibuk, setSibuk] = React.useState(false);
        const [gagal, setGagal] = React.useState(false);
        const muat = async () => {
            setSibuk(true);
            const r = await api.statSql().catch(() => null);
            setData(r);
            setGagal(!r);
            setSibuk(false);
        };
        return (React.createElement(React.Fragment, null,
            React.createElement("style", null, gaya),
            React.createElement("div", { className: "h" },
                React.createElement("h3", null, "Laporan SQL"),
                React.createElement("button", { className: "lrb", type: "button", disabled: sibuk, onClick: muat }, data ? 'Muat ulang' : 'Tampilkan')),
            gagal && React.createElement("p", null, "Laporan gagal dibuat. Jalankan Pasang.bat lagi supaya sql.js terpasang."),
            data?.map(t => React.createElement(TabelLaporan, { key: t.judul, data: t }))));
    }
    const el = document.createElement('div');
    el.id = 'lsql';
    const keep = () => { if (el.parentElement !== sta)
        sta.append(el); }; // halaman Statistik digambar ulang oleh aplikasi
    new MutationObserver(keep).observe(sta, { childList: true });
    keep();
    ReactDOM.createRoot(el).render(React.createElement(LaporanSql, null));
})();
