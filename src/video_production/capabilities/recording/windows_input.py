"""Keys and the mouse for one window of a Windows computer: as messages to it, which leaves those of the person alone, or
for real, as if the person used them. Nothing the tool depends on does either, so Windows is called through ctypes."""

from abc import ABC, abstractmethod
from collections.abc import Generator
import contextlib
import ctypes
from ctypes import wintypes
import functools
import sys
import time

from pydantic import BaseModel, Field, ValidationError

from video_production.capabilities.recording.input import BUTTON, KEYS
from video_production.capabilities.recording.windows_screen import PER_MONITOR_AWARE, Window, is_open
from video_production.schemas import VideoProductionError
from video_production.shared.config import local_directory
from video_production.shared.files import read_atomically, write_atomically

assert sys.platform == "win32"

KEY_DOWN, KEY_UP = 0x100, 0x101
MOUSE_MOVE, MOUSE_WHEEL = 0x200, 0x20A
# The messages for a button that goes down and up, how it is named among those held, and what `SendInput` takes for both.
BUTTONS = {
    f"{BUTTON}left": (0x201, 0x202, 0x1, 0x2, 0x4),
    f"{BUTTON}right": (0x204, 0x205, 0x2, 0x8, 0x10),
    f"{BUTTON}middle": (0x207, 0x208, 0x10, 0x20, 0x40),
}
WHEEL_CLICK = 120
# Windows does not say which keys share their scan code with one of the number pad.
EXTENDED = frozenset(("page-up", "page-down", "end", "home", "left", "up", "right", "down", "insert", "delete"))
TO_SCAN_CODE = 0
ACCESS_DENIED = 5
OF_MOUSE, OF_KEYBOARD = 0, 1
REAL_EXTENDED, REAL_UP, REAL_SCAN_CODE = 0x1, 0x2, 0x8
REAL_MOVE, REAL_WHEEL, REAL_ALL_MONITORS, REAL_ABSOLUTE = 0x1, 0x800, 0x4000, 0x8000
# Where all monitors together start, and how large they are, as `GetSystemMetrics` has it.
ALL_MONITORS = (76, 77, 78, 79)
# A key no keyboard has and no program knows. Windows lets a program bring a window to the front only just after input.
MEANINGLESS = 0xE8
FRONT_SECONDS = 2
# How far apart the places of a mouse that moves are, and how often a wait looks whether to go on.
MOVE_SECONDS = 0.008
LOOK_SECONDS = 0.03
# How much longer than it takes at the least to wait for the computer to be free.
MOST_WAIT_SECONDS = 60
# Windows counts what is sent as the person's, by the same clock, which goes in steps of 16.
SAME_MILLISECONDS = 50


class _Mouse(ctypes.Structure):
    _fields_ = (
        ("x", wintypes.LONG),
        ("y", wintypes.LONG),
        ("data", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("extra", ctypes.c_size_t),
    )


class _Key(ctypes.Structure):
    _fields_ = (
        ("key", wintypes.WORD),
        ("scan", wintypes.WORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("extra", ctypes.c_size_t),
    )


class _Either(ctypes.Union):
    _fields_ = (("mouse", _Mouse), ("key", _Key))


class _Input(ctypes.Structure):
    _fields_ = (("kind", wintypes.DWORD), ("of", _Either))


class _LastInput(ctypes.Structure):
    _fields_ = (("size", wintypes.UINT), ("time", wintypes.DWORD))


class _Operated(BaseModel):
    """A window as the last command left it."""

    process: int
    x: float = 0.5
    y: float = 0.5
    down: list[str] = Field(default_factory=list)


class _Remembered(BaseModel):
    """What one command leaves for the next. Windows does not know what is sent to a window as a message."""

    windows: dict[int, _Operated] = Field(default_factory=dict)
    sent_at: int | None = Field(default=None, description="When the last real input was sent, by the system's clock")


@functools.cache
def _user32() -> ctypes.WinDLL:
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.PostMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    user32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(_Input), ctypes.c_int)
    user32.GetLastInputInfo.argtypes = (ctypes.POINTER(_LastInput),)
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.SetForegroundWindow.argtypes = (wintypes.HWND,)
    user32.GetClientRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    user32.ClientToScreen.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.POINT))
    user32.GetCursorPos.argtypes = (ctypes.POINTER(wintypes.POINT),)
    user32.VkKeyScanW.argtypes = (wintypes.WCHAR,)
    user32.VkKeyScanW.restype = ctypes.c_short
    user32.MapVirtualKeyW.argtypes = (wintypes.UINT, wintypes.UINT)
    user32.GetWindowDpiAwarenessContext.argtypes = (wintypes.HWND,)
    user32.GetWindowDpiAwarenessContext.restype = ctypes.c_void_p
    user32.SetThreadDpiAwarenessContext.argtypes = (ctypes.c_void_p,)
    user32.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
    return user32


@functools.cache
def _kernel32() -> ctypes.WinDLL:
    kernel32 = ctypes.WinDLL("kernel32")
    kernel32.GetTickCount.restype = wintypes.DWORD
    return kernel32


class Hands(ABC):
    """What operates `window`. Places in it are shares of its width and height."""

    def __init__(self, window: Window) -> None:
        self._window = window
        self._down: list[str] = []
        self._at = (0.5, 0.5)

    @abstractmethod
    def take(self) -> None:
        """Get ready to operate the window."""

    @abstractmethod
    def leave(self) -> list[str]:
        """Be done with the window, and return what stays down."""

    def press(self, key: str) -> None:
        self._check()
        self._put(key, True)
        if key not in self._down:
            self._down.append(key)

    def release(self, key: str) -> None:
        self._check()
        self._put(key, False)
        if key in self._down:
            self._down.remove(key)

    def move(self, x: float, y: float, seconds: float) -> None:
        """Move the mouse there, slower at both ends as a hand does."""
        (from_x, from_y), began, done = self._at, time.perf_counter(), 0.0
        while done < 1:
            self._check()
            done = min((time.perf_counter() - began) / seconds, 1) if seconds else 1
            eased = done * done * (3 - 2 * done)
            self._at = (from_x + (x - from_x) * eased, from_y + (y - from_y) * eased)
            self._point()
            if done < 1:
                time.sleep(MOVE_SECONDS)

    def scroll(self, clicks: int) -> None:
        self._check()
        self._turn(clicks)

    def wait(self, seconds: float) -> None:
        until = time.perf_counter() + seconds
        while (left := until - time.perf_counter()) > 0:
            self._check()
            time.sleep(min(left, LOOK_SECONDS))

    def give_up(self) -> None:
        """Leave the steps that are left undone."""
        self._let_go()

    def _let_go(self) -> None:
        """Let go of all that is down, whatever became of the window."""
        while self._down:
            with contextlib.suppress(VideoProductionError):
                self._put(self._down.pop(), False)

    @abstractmethod
    def _check(self) -> None:
        """Raise when the window cannot be operated any more."""

    @abstractmethod
    def _put(self, key: str, is_down: bool) -> None: ...

    @abstractmethod
    def _point(self) -> None:
        """Have the mouse where it is to be."""

    @abstractmethod
    def _turn(self, clicks: int) -> None: ...


class WindowHands(Hands):
    """By messages to the window, which others may cover, while the person goes on using the computer. What is down stays
    so for the window until it is let go of, with nothing that keeps running."""

    def take(self) -> None:
        operated = _remembered().windows.get(self._window.handle)
        if operated is not None and operated.process == self._window.process:
            self._down, self._at = operated.down, (operated.x, operated.y)

    def leave(self) -> list[str]:
        remembered = _remembered()
        there = {handle: each for handle, each in remembered.windows.items() if is_open(handle)}
        x, y = self._at
        there[self._window.handle] = _Operated(process=self._window.process, x=x, y=y, down=self._down)
        remembered.windows = there
        _remember(remembered)
        return self._down

    def _check(self) -> None:
        if not is_open(self._window.handle):
            raise _closed(self._window)

    def _put(self, key: str, is_down: bool) -> None:
        if key in BUTTONS:
            pressed, released, own, *_ = BUTTONS[key]
            held = self._held() & ~own | (own if is_down else 0)
            self._post(pressed if is_down else released, held, _packed(*self._place()))
            return
        code, scan = _codes(key)
        about = scan << 16 | (0x1000000 if key in EXTENDED else 0) | 1
        self._post(KEY_DOWN if is_down else KEY_UP, code, about if is_down else about | 0xC0000000)

    def _point(self) -> None:
        self._post(MOUSE_MOVE, self._held(), _packed(*self._place()))

    def _turn(self, clicks: int) -> None:
        # The one message whose place is on the screen.
        self._post(MOUSE_WHEEL, (clicks * WHEEL_CLICK & 0xFFFF) << 16 | self._held(), _packed(*self._place(True)))

    def _held(self) -> int:
        return sum(BUTTONS[key][2] for key in self._down if key in BUTTONS)

    def _place(self, on_screen: bool = False) -> tuple[int, int]:
        # A message is not converted, so its place is in the pixels its program counts in.
        with _in_pixels_of(_user32().GetWindowDpiAwarenessContext(self._window.handle)):
            return _place(self._window, self._at, on_screen)

    def _post(self, message: int, first: int, second: int) -> None:
        if _user32().PostMessageW(self._window.handle, message, first, ctypes.c_int32(second).value):
            return
        if ctypes.get_last_error() == ACCESS_DENIED:
            raise VideoProductionError(
                f"The program of {self._window.title!r} runs as administrator, so Windows lets nothing else operate it. "
                "Start it without that.",
                "window-refused",
            )
        raise _closed(self._window)


class RealHands(Hands):
    """With the mouse and the keyboard of the computer, once nobody uses them, and only as long as nobody does and the
    window is in front."""

    def __init__(self, window: Window, idle_seconds: float) -> None:
        super().__init__(window)
        self._idle_seconds = idle_seconds
        self._sent_at: int | None = None

    def take(self) -> None:
        self._sent_at = _remembered().sent_at
        until = time.monotonic() + self._idle_seconds + MOST_WAIT_SECONDS
        while not self._is_free():
            if time.monotonic() > until:
                raise VideoProductionError(
                    f"Somebody is using the computer, and did not leave it alone for {self._idle_seconds:g} seconds. Try "
                    "again later, or with fewer (--idle-seconds).",
                    "computer-in-use",
                )
            time.sleep(LOOK_SECONDS)
        # From here on, any input that is not sent is the person's.
        self._sent_at = _kernel32().GetTickCount()
        self._come_to_front()
        with _in_pixels_of(PER_MONITOR_AWARE):
            (left, top), (right, bottom) = (_place(self._window, at, True) for at in ((0, 0), (1, 1)))
            now = wintypes.POINT()
            _user32().GetCursorPos(ctypes.byref(now))
        self._at = ((now.x - left) / max(right - left, 1), (now.y - top) / max(bottom - top, 1))

    def leave(self) -> list[str]:
        # The next one who uses the keyboard is the person.
        self._let_go()
        remembered = _remembered()
        remembered.sent_at = self._sent_at
        _remember(remembered)
        return []

    def give_up(self) -> None:
        super().give_up()
        # Letting go is input as well, and newer than that of whoever interrupted, who is to be waited for again.
        self._sent_at = None

    def _is_free(self) -> bool:
        """Whether nobody has used the computer for long enough, or since the last command did, which waited for that."""
        most = self._idle_seconds * 1000
        if _idle_milliseconds() >= most:
            return True
        return self._sent_at is not None and _since(self._sent_at) <= most and not self._is_touched()

    def _is_touched(self) -> bool:
        """Whether there was any input after the last that was sent."""
        return self._sent_at is not None and _idle_milliseconds() < _since(self._sent_at) - SAME_MILLISECONDS

    def _come_to_front(self) -> None:
        if _front() == self._window.handle:
            return
        for flags in (0, REAL_UP):
            self._send(_Input(OF_KEYBOARD, _Either(key=_Key(key=MEANINGLESS, flags=flags))))
        _user32().SetForegroundWindow(self._window.handle)
        until = time.monotonic() + FRONT_SECONDS
        while _front() != self._window.handle:
            if time.monotonic() > until:
                raise VideoProductionError(
                    f"Windows did not bring {self._window.title!r} to the front. Try again.",
                    "window-not-in-front",
                )
            time.sleep(LOOK_SECONDS)

    def _check(self) -> None:
        if not is_open(self._window.handle):
            raise _closed(self._window)
        if self._is_touched():
            raise VideoProductionError(
                f"Somebody used the mouse or the keyboard. The next command waits until nobody has for "
                f"{self._idle_seconds:g} seconds (--idle-seconds).",
                "interrupted",
            )
        if _front() != self._window.handle:
            raise VideoProductionError(f"{self._window.title!r} is not in front any more.", "interrupted")

    def _put(self, key: str, is_down: bool) -> None:
        if key in BUTTONS:
            *_, pressed, released = BUTTONS[key]
            self._send(_Input(OF_MOUSE, _Either(mouse=_Mouse(flags=pressed if is_down else released))))
            return
        # By scan code, which is what many games read.
        _, scan = _codes(key)
        flags = REAL_SCAN_CODE | (REAL_EXTENDED if key in EXTENDED else 0) | (0 if is_down else REAL_UP)
        self._send(_Input(OF_KEYBOARD, _Either(key=_Key(scan=scan, flags=flags))))

    def _point(self) -> None:
        with _in_pixels_of(PER_MONITOR_AWARE):
            x, y = _place(self._window, self._at, True)
            left, top, width, height = (_user32().GetSystemMetrics(each) for each in ALL_MONITORS)
        # In 65536 parts of all monitors together, at the middle of a pixel.
        across, down = ((x - left) * 65536 + 32768) // width, ((y - top) * 65536 + 32768) // height
        flags = REAL_MOVE | REAL_ABSOLUTE | REAL_ALL_MONITORS
        self._send(_Input(OF_MOUSE, _Either(mouse=_Mouse(x=across, y=down, flags=flags))))

    def _turn(self, clicks: int) -> None:
        data = clicks * WHEEL_CLICK & 0xFFFFFFFF
        self._send(_Input(OF_MOUSE, _Either(mouse=_Mouse(data=data, flags=REAL_WHEEL))))

    def _send(self, event: _Input) -> None:
        if _user32().SendInput(1, ctypes.byref(event), ctypes.sizeof(_Input)) != 1:
            raise VideoProductionError(
                "Windows took no input, as while the computer is locked. Try again once it is not.",
                "computer-locked",
            )
        self._sent_at = _kernel32().GetTickCount()


def _closed(window: Window) -> VideoProductionError:
    return VideoProductionError(f"The window {window.title!r} was closed.", "window-closed")


def _front() -> int | None:
    return _user32().GetForegroundWindow()


def _since(at: int) -> int:
    """How many milliseconds ago `at` was, by the system's clock, which starts over after 49 days."""
    return (_kernel32().GetTickCount() - at) & 0xFFFFFFFF


def _idle_milliseconds() -> int:
    last = _LastInput(size=ctypes.sizeof(_LastInput))
    _user32().GetLastInputInfo(ctypes.byref(last))
    return _since(last.time)


def _codes(key: str) -> tuple[int, int]:
    """The virtual key code and the scan code of `key`, on the keyboard layout in use."""
    code = KEYS.get(key)
    if code is None:
        found = _user32().VkKeyScanW(key)
        if found == -1:
            raise VideoProductionError(f"The keyboard has no key with {key!r} on it.", "bad-arguments")
        code = found & 0xFF
    return code, _user32().MapVirtualKeyW(code, TO_SCAN_CODE)


def _packed(x: int, y: int) -> int:
    return (y & 0xFFFF) << 16 | (x & 0xFFFF)


def _place(window: Window, at: tuple[float, float], on_screen: bool) -> tuple[int, int]:
    """The pixel at the shares `at` of what is inside the frame of `window`, counted from there or on the screen."""
    size, corner = wintypes.RECT(), wintypes.POINT(0, 0)
    _user32().GetClientRect(window.handle, ctypes.byref(size))
    if on_screen:
        _user32().ClientToScreen(window.handle, ctypes.byref(corner))
    x, y = at
    return corner.x + round(x * (size.right - 1)), corner.y + round(y * (size.bottom - 1))


@contextlib.contextmanager
def _in_pixels_of(awareness: int | ctypes.c_void_p | None) -> Generator[None]:
    """Has sizes and places in the pixels a window with that awareness of how monitors are scaled counts in."""
    before = _user32().SetThreadDpiAwarenessContext(awareness)
    try:
        yield
    finally:
        _user32().SetThreadDpiAwarenessContext(before)


def _remembered() -> _Remembered:
    try:
        return _Remembered.model_validate_json(read_atomically(local_directory() / "input.json"))
    except (OSError, ValidationError):
        return _Remembered()


def _remember(remembered: _Remembered) -> None:
    folder = local_directory()
    folder.mkdir(parents=True, exist_ok=True)
    write_atomically(folder / "input.json", remembered.model_dump_json())
