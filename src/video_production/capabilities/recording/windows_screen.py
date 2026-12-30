"""The windows and monitors of a Windows computer, and a small picture of each. Nothing the tool depends on lists them, so
Windows is called through ctypes."""

from collections.abc import Callable, Generator
import contextlib
import ctypes
from ctypes import wintypes
import functools
from pathlib import PureWindowsPath
import struct
import sys
import time
from typing import NamedTuple
import zlib

from video_production.schemas import VideoProductionError

assert sys.platform == "win32"

# Sizes and places in real pixels, whatever each monitor is scaled by.
PER_MONITOR_AWARE = ctypes.c_void_p(-4)
EXTENDED_STYLE = -20
OWNER = 4
TOPMOST = 0x8
TOOL_WINDOW = 0x80
APP_WINDOW = 0x40000
NO_ACTIVATE = 0x8000000
CLOAKED = 14
FRAME_BOUNDS = 9
PRIMARY = 1
NEAREST = 2
# Draws what a window shows as the desktop has it, which is the only way for one drawn by the graphics card.
RENDER_FULL_CONTENT = 2
COPY = 0x00CC0020
SMOOTHLY = 4
QUERY_LIMITED_INFORMATION = 0x1000
EVERY_PROCESS = 2
LONGEST_PATH = 32768
# Held by whichever process of the tool has a window drawn, and how long another waits for it before it goes without.
DRAWING = "Local\\video-production-drawing"
DRAWING_MILLISECONDS = 3000
WAIT_TIMEOUT = 258
# Of the ways to open a minimized window, the one that does not make it the one in use, and has it as large as it was.
SHOW_WITHOUT_FOCUS = 4
BEHIND_ALL = 1
# Neither moves, resizes, nor focuses it, and does not wait for a program that does not answer.
ONLY_ORDER = 0x1 | 0x2 | 0x10 | 0x4000
OPEN_SECONDS = 2
# How long its program gets to draw it.
DRAW_SECONDS = 0.3
# The least a graphics card's encoder takes. Smaller ones are the helper windows some programs keep on screen.
LEAST_WIDTH, LEAST_HEIGHT = 160, 128
# The window Windows itself puts around an app from its store, whose own window, and process, is inside it.
APP_FRAME = "ApplicationFrameWindow"
DESKTOP = ("Progman", "WorkerW")


class Screen(NamedTuple):
    """A monitor."""

    handle: int
    width: int
    height: int
    is_primary: bool


class Window(NamedTuple):
    """A window that is open, which others may cover. Windows does not draw a minimized one, so that has no size."""

    handle: int
    title: str
    program: str
    process: int
    width: int
    height: int
    is_minimized: bool


class _MonitorInfo(ctypes.Structure):
    _fields_ = (
        ("size", wintypes.DWORD),
        ("area", wintypes.RECT),
        ("work", wintypes.RECT),
        ("flags", wintypes.DWORD),
        ("device", wintypes.WCHAR * 32),
    )


class _BitmapHeader(ctypes.Structure):
    _fields_ = (
        ("size", wintypes.DWORD),
        ("width", wintypes.LONG),
        ("height", wintypes.LONG),
        ("planes", wintypes.WORD),
        ("bits", wintypes.WORD),
        ("compression", wintypes.DWORD),
        ("image_size", wintypes.DWORD),
        ("x_resolution", wintypes.LONG),
        ("y_resolution", wintypes.LONG),
        ("colors_used", wintypes.DWORD),
        ("colors_important", wintypes.DWORD),
    )


class _ProcessEntry(ctypes.Structure):
    _fields_ = (
        ("size", wintypes.DWORD),
        ("usage", wintypes.DWORD),
        ("process", wintypes.DWORD),
        ("heap", ctypes.c_size_t),
        ("module", wintypes.DWORD),
        ("threads", wintypes.DWORD),
        ("parent", wintypes.DWORD),
        ("priority", wintypes.LONG),
        ("flags", wintypes.DWORD),
        ("file", wintypes.WCHAR * 260),
    )


_EnumWindows = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
_EnumMonitors = ctypes.WINFUNCTYPE(
    wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM
)


@functools.cache
def _user32() -> ctypes.WinDLL:
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.SetThreadDpiAwarenessContext.argtypes = (ctypes.c_void_p,)
    user32.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
    user32.EnumWindows.argtypes = (_EnumWindows, wintypes.LPARAM)
    user32.EnumChildWindows.argtypes = (wintypes.HWND, _EnumWindows, wintypes.LPARAM)
    user32.EnumDisplayMonitors.argtypes = (
        wintypes.HDC,
        ctypes.POINTER(wintypes.RECT),
        _EnumMonitors,
        wintypes.LPARAM,
    )
    user32.MonitorFromWindow.argtypes = (wintypes.HWND, wintypes.DWORD)
    user32.MonitorFromWindow.restype = wintypes.HMONITOR
    user32.GetMonitorInfoW.argtypes = (wintypes.HMONITOR, ctypes.POINTER(_MonitorInfo))
    for call in (user32.IsWindow, user32.IsWindowVisible, user32.IsIconic, user32.IsHungAppWindow):
        call.argtypes = (wintypes.HWND,)
        call.restype = wintypes.BOOL
    user32.ShowWindowAsync.argtypes = (wintypes.HWND, ctypes.c_int)
    user32.SetWindowPos.argtypes = (wintypes.HWND, wintypes.HWND, *(ctypes.c_int,) * 4, wintypes.UINT)
    user32.GetWindow.argtypes = (wintypes.HWND, wintypes.UINT)
    user32.GetWindow.restype = wintypes.HWND
    user32.GetWindowLongPtrW.argtypes = (wintypes.HWND, ctypes.c_int)
    user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
    user32.GetWindowTextLengthW.argtypes = (wintypes.HWND,)
    user32.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    user32.GetClassNameW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    user32.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    user32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    user32.GetDC.argtypes = (wintypes.HWND,)
    user32.GetDC.restype = wintypes.HDC
    user32.ReleaseDC.argtypes = (wintypes.HWND, wintypes.HDC)
    user32.PrintWindow.argtypes = (wintypes.HWND, wintypes.HDC, wintypes.UINT)
    user32.PrintWindow.restype = wintypes.BOOL
    return user32


@functools.cache
def _gdi32() -> ctypes.WinDLL:
    gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
    gdi32.CreateCompatibleDC.argtypes = (wintypes.HDC,)
    gdi32.CreateCompatibleDC.restype = wintypes.HDC
    gdi32.CreateCompatibleBitmap.argtypes = (wintypes.HDC, ctypes.c_int, ctypes.c_int)
    gdi32.CreateCompatibleBitmap.restype = wintypes.HBITMAP
    gdi32.SelectObject.argtypes = (wintypes.HDC, wintypes.HGDIOBJ)
    gdi32.SelectObject.restype = wintypes.HGDIOBJ
    gdi32.DeleteObject.argtypes = (wintypes.HGDIOBJ,)
    gdi32.DeleteDC.argtypes = (wintypes.HDC,)
    gdi32.SetStretchBltMode.argtypes = (wintypes.HDC, ctypes.c_int)
    gdi32.StretchBlt.argtypes = (
        *(wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int),
        *(wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int),
        wintypes.DWORD,
    )
    gdi32.StretchBlt.restype = wintypes.BOOL
    gdi32.GetDIBits.argtypes = (
        *(wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT, ctypes.c_void_p),
        *(ctypes.POINTER(_BitmapHeader), wintypes.UINT),
    )
    return gdi32


@functools.cache
def _dwmapi() -> ctypes.WinDLL:
    dwmapi = ctypes.WinDLL("dwmapi")
    dwmapi.DwmGetWindowAttribute.argtypes = (wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD)
    dwmapi.DwmGetWindowAttribute.restype = ctypes.c_long
    return dwmapi


@functools.cache
def _kernel32() -> ctypes.WinDLL:
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.QueryFullProcessImageNameW.argtypes = (
        *(wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR),
        ctypes.POINTER(wintypes.DWORD),
    )
    kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
    kernel32.CloseHandle.argtypes = (wintypes.HANDLE,)
    kernel32.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
    kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    for call in (kernel32.Process32FirstW, kernel32.Process32NextW):
        call.argtypes = (wintypes.HANDLE, ctypes.POINTER(_ProcessEntry))
        call.restype = wintypes.BOOL
    kernel32.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
    kernel32.CreateMutexW.restype = wintypes.HANDLE
    kernel32.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.ReleaseMutex.argtypes = (wintypes.HANDLE,)
    return kernel32


def screens() -> list[Screen]:
    """The monitors, the main one first, and the others from left to right."""
    with _real_pixels():
        handles = sorted(_monitor_handles(), key=lambda handle: _monitor_info(handle).area.left)
        found = [_screen(handle) for handle in handles]
    return sorted(found, key=lambda screen: not screen.is_primary)


def screen_numbered(number: int) -> Screen:
    """The monitor that is `number` of `screens`, counting from 1."""
    there = screens()
    if not 1 <= number <= len(there):
        raise VideoProductionError(
            f"There is no monitor {number}. They are numbered from 1 to {len(there)}.", "no-such-monitor"
        )
    return there[number - 1]


def windows() -> list[Window]:
    """The windows a person would know as open, the one in front first."""
    handles: list[int] = []

    def found(handle: int, _: int) -> bool:
        handles.append(handle)
        return True

    with _real_pixels():
        _user32().EnumWindows(_EnumWindows(found), 0)
        return [window for handle in handles if (window := _window(handle)) is not None]


def is_open(handle: int) -> bool:
    """Whether there still is a window with this handle."""
    return bool(_user32().IsWindow(handle))


def is_minimized(handle: int) -> bool:
    return bool(_user32().IsIconic(handle))


def open_behind(handle: int) -> bool:
    """Open a minimized window behind the others, while the one in use stays that. Returns whether it opened, which it
    does not when its program runs as administrator and this one does not."""
    user32 = _user32()
    # Going behind all others would end that it is kept on top of them.
    if not user32.GetWindowLongPtrW(handle, EXTENDED_STYLE) & TOPMOST:
        user32.SetWindowPos(handle, BEHIND_ALL, 0, 0, 0, 0, ONLY_ORDER)
    user32.ShowWindowAsync(handle, SHOW_WITHOUT_FOCUS)
    until = time.monotonic() + OPEN_SECONDS
    while is_minimized(handle):
        if time.monotonic() > until:
            return False
        time.sleep(0.01)
    time.sleep(DRAW_SECONDS)
    return True


def screen_of(window: Window) -> Screen:
    """The monitor most of the window is on."""
    with _real_pixels():
        return _screen(_user32().MonitorFromWindow(window.handle, NEAREST))


def parent_of(process: int) -> int | None:
    """The process that started `process`; None when that is not known."""
    kernel32 = _kernel32()
    entry = _ProcessEntry(size=ctypes.sizeof(_ProcessEntry))
    listing = kernel32.CreateToolhelp32Snapshot(EVERY_PROCESS, 0)
    try:
        more = kernel32.Process32FirstW(listing, ctypes.byref(entry))
        while more:
            if entry.process == process:
                return entry.parent
            more = kernel32.Process32NextW(listing, ctypes.byref(entry))
        return None
    finally:
        kernel32.CloseHandle(listing)


def picture_of_window(window: Window, width: int, height: int) -> bytes | None:
    """The window as a PNG that fits in `width` by `height`; None when it cannot be drawn now."""
    # One that does not answer would keep whoever asks it to draw waiting.
    if window.is_minimized or _user32().IsHungAppWindow(window.handle):
        return None
    with _real_pixels():
        whole = wintypes.RECT()
        _user32().GetWindowRect(window.handle, ctypes.byref(whole))
        shown = _bounds(window.handle)
        size = (whole.right - whole.left, whole.bottom - whole.top)
        # What a window is drawn with has the invisible edges it is resized by, which are not in what it shows.
        inside = (shown.left - whole.left, shown.top - whole.top, window.width, window.height)

        def draw(context: int) -> bool:
            return bool(_user32().PrintWindow(window.handle, context, RENDER_FULL_CONTENT))

        with _drawing_alone() as alone:
            return _picture(draw, size, inside, width, height) if alone else None


def picture_of_screen(screen: Screen, width: int, height: int) -> bytes | None:
    """The monitor as a PNG that fits in `width` by `height`; None when it cannot be read now."""
    with _real_pixels():
        area = _monitor_info(screen.handle).area
        size = (area.right - area.left, area.bottom - area.top)
        desktop = _user32().GetDC(None)
        try:

            def draw(context: int) -> bool:
                return bool(_gdi32().StretchBlt(context, 0, 0, *size, desktop, area.left, area.top, *size, COPY))

            return _picture(draw, size, (0, 0, *size), width, height)
        finally:
            _user32().ReleaseDC(None, desktop)


@contextlib.contextmanager
def _real_pixels() -> Generator[None]:
    before = _user32().SetThreadDpiAwarenessContext(PER_MONITOR_AWARE)
    try:
        yield
    finally:
        _user32().SetThreadDpiAwarenessContext(before)


@contextlib.contextmanager
def _drawing_alone() -> Generator[bool]:
    """Held while a window is drawn, by one thread of one process at a time; gives whether it is. When two have the same
    window drawn at once, Windows can go on giving whoever records it the picture from then."""
    kernel32 = _kernel32()
    mutex = kernel32.CreateMutexW(None, False, DRAWING)
    alone = kernel32.WaitForSingleObject(mutex, DRAWING_MILLISECONDS) != WAIT_TIMEOUT
    try:
        yield alone
    finally:
        if alone:
            kernel32.ReleaseMutex(mutex)
        kernel32.CloseHandle(mutex)


def _monitor_handles() -> list[int]:
    handles: list[int] = []

    def found(handle: int, _context: int, _area: object, _: int) -> bool:
        handles.append(handle)
        return True

    _user32().EnumDisplayMonitors(None, None, _EnumMonitors(found), 0)
    return handles


def _monitor_info(handle: int) -> _MonitorInfo:
    info = _MonitorInfo(size=ctypes.sizeof(_MonitorInfo))
    _user32().GetMonitorInfoW(handle, ctypes.byref(info))
    return info


def _screen(handle: int) -> Screen:
    info = _monitor_info(handle)
    area = info.area
    return Screen(
        handle=handle,
        width=area.right - area.left,
        height=area.bottom - area.top,
        is_primary=bool(info.flags & PRIMARY),
    )


def _window(handle: int) -> Window | None:
    """The window as a person would know it; None for one they would not."""
    user32 = _user32()
    if not user32.IsWindowVisible(handle) or _attribute(handle, CLOAKED, wintypes.DWORD()):
        return None
    style = user32.GetWindowLongPtrW(handle, EXTENDED_STYLE)
    if style & TOOL_WINDOW or (style & NO_ACTIVATE and not style & APP_WINDOW):
        return None
    # A dialog goes with the window it belongs to, unless its program gives it a place of its own.
    if user32.GetWindow(handle, OWNER) and not style & APP_WINDOW:
        return None
    title, kind = _title(handle), _class_name(handle)
    if not title or kind in DESKTOP:
        return None
    is_minimized = bool(user32.IsIconic(handle))
    bounds = wintypes.RECT() if is_minimized else _bounds(handle)
    width, height = bounds.right - bounds.left, bounds.bottom - bounds.top
    if not is_minimized and (width < LEAST_WIDTH or height < LEAST_HEIGHT):
        return None
    process = _process(handle)
    if kind == APP_FRAME:
        process = _process_inside(handle, process)
    return Window(handle, title, _program(process), process, width, height, is_minimized)


def _attribute(handle: int, attribute: int, into: ctypes._SimpleCData) -> int:
    _dwmapi().DwmGetWindowAttribute(handle, attribute, ctypes.byref(into), ctypes.sizeof(into))
    return into.value


def _bounds(handle: int) -> wintypes.RECT:
    """Where the window shows, which leaves out its shadow and the invisible edges it is resized by."""
    bounds = wintypes.RECT()
    if _dwmapi().DwmGetWindowAttribute(handle, FRAME_BOUNDS, ctypes.byref(bounds), ctypes.sizeof(bounds)) != 0:
        _user32().GetWindowRect(handle, ctypes.byref(bounds))
    return bounds


def _title(handle: int) -> str:
    text = ctypes.create_unicode_buffer(_user32().GetWindowTextLengthW(handle) + 1)
    _user32().GetWindowTextW(handle, text, len(text))
    return text.value.strip()


def _class_name(handle: int) -> str:
    text = ctypes.create_unicode_buffer(256)
    _user32().GetClassNameW(handle, text, len(text))
    return text.value


def _process(handle: int) -> int:
    process = wintypes.DWORD()
    _user32().GetWindowThreadProcessId(handle, ctypes.byref(process))
    return process.value


def _process_inside(frame: int, own: int) -> int:
    """The process of the app `frame` is around, which is the one that plays its sound."""
    others: list[int] = []

    def found(handle: int, _: int) -> bool:
        process = _process(handle)
        if process != own:
            others.append(process)
        return not others

    _user32().EnumChildWindows(frame, _EnumWindows(found), 0)
    return others[0] if others else own


def _program(process: int) -> str:
    """What the program's file is called, without its extension; empty when Windows does not say."""
    kernel32 = _kernel32()
    handle = kernel32.OpenProcess(QUERY_LIMITED_INFORMATION, False, process)
    if not handle:
        return ""
    try:
        path, length = ctypes.create_unicode_buffer(LONGEST_PATH), wintypes.DWORD(LONGEST_PATH)
        named = kernel32.QueryFullProcessImageNameW(handle, 0, path, ctypes.byref(length))
        return PureWindowsPath(path.value).stem if named else ""
    finally:
        kernel32.CloseHandle(handle)


def _picture(
    draw: Callable[[int], bool], size: tuple[int, int], inside: tuple[int, int, int, int], width: int, height: int
) -> bytes | None:
    """What `draw` draws at `size`, of which the part `inside` is kept, made to fit in `width` by `height`."""
    left, top, across, down = inside
    scale = min(width / across, height / down, 1)
    small = (max(1, round(across * scale)), max(1, round(down * scale)))
    with _canvas(*size) as (full, _), _canvas(*small) as (fitted, bitmap):
        if not draw(full):
            return None
        _gdi32().SetStretchBltMode(fitted, SMOOTHLY)
        _gdi32().StretchBlt(fitted, 0, 0, *small, full, left, top, across, down, COPY)
        return _png(fitted, bitmap, *small)


@contextlib.contextmanager
def _canvas(width: int, height: int) -> Generator[tuple[int, int]]:
    """A context to draw in, `width` by `height`, and the bitmap it draws on."""
    user32, gdi32 = _user32(), _gdi32()
    desktop = user32.GetDC(None)
    context = gdi32.CreateCompatibleDC(desktop)
    bitmap = gdi32.CreateCompatibleBitmap(desktop, width, height)
    before = gdi32.SelectObject(context, bitmap)
    try:
        yield context, bitmap
    finally:
        gdi32.SelectObject(context, before)
        gdi32.DeleteObject(bitmap)
        gdi32.DeleteDC(context)
        user32.ReleaseDC(None, desktop)


def _png(context: int, bitmap: int, width: int, height: int) -> bytes | None:
    # A negative height has the rows come from the top down.
    header = _BitmapHeader(size=ctypes.sizeof(_BitmapHeader), width=width, height=-height, planes=1, bits=32)
    pixels = ctypes.create_string_buffer(width * height * 4)
    if not _gdi32().GetDIBits(context, bitmap, 0, height, pixels, ctypes.byref(header), 0):
        return None
    colors = bytearray(width * height * 3)
    colors[0::3], colors[1::3], colors[2::3] = pixels.raw[2::4], pixels.raw[1::4], pixels.raw[0::4]
    row = width * 3
    rows = b"".join(b"\0" + colors[start : start + row] for start in range(0, len(colors), row))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    about = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", about) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b"")
