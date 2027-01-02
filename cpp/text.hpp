// Alat bantu teks bersama.
#pragma once
#include <windows.h>
#include <cstdio>
#include <string>

inline std::string utf8(const wchar_t* s) {
    const int n = WideCharToMultiByte(CP_UTF8, 0, s, -1, nullptr, 0, nullptr, nullptr);
    if (n <= 1) return "";
    std::string out(static_cast<size_t>(n), '\0');
    WideCharToMultiByte(CP_UTF8, 0, s, -1, &out[0], n, nullptr, nullptr);
    out.resize(static_cast<size_t>(n - 1));
    return out;
}

inline double gigabytes(unsigned long long bytes) { return bytes / 1073741824.0; }
