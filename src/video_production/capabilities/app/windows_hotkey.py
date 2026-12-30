"""A hotkey on Windows, which gives each combination to the one program that registers it first."""

from collections.abc import Callable
import ctypes
from ctypes import wintypes
import sys
import threading

from video_production.capabilities.app.hotkey import Keys

assert sys.platform == "win32"

# So keys held down are one press.
MOD_NOREPEAT = 0x4000
WM_QUIT = 0x0012
WM_HOTKEY = 0x0312
HOTKEY_ID = 1


class WindowsListening:
    """Keys registered by a thread of their own, which Windows sends each press to."""

    def __init__(self, keys: Keys, press: Callable[[], None]) -> None:
        self.is_refused = False
        self._keys = keys
        self._press = press
        self._user32 = ctypes.WinDLL("user32")
        self._ready = threading.Event()
        self._thread = threading.Thread(target=self._listen, daemon=True)
        self._thread.start()
        self._ready.wait()

    def close(self) -> None:
        self._user32.PostThreadMessageW(self._thread.native_id, WM_QUIT, 0, 0)
        self._thread.join()

    def _listen(self) -> None:
        message = wintypes.MSG()
        # The thread has a queue, which `close` posts to, only once it has looked for a message.
        self._user32.PeekMessageW(ctypes.byref(message), None, 0, 0, 0)
        modifiers, key = self._keys
        self.is_refused = not self._user32.RegisterHotKey(None, HOTKEY_ID, modifiers | MOD_NOREPEAT, key)
        self._ready.set()
        while self._user32.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
            if message.message == WM_HOTKEY:
                self._press()
        if not self.is_refused:
            self._user32.UnregisterHotKey(None, HOTKEY_ID)
