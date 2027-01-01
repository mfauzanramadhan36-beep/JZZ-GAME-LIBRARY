// Status baterai dan sumber daya. Hanya membaca.
#pragma once
#include <windows.h>
#include <cstdio>

inline int printPower() {
    SYSTEM_POWER_STATUS s{};
    if (!GetSystemPowerStatus(&s)) return 2;
    std::printf("Sumber daya: %s\n", s.ACLineStatus == 1 ? "listrik (charger)"
                                     : s.ACLineStatus == 0 ? "baterai" : "tidak diketahui");
    if (s.BatteryFlag != 255 && (s.BatteryFlag & 128)) {
        std::puts("Tidak ada baterai (PC desktop).");
        return 0;
    }
    if (s.BatteryLifePercent <= 100) std::printf("Baterai: %u%%\n", s.BatteryLifePercent);
    if (s.BatteryLifeTime != static_cast<DWORD>(-1))
        std::printf("Perkiraan sisa: %lu menit\n", s.BatteryLifeTime / 60);
    if (s.ACLineStatus == 0) std::puts("Saran: sambungkan charger sebelum main game berat.");
    return 0;
}
