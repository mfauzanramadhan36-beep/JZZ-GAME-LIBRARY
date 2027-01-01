// Ruang kosong tiap drive tetap (hard disk / SSD). Hanya membaca.
#pragma once
#include <windows.h>
#include <cstdio>

// Keluaran per baris: huruf_drive|byte_kosong|byte_total
inline int printDisks() {
    const DWORD drives = GetLogicalDrives();
    if (drives == 0) return 2;
    for (int i = 0; i < 26; ++i) {
        if (!(drives & (1u << i))) continue;
        const wchar_t root[] = {static_cast<wchar_t>(L'A' + i), L':', L'\\', 0};
        if (GetDriveTypeW(root) != DRIVE_FIXED) continue;  // lewati CD, flashdisk, jaringan
        ULARGE_INTEGER freeForUser{}, total{};
        if (!GetDiskFreeSpaceExW(root, &freeForUser, &total, nullptr)) continue;
        std::printf("%c|%llu|%llu\n", 'A' + i, static_cast<unsigned long long>(freeForUser.QuadPart),
                    static_cast<unsigned long long>(total.QuadPart));
    }
    return 0;
}
