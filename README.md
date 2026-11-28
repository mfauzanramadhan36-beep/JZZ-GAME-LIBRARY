[README.md](https://github.com/user-attachments/files/35558756/README.md)
# JZZ Game Library

Library game bergaya PlayStation untuk Windows. Semua game kamu ada di satu tempat, lengkap dengan chat antar pemain, pemutar musik, dan perintah suara.

![Versi](https://img.shields.io/badge/versi-2.6.0-2a6df4) ![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0a1230) ![Electron](https://img.shields.io/badge/Electron-33-47848f)

## Tampilan

![Layar pembuka](screenshots/01-layar-pembuka.png)

![Beranda](screenshots/02-beranda.png)

| Media | Musik |
| --- | --- |
| ![Media](screenshots/03-media.png) | ![Musik](screenshots/04-musik.png) |

## Fitur

- **Menu utama**: Beranda, Library, Media, Musik, Trofi, dan Statistik, lengkap dengan pintasan keyboard (panah, `Enter`, `/` untuk cari, `F` favorit).
- **Library game** dengan tampilan ala konsol: favorit, urutan terakhir dimainkan, dan cover otomatis dari ikon game.
- **Steam dan Epic Games**: game yang terpasang dibaca dari launcher dan dibuka lewat launcher aslinya. Aplikasi hanya membaca berkas launcher, tidak pernah menulis.
- **Halaman Game**: info toko, DLC, trailer, screenshot, berita, dan catatan pembaruan dari API publik Steam. Hasilnya disimpan di cache supaya tetap tampil saat offline.
- **Chat antar pemain**: satu Wi-Fi tanpa server dan tanpa kode, atau lewat internet dengan server sendiri.
- **Media**: akses cepat ke YouTube, TikTok, Google, Twitch, YouTube Music, Discord, WhatsApp, Instagram, dan SoundCloud, dengan kotak pencarian dan riwayat terakhir dibuka.
- **Pemutar musik**: membaca judul, artis, album, dan sampul dari MP3, FLAC, dan M4A.
- **Perintah suara**: tombol `V` atau `Ctrl+Alt+V`.
- **Layar pembuka** bergaya konsol dengan animasi dan musik. Bisa dimatikan di Pengaturan.
- **Data aman**: library ditulis secara atomik, ada salinan `.bak`, dan cadangan harian untuk pemulihan otomatis jika berkas rusak.

## Pasang

Butuh Windows 10/11 dan internet saat pemasangan pertama. **Node.js tidak diperlukan.**

1. Unduh repo ini (**Code > Download ZIP**) lalu ekstrak.
2. Klik dua kali `Pasang.bat`. Electron (sekitar 100 MB) diunduh sekali saja.
3. Buka lewat shortcut **JZZ Game Library** di Desktop atau menu Start.

Untuk memperbarui, jalankan `Pasang.bat` lagi. Library kamu tetap aman.

Untuk menghapus, jalankan `Hapus.bat` di `%LOCALAPPDATA%\JZZGameLibrary`. Data library tetap tersimpan di `%APPDATA%\game-library`.

> Windows mungkin menampilkan peringatan SmartScreen karena installer tidak bertanda tangan digital. Pilih **More info > Run anyway**.

## Menjalankan dari kode (untuk pengembang)

Butuh [Node.js](https://nodejs.org) 18 atau lebih baru.

```bash
cd app
npm install
npm start
```

## Chat

**Satu Wi-Fi (otomatis)**

1. Di aplikasi: tombol chat di bar atas, lalu **Aktifkan chat**.
2. Pilih **Satu Wi-Fi (otomatis)**, isi nama, lalu **Simpan & hubungkan**.
3. Ulangi di laptop temanmu (Wi-Fi sama, versi aplikasi sama).
4. Klik **+**, pilih namanya di daftar **Pemain di Wi-Fi ini**, lalu **Tambah**. Temanmu klik **Terima**.

Satu laptop otomatis menjadi pusat chat. Kalau laptop itu menutup aplikasi, laptop lain menggantikannya. Saat Windows bertanya soal firewall, pilih **Izinkan akses** untuk jaringan pribadi. Wi-Fi umum sering memblokir komunikasi antar perangkat, jadi pencarian bisa gagal di sana.

**Lewat internet**

Pilih **Server sendiri (internet)** di pengaturan chat. Panduan memasang server gratis ada di [`ChatServer/README.md`](ChatServer/README.md).

Semua pemain harus memakai **versi aplikasi yang sama**.

## Struktur proyek

```
app/          Aplikasi Electron (main.js, index.html, modul chat, musik, launcher)
ChatServer/   Server chat opsional untuk chat lewat internet (hanya Node.js)
screenshots/  Gambar tampilan untuk README
Pasang.bat    Installer: menyalin aplikasi, mengunduh Electron, membuat shortcut
Hapus.bat     Menghapus aplikasi dan shortcut
```

## Privasi

Library dan riwayat chat disimpan di laptop masing-masing. Chat lewat server tidak dienkripsi ujung ke ujung, jadi jangan kirim kata sandi atau data penting.

## Lisensi

Belum ditentukan. Tambahkan berkas `LICENSE` sebelum repo dibuat publik.
