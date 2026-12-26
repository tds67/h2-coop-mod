// H2 Private Co-op by tds67 / diamondtds
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <vector>

namespace {
    struct WindowSearch {
        DWORD process;
        HWND window;
    };

    BOOL CALLBACK findH2Window(HWND window, LPARAM context) {
        auto& search = *reinterpret_cast<WindowSearch*>(context);
        DWORD process = 0;
        GetWindowThreadProcessId(window, &process);
        if (process != search.process || !IsWindowVisible(window)) return TRUE;
        wchar_t name[16]{};
        if (!GetClassNameW(window, name, ARRAYSIZE(name)) || wcscmp(name, L"H2") != 0) return TRUE;
        search.window = window;
        return FALSE;
    }

    HWND gameWindow(DWORD process) {
        if (!process) return nullptr;
        WindowSearch search{process, nullptr};
        EnumWindows(findH2Window, reinterpret_cast<LPARAM>(&search));
        return search.window;
    }

    int devices() {
        auto module = LoadLibraryExW(L"xinput9_1_0.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
        using Read = DWORD (WINAPI*)(DWORD, XINPUT_STATE*);
        const auto read = module ? reinterpret_cast<Read>(GetProcAddress(module, "XInputGetState")) : nullptr;
        if (!read) return 1;
        bool comma = false;
        std::printf("[");
        for (DWORD slot = 0; slot < XUSER_MAX_COUNT; ++slot) {
            XINPUT_STATE value{};
            if (read(slot, &value) != ERROR_SUCCESS) continue;
            std::printf("%s%lu", comma ? "," : "", static_cast<unsigned long>(slot));
            comma = true;
        }
        std::printf("]\n");
        return 0;
    }

    int tile(DWORD launcher, const std::vector<DWORD>& players) {
        std::vector<HWND> windows(players.size());
        const ULONGLONG deadline = GetTickCount64() + 28000;
        bool complete = false;
        do {
            complete = true;
            for (size_t i = 0; i < players.size(); ++i) {
                windows[i] = gameWindow(players[i]);
                if (!windows[i]) complete = false;
            }
            if (!complete) Sleep(150);
        } while (!complete && GetTickCount64() < deadline);
        if (!complete) {
            std::fprintf(stderr, "An H2 window did not open.\n");
            return 1;
        }
        RECT desktop{};
        if (!SystemParametersInfoW(SPI_GETWORKAREA, 0, &desktop, 0)) return 1;
        if (const HWND window = gameWindow(launcher)) ShowWindow(window, SW_MINIMIZE);
        const int width = desktop.right - desktop.left;
        const int height = desktop.bottom - desktop.top;
        const bool stack = windows.size() == 2 && width < 2 * height;
        const int columns = stack ? 1 : 2;
        const int rows = windows.size() == 2 && !stack ? 1 : 2;
        for (size_t i = 0; i < windows.size(); ++i) {
            const int col = static_cast<int>(i % columns);
            const int row = static_cast<int>(i / columns);
            const int x = desktop.left + (width * col) / columns;
            const int y = desktop.top + (height * row) / rows;
            const int w = (width * (col + 1)) / columns - (width * col) / columns;
            const int h = (height * (row + 1)) / rows - (height * row) / rows;
            auto window = windows[i];
            ShowWindow(window, SW_RESTORE);
            const auto style = GetWindowLongPtrW(window, GWL_STYLE);
            SetWindowLongPtrW(window, GWL_STYLE, style & ~static_cast<LONG_PTR>(WS_OVERLAPPEDWINDOW));
            if (!SetWindowPos(window, nullptr, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED)) {
                std::fprintf(stderr, "Windows could not place an H2 window.\n");
                return 1;
            }
        }
        SetForegroundWindow(windows.front());
        return 0;
    }
}

int wmain(int argc, wchar_t** argv) {
    SetProcessDPIAware();
    if (argc == 2 && wcscmp(argv[1], L"devices") == 0) return devices();
    if (argc == 3 && wcscmp(argv[1], L"restore") == 0) {
        const auto window = gameWindow(wcstoul(argv[2], nullptr, 10));
        if (window) {
            ShowWindow(window, SW_RESTORE);
            SetForegroundWindow(window);
        }
        return 0;
    }
    if (argc >= 5 && argc <= 7 && wcscmp(argv[1], L"tile") == 0) {
        std::vector<DWORD> players;
        for (int index = 3; index < argc; ++index) players.push_back(wcstoul(argv[index], nullptr, 10));
        return tile(wcstoul(argv[2], nullptr, 10), players);
    }
    return 1;
}
