# JZZ Chat Server

Server kecil penghubung chat antar pemain JZZ Game Library. Tanpa library tambahan, hanya Node.js.
Aplikasi menyimpan teman dan riwayat chat di laptop masing-masing; server hanya meneruskan pesan
dan menampung pesan sementara kalau temanmu sedang offline (maksimal 14 hari).

## Pasang gratis di Render (sekitar 10 menit)

1. Buat akun di github.com, lalu buat repository baru (misalnya `jzz-chat-server`, boleh Private).
2. Unggah isi folder ini (`server.js`, `package.json`) ke repository itu.
3. Buat akun di render.com, lalu klik **New > Web Service** dan pilih repository tadi.
4. Isi: **Runtime** = Node, **Build Command** = `npm install`, **Start Command** = `node server.js`, **Instance Type** = Free.
5. Di bagian **Environment**, tambah variabel `JZZ_KEY` berisi kata sandi buatanmu (misalnya `kelasA-rahasia-2026`).
   Ini penting: hanya aplikasi yang mengisi kunci yang sama yang bisa memakai servermu.
6. Klik **Create Web Service**. Tunggu sampai statusnya Live, lalu salin alamatnya
   (bentuknya `https://nama-kamu.onrender.com`).
7. Buka alamat itu di browser. Kalau muncul tulisan `JZZ Chat Server OK`, servernya jalan.

Railway, Fly.io, atau VPS sendiri juga bisa: jalankan `node server.js` dan isi variabel `JZZ_KEY`.

## Pakai di aplikasi

1. Buka JZZ Game Library, klik tombol chat di bar atas, lalu ikon roda gigi.
2. Isi **Alamat server**, **Kunci server** (sama dengan `JZZ_KEY`), nama, dan avatar. Klik Simpan & hubungkan.
3. Klik tombol **+**, bagikan **kode teman** kamu (8 karakter) ke temanmu, atau masukkan kode temanmu.
4. Temanmu menerima permintaan, lalu kalian bisa chat.

Semua temanmu harus memakai **versi aplikasi yang sama** (lihat angka `version` di `package.json` aplikasi)
dan mengisi alamat serta kunci server yang sama. Pesan hanya bisa dikirim antar versi yang sama.

## Hal yang perlu diketahui

- **Server gratis bisa tertidur.** Render Free tidur kalau lama tidak ada aktivitas. Saat pertama dibuka bisa
  butuh 30-60 detik untuk bangun. Aplikasi mencoba menyambung lagi otomatis.
- **Data di server tidak permanen** pada paket gratis (bisa hilang saat server dimulai ulang). Itu aman:
  aplikasi menyimpan daftar teman dan riwayat sendiri, lalu menyinkronkannya lagi saat tersambung.
  Yang bisa hilang hanya pesan offline yang belum sempat diterima.
- **Privasi.** Lalu lintas memakai HTTPS (otomatis di Render), tetapi pesan tidak dienkripsi ujung ke ujung.
  Sebagai pemilik server, kamu secara teknis bisa melihat pesan yang sedang antre. Jangan kirim kata sandi
  atau data penting lewat chat ini.
- **Batas.** Pesan maksimal 2000 karakter, 25 pesan per 10 detik per orang, maksimal 5000 akun.
- **Mencoba di satu laptop:** `node server.js` lalu isi alamat `http://localhost:3000` di aplikasi
  (tanpa kunci kalau `JZZ_KEY` tidak diisi).
