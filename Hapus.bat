@echo off
title Hapus JZZ Game Library
del "%USERPROFILE%\Desktop\JZZ Game Library.lnk" 2>nul
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\JZZ Game Library.lnk" 2>nul
cd /d "%TEMP%"
rmdir /s /q "%LOCALAPPDATA%\JZZGameLibrary"
echo Aplikasi dihapus. Data library kamu masih ada di %APPDATA%\game-library
echo ^(hapus folder itu manual kalau mau dibersihkan juga^).
pause
