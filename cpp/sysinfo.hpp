// Info PC: prosesor, kartu grafis, RAM, layar, lama menyala. Hanya membaca.
#pragma once
#include "text.hpp"

inline std::string cpuName() {
    wchar_t name[256] = L"";
    DWORD size = sizeof(name);
    if (RegGetValueW(HKEY_LOCAL_MACHINE, L"HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0",
                     L"ProcessorNameString", RRF_RT_REG_SZ, nullptr, name, &size) != ERROR_SUCCESS)
        return "tidak diketahui";
    return utf8(name);
}

inline int printSystem() {
    SYSTEM_INFO info{};
    GetNativeSystemInfo(&info);
    std::printf("Prosesor: %s (%lu thread)\n", cpuName().c_str(), info.dwNumberOfProcessors);

    DISPLAY_DEVICEW device{};
    device.cb = sizeof(device);
    for (DWORD i = 0; EnumDisplayDevicesW(nullptr, i, &device, 0); ++i) {
        if (!(device.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP)) continue;
        std::printf("Kartu grafis: %s\n", utf8(device.DeviceString).c_str());
        DEVMODEW mode{};
        mode.dmSize = sizeof(mode);
        if (EnumDisplaySettingsW(device.DeviceName, ENUM_CURRENT_SETTINGS, &mode))
            std::printf("Layar: %lu x %lu, %lu Hz\n", mode.dmPelsWidth, mode.dmPelsHeight,
                        mode.dmDisplayFrequency);
    }

    MEMORYSTATUSEX mem{};
    mem.dwLength = sizeof(mem);
    if (GlobalMemoryStatusEx(&mem))
        std::printf("RAM: %.1f GB, tersedia %.1f GB (terpakai %lu%%)\n", gigabytes(mem.ullTotalPhys),
                    gigabytes(mem.ullAvailPhys), mem.dwMemoryLoad);

    const unsigned long long minutes = GetTickCount64() / 60000ULL;
    std::printf("Menyala: %llu jam %llu menit\n", minutes / 60, minutes % 60);
    return 0;
}
