@echo off
cd /d "%~dp0app\bin"
echo Cek bagian Rust:
jzz-core.exe check
echo.
echo Cek bagian C++ (harus muncul angka 1):
jzz-proc.exe explorer.exe
echo.
pause
