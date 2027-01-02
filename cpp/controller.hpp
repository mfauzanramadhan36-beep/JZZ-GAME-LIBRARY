// Controller yang terbaca lewat XInput (Xbox dan yang kompatibel). Hanya membaca.
#pragma once
#include <windows.h>
#include <xinput.h>
#include <cstdio>

inline int printController() {
    int found = 0;
    for (DWORD i = 0; i < XUSER_MAX_COUNT; ++i) {
        XINPUT_STATE state{};
        if (XInputGetState(i, &state) != ERROR_SUCCESS) continue;
        std::printf("Controller %lu: tersambung\n", static_cast<unsigned long>(i + 1));
        ++found;
    }
    if (found == 0)
        std::puts("Tidak ada controller XInput yang terbaca.\n"
                  "Stik PS atau stik biasa bisa tidak muncul tanpa mode XInput.");
    return 0;
}
