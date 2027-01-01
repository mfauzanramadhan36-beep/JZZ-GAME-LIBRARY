// jzz-proc: cek apakah sebuah proses sedang berjalan, pengganti "tasklist".
// Pakai: jzz-proc.exe <nama.exe>   Keluaran: 1 (berjalan) atau 0 (tidak)
//        jzz-proc.exe --list       Keluaran per baris: pid|pid_induk|waktu_dibuat_ms|lokasi_exe (UTF-8)
// Kode keluar: 0 = berhasil, 1 = argumen salah, 2 = daftar proses gagal dibaca.
#ifndef UNICODE
#define UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <tlhelp32.h>
#include <cwchar>
#include <cstdio>
#include "controller.hpp"
#include "disk.hpp"
#include "display.hpp"
#include "gpu.hpp"
#include "memory.hpp"
#include "power.hpp"
#include "sysinfo.hpp"
#include "uptime.hpp"

// Pegangan Windows yang otomatis ditutup (RAII)
class Snapshot {
public:
    Snapshot() : h_(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)) {}
    ~Snapshot() { if (valid()) CloseHandle(h_); }
    Snapshot(const Snapshot&) = delete;
    Snapshot& operator=(const Snapshot&) = delete;
    bool valid() const { return h_ != INVALID_HANDLE_VALUE; }
    HANDLE get() const { return h_; }
private:
    HANDLE h_;
};

// Cetak waktu mulai dan lokasi exe tiap proses. Proses yang dilindungi Windows dibiarkan kosong.
static void printProcess(const PROCESSENTRY32W& entry) {
    long long created = 0;
    char path8[32768 * 3] = "";
    if (HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, entry.th32ProcessID)) {
        FILETIME start{}, stop{}, kernel{}, user{};
        if (GetProcessTimes(h, &start, &stop, &kernel, &user)) {
            const unsigned long long ticks =
                (static_cast<unsigned long long>(start.dwHighDateTime) << 32) | start.dwLowDateTime;
            // FILETIME: satuan 100 ns sejak 1601, diubah ke milidetik sejak 1970
            created = static_cast<long long>(ticks / 10000ULL) - 11644473600000LL;
        }
        static wchar_t path[32768];
        DWORD length = 32768;
        if (QueryFullProcessImageNameW(h, 0, path, &length))
            WideCharToMultiByte(CP_UTF8, 0, path, -1, path8, sizeof(path8), nullptr, nullptr);
        CloseHandle(h);
    }
    std::printf("%lu|%lu|%lld|%s\n", static_cast<unsigned long>(entry.th32ProcessID),
                static_cast<unsigned long>(entry.th32ParentProcessID), created, path8);
}

int wmain(int argc, wchar_t** argv) {
    if (argc != 2) return 1;
    if (std::wcscmp(argv[1], L"--disk") == 0) return printDisks();
    if (std::wcscmp(argv[1], L"--system") == 0) return printSystem();
    if (std::wcscmp(argv[1], L"--memory") == 0) return printMemory();
    if (std::wcscmp(argv[1], L"--power") == 0) return printPower();
    if (std::wcscmp(argv[1], L"--refresh") == 0) return printRefresh();
    if (std::wcscmp(argv[1], L"--gpu") == 0) return printGpu();
    if (std::wcscmp(argv[1], L"--uptime") == 0) return printUptime();
    if (std::wcscmp(argv[1], L"--controller") == 0) return printController();
    Snapshot snap;
    if (!snap.valid()) return 2;
    PROCESSENTRY32W entry{};
    entry.dwSize = sizeof(entry);
    if (!Process32FirstW(snap.get(), &entry)) return 2;
    if (std::wcscmp(argv[1], L"--list") == 0) {
        do {
            printProcess(entry);
        } while (Process32NextW(snap.get(), &entry));
        return 0;
    }
    do {
        if (_wcsicmp(entry.szExeFile, argv[1]) == 0) {
            std::puts("1");
            return 0;
        }
    } while (Process32NextW(snap.get(), &entry));
    std::puts("0");
    return 0;
}
