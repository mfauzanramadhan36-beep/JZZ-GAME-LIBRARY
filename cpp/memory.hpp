// 10 program pemakai RAM terbesar (proses bernama sama digabung). Tidak menutup apa pun.
#pragma once
#include <tlhelp32.h>
#include <psapi.h>
#include <algorithm>
#include <map>
#include <utility>
#include <vector>
#include "text.hpp"

inline int printMemory() {
    const HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return 2;
    std::map<std::wstring, unsigned long long> used;
    PROCESSENTRY32W entry{};
    entry.dwSize = sizeof(entry);
    for (BOOL ok = Process32FirstW(snap, &entry); ok; ok = Process32NextW(snap, &entry)) {
        const HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, entry.th32ProcessID);
        if (!h) continue;  // proses milik sistem dilewati
        PROCESS_MEMORY_COUNTERS counters{};
        if (GetProcessMemoryInfo(h, &counters, sizeof(counters)))
            used[entry.szExeFile] += counters.WorkingSetSize;
        CloseHandle(h);
    }
    CloseHandle(snap);

    std::vector<std::pair<unsigned long long, std::wstring>> list;
    for (const auto& item : used) list.emplace_back(item.second, item.first);
    std::sort(list.rbegin(), list.rend());
    for (size_t i = 0; i < list.size() && i < 10; ++i)
        std::printf("%.0f MB  -  %s\n", list[i].first / 1048576.0, utf8(list[i].second.c_str()).c_str());
    return 0;
}
