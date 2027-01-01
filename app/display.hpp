// Refresh rate tiap layar: yang dipakai sekarang dibanding yang tertinggi di resolusi itu. Hanya membaca.
#pragma once
#include <windows.h>
#include <cstdio>
#include "text.hpp"

// Refresh rate tertinggi untuk resolusi dan kedalaman warna yang sedang dipakai
inline DWORD maxRefresh(const wchar_t* device, const DEVMODEW& now) {
    DWORD best = now.dmDisplayFrequency;
    DEVMODEW mode{};
    mode.dmSize = sizeof(mode);
    for (DWORD i = 0; EnumDisplaySettingsW(device, i, &mode); ++i) {
        if (mode.dmPelsWidth == now.dmPelsWidth && mode.dmPelsHeight == now.dmPelsHeight &&
            mode.dmBitsPerPel == now.dmBitsPerPel && mode.dmDisplayFrequency > best)
            best = mode.dmDisplayFrequency;
    }
    return best;
}

inline int printRefresh() {
    DISPLAY_DEVICEW device{};
    device.cb = sizeof(device);
    int screens = 0;
    for (DWORD i = 0; EnumDisplayDevicesW(nullptr, i, &device, 0); ++i) {
        if (!(device.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP)) continue;
        DEVMODEW now{};
        now.dmSize = sizeof(now);
        if (!EnumDisplaySettingsW(device.DeviceName, ENUM_CURRENT_SETTINGS, &now)) continue;
        const DWORD best = maxRefresh(device.DeviceName, now);
        std::printf("Layar %d: %lu x %lu\nDipakai: %lu Hz, tertinggi: %lu Hz\n", ++screens,
                    now.dmPelsWidth, now.dmPelsHeight, now.dmDisplayFrequency, best);
        // selisih 1 Hz hanya pembulatan (mis. 59 dan 60)
        std::puts(best > now.dmDisplayFrequency + 1
                      ? "Saran: naikkan di Pengaturan Windows > Sistem > Layar > Tampilan lanjutan.\n"
                      : "Sudah yang tertinggi untuk resolusi ini.\n");
    }
    if (screens == 0) std::puts("Tidak ada layar yang terbaca.");
    return 0;
}
