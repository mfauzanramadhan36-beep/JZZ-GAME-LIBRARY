// Lama PC menyala sejak dinyalakan terakhir (termasuk waktu tidur)
#pragma once
#include <windows.h>
#include <cstdio>

inline int printUptime() {
    const unsigned long long minutes = GetTickCount64() / 60000ULL;
    std::printf("PC sudah menyala %llu hari %llu jam %llu menit.\n",
                minutes / 1440, minutes / 60 % 24, minutes % 60);
    if (minutes >= 3 * 1440) std::puts("Saran: mulai ulang (Restart) kalau game terasa berat.");
    return 0;
}
