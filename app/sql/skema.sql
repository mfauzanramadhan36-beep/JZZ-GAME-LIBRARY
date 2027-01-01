-- Database sementara di memori, diisi dari library setiap kali laporan dibuka
CREATE TABLE game (
  id       TEXT PRIMARY KEY,
  nama     TEXT NOT NULL,
  kategori TEXT NOT NULL,
  favorit  INTEGER NOT NULL,
  rating   INTEGER NOT NULL,
  dibuka   INTEGER NOT NULL,
  total_ms INTEGER NOT NULL
);
CREATE TABLE sesi (
  game_id   TEXT NOT NULL REFERENCES game(id),
  mulai     INTEGER NOT NULL,  -- milidetik sejak 1970
  durasi_ms INTEGER NOT NULL
);
