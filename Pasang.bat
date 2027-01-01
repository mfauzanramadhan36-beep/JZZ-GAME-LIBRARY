@echo off
setlocal
title Pasang JZZ Game Library
set "DEST=%LOCALAPPDATA%\JZZGameLibrary"
echo ================================
echo   Memasang JZZ Game Library
echo ================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Mencoba memasang otomatis lewat winget...
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  where node >nul 2>nul
  if errorlevel 1 (
    echo.
    echo Node.js belum bisa dipasang otomatis.
    echo Pasang manual dari https://nodejs.org ^(pilih LTS^), lalu jalankan Pasang.bat lagi.
    pause
    exit /b 1
  )
)

echo [1/3] Menyalin file aplikasi...
mkdir "%DEST%" 2>nul
rem pertahankan node_modules kalau sudah ada, jadi pembaruan cepat
robocopy "%~dp0app" "%DEST%\app" /E /NFL /NDL /NJH /NJS /NP /XD node_modules >nul
robocopy "%~dp0ChatServer" "%DEST%\ChatServer" /E /NFL /NDL /NJH /NJS /NP >nul
copy /Y "%~dp0Hapus.bat" "%DEST%\" >nul

echo [2/3] Mengunduh Electron ^(hanya sekali, butuh internet, agak lama^)...
pushd "%DEST%\app"
call npm install --no-audit --no-fund
popd
if not exist "%DEST%\app\node_modules\electron\dist\electron.exe" (
  echo.
  echo Gagal mengunduh Electron. Periksa koneksi internet lalu jalankan Pasang.bat lagi.
  pause
  exit /b 1
)

echo [3/3] Membuat shortcut...
set "PS=$s=New-Object -ComObject WScript.Shell;"
set "PS=%PS%foreach($p in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){"
set "PS=%PS%$l=$s.CreateShortcut($p+'\JZZ Game Library.lnk');"
set "PS=%PS%$l.TargetPath='%DEST%\app\node_modules\electron\dist\electron.exe';"
set "PS=%PS%$l.Arguments='\"%DEST%\app\"';$l.WorkingDirectory='%DEST%\app';"
set "PS=%PS%$l.IconLocation='%DEST%\app\icon.ico';$l.Save()}"
powershell -NoProfile -ExecutionPolicy Bypass -Command "%PS%"

echo.
echo Selesai. Shortcut "JZZ Game Library" ada di Desktop dan menu Start.
echo Setelah aplikasi dibuka sekali, tombol Ctrl+Alt+J bisa dipakai kapan saja untuk membukanya.
echo Data library kamu tersimpan terpisah, jadi aman saat memperbarui.
start "" "%DEST%\app\node_modules\electron\dist\electron.exe" "%DEST%\app"
pause
