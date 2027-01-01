"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Statistik permainan dengan SQL (SQLite lewat sql.js, database di memori; games.json tidak diubah)
const fs = require("fs");
const path = require("path");
const baca = (nama) => fs.readFileSync(path.join(__dirname, 'sql', nama), 'utf8');
async function laporan(games) {
    const SQL = await require('sql.js')();
    const db = new SQL.Database();
    try {
        db.run(baca('skema.sql'));
        for (const g of games) {
            db.run('INSERT OR IGNORE INTO game VALUES (?, ?, ?, ?, ?, ?, ?)', [String(g.id), String(g.name || '-'), g.cat || 'Tanpa kategori', g.fav ? 1 : 0, g.rating || 0, g.plays || 0, g.ms || 0]);
            for (const s of g.hist || [])
                db.run('INSERT INTO sesi VALUES (?, ?, ?)', [String(g.id), s.s, s.ms]);
        }
        return baca('laporan.sql').split(/^-- @judul /m).slice(1).map((blok) => {
            const i = blok.indexOf('\n'), st = db.prepare(blok.slice(i + 1));
            const kolom = st.getColumnNames(), baris = [];
            while (st.step())
                baris.push(st.get());
            st.free();
            return { judul: blok.slice(0, i).trim(), kolom, baris };
        });
    }
    finally {
        db.close();
    }
}
module.exports = { laporan };
