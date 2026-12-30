"""What the calls to Windows' interfaces for sound and cameras share. Nothing the tool depends on wraps them, so they are
called through ctypes, by their methods' places in their tables."""

from collections.abc import Callable
import ctypes
from ctypes import wintypes
import functools
import sys
from typing import Any
import uuid

assert sys.platform == "win32"

CLSCTX_ALL = 23


class Guid(ctypes.Structure):
    _fields_ = (("bytes", ctypes.c_ubyte * 16),)


def guid(text: str) -> Guid:
    return Guid.from_buffer_copy(uuid.UUID(text).bytes_le)


DEVICE_ENUMERATOR = guid("bcde0395-e52f-467c-8e3d-c4579291692e")
IDEVICE_ENUMERATOR = guid("a95664d2-9614-4f35-a746-de8db63617e6")


@functools.cache
def ole32() -> ctypes.OleDLL:
    """The library COM is in, with COM started for every thread."""
    library = ctypes.OleDLL("ole32")
    library.PropVariantClear.argtypes = (ctypes.c_void_p,)
    library.CoTaskMemFree.argtypes = (ctypes.c_void_p,)
    library.CoTaskMemFree.restype = None
    library.CoIncrementMTAUsage(ctypes.byref(ctypes.c_void_p()))
    return library


def device_enumerator() -> ctypes.c_void_p:
    """What finds the devices that play and record sound, an IMMDeviceEnumerator."""
    enumerator = ctypes.c_void_p()
    ole32().CoCreateInstance(
        ctypes.byref(DEVICE_ENUMERATOR), None, CLSCTX_ALL, ctypes.byref(IDEVICE_ENUMERATOR), ctypes.byref(enumerator)
    )
    return enumerator


def method(interface: ctypes.c_void_p, index: int, *types: Any) -> Callable[..., int]:
    """The method at `index` in a COM interface's table, taking arguments of `types`. A call that fails raises
    OSError."""
    called = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, *types)(_table(interface)[index])
    return lambda *arguments: called(interface, *arguments)


def release(*interfaces: ctypes.c_void_p) -> None:
    """Let go of COM interfaces, and of those among them that were never given."""
    for interface in interfaces:
        if interface:
            # Not one that fails, so not through `method`.
            ctypes.WINFUNCTYPE(wintypes.ULONG, ctypes.c_void_p)(_table(interface)[2])(interface)


def take_text(pointer: ctypes.c_void_p) -> str:
    """The text Windows allocated at `pointer`, which is freed."""
    try:
        return ctypes.wstring_at(pointer) if pointer else ""
    finally:
        ole32().CoTaskMemFree(pointer)


def _table(interface: ctypes.c_void_p) -> Any:
    return ctypes.cast(interface, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
