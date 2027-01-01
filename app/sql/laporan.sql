-- @judul 10 game paling lama dimainkan
SELECT nama AS "Game", ROUND(total_ms / 3600000.0, 1) AS "Jam", dibuka AS "Dibuka"
FROM game
WHERE total_ms > 0
ORDER BY total_ms DESC
LIMIT 10;

-- @judul Waktu main per kategori
SELECT kategori AS "Kategori", COUNT(*) AS "Jumlah game", ROUND(SUM(total_ms) / 3600000.0, 1) AS "Jam"
FROM game
GROUP BY kategori
ORDER BY SUM(total_ms) DESC;

-- @judul Hari paling sering bermain
SELECT CASE strftime('%w', mulai / 1000, 'unixepoch', 'localtime')
         WHEN '0' THEN 'Minggu' WHEN '1' THEN 'Senin' WHEN '2' THEN 'Selasa' WHEN '3' THEN 'Rabu'
         WHEN '4' THEN 'Kamis' WHEN '5' THEN 'Jumat' ELSE 'Sabtu'
       END AS "Hari",
       COUNT(*) AS "Sesi",
       ROUND(AVG(durasi_ms) / 60000.0) AS "Rata-rata menit"
FROM sesi
GROUP BY 1
ORDER BY COUNT(*) DESC;

-- @judul Belum pernah dimainkan
SELECT nama AS "Game", kategori AS "Kategori"
FROM game
WHERE dibuka = 0 AND total_ms = 0
ORDER BY nama COLLATE NOCASE
LIMIT 20;
