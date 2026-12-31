@echo off
setlocal
title Bangun JZZ Game Library (Setup + aplikasi mandiri)
cd /d "%~dp0app"
echo ==============================================
echo   Membangun Setup + aplikasi mandiri (.exe + dll)
echo ==============================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Pasang dari https://nodejs.org ^(LTS^) lalu jalankan lagi.
  pause
  exit /b 1
)
echo [1/2] Mengunduh bahan pembuat ^(butuh internet, sekali saja^)...
call npm install --no-audit --no-fund
if errorlevel 1 goto gagal
echo [2/2] Membangun...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npx electron-builder --win
if errorlevel 1 goto gagal
echo.
echo SELESAI. Hasil ada di folder: %~dp0Hasil
echo   - JZZ_GameLibrary_Setup_*.exe  = file Setup untuk dipasang
echo   - Hasil\win-unpacked\JZZ Game Library.exe = aplikasi mandiri ^(beserta dll^), bisa dibuka langsung
start "" "%~dp0Hasil"
pause
exit /b 0
:gagal
echo.
echo Gagal. Kalau ada error 'symbolic link' / winCodeSign: aktifkan Developer Mode
echo ^(Settings ^> System ^> For developers ^> Developer Mode^) atau jalankan file ini sebagai Administrator, lalu ulangi.
pause
exit /b 1
