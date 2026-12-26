// H2 Private Co-op by tds67 / diamondtds
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>

namespace {
    constexpr DWORD unavailable = 4;

    DWORD physicalSlot(DWORD requested) {
        wchar_t seat[8]{};
        const DWORD size = GetEnvironmentVariableW(L"TDS67_COOP_PAD", seat, 8);
        if (size == 0) return requested;
        if (requested == 0 && size == 1 && seat[0] >= L'0' && seat[0] <= L'3') {
            return static_cast<DWORD>(seat[0] - L'0');
        }
        return unavailable;
    }

    HMODULE systemXInput() {
        // Use the full system path even when this adapter has the same filename.
        static HMODULE module = [] {
            wchar_t path[MAX_PATH]{};
            const UINT length = GetSystemDirectoryW(path, MAX_PATH);
            constexpr wchar_t suffix[] = L"\\xinput9_1_0.dll";
            if (!length || length + ARRAYSIZE(suffix) > MAX_PATH) return HMODULE{};
            for (UINT index = 0; index < ARRAYSIZE(suffix); ++index) path[length + index] = suffix[index];
            return LoadLibraryExW(path, nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
        }();
        return module;
    }
}

extern "C" DWORD WINAPI SeatGetState(DWORD requested, XINPUT_STATE* state) {
    if (!state) return ERROR_BAD_ARGUMENTS;
    *state = {};
    const DWORD slot = physicalSlot(requested);
    if (slot >= unavailable) return ERROR_DEVICE_NOT_CONNECTED;
    using Read = DWORD (WINAPI*)(DWORD, XINPUT_STATE*);
    static const auto read = reinterpret_cast<Read>(GetProcAddress(systemXInput(), "XInputGetState"));
    return read ? read(slot, state) : ERROR_DEVICE_NOT_CONNECTED;
}

extern "C" DWORD WINAPI SeatSetState(DWORD requested, XINPUT_VIBRATION* vibration) {
    if (!vibration) return ERROR_BAD_ARGUMENTS;
    const DWORD slot = physicalSlot(requested);
    if (slot >= unavailable) return ERROR_DEVICE_NOT_CONNECTED;
    using Write = DWORD (WINAPI*)(DWORD, XINPUT_VIBRATION*);
    static const auto write = reinterpret_cast<Write>(GetProcAddress(systemXInput(), "XInputSetState"));
    return write ? write(slot, vibration) : ERROR_DEVICE_NOT_CONNECTED;
}
