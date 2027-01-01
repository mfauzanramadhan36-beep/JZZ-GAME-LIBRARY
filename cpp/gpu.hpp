// Kartu grafis yang dikenali Windows. Hanya membaca.
#pragma once
#include <windows.h>
#include <cstdio>
#include <set>
#include <string>
#include "text.hpp"

inline int printGpu() {
    DISPLAY_DEVICEW device{};
    device.cb = sizeof(device);
    std::set<std::wstring> seen;   // satu kartu muncul sekali per keluaran layar
    for (DWORD i = 0; EnumDisplayDevicesW(nullptr, i, &device, 0); ++i) {
        if (device.StateFlags & DISPLAY_DEVICE_MIRRORING_DRIVER) continue;
        if (!seen.insert(device.DeviceString).second) continue;
        std::printf("%s\n", utf8(device.DeviceString).c_str());
    }
    if (seen.empty()) std::puts("Kartu grafis tidak terbaca.");
    return 0;
}
