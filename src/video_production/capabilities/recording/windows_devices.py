"""The microphones and cameras connected to a Windows computer. Listing them uses none of them."""

import ctypes
from ctypes import wintypes
import functools
import sys
from typing import NamedTuple

from video_production.capabilities.recording.windows_com import (
    Guid,
    device_enumerator,
    guid,
    method,
    ole32,
    release,
    take_text,
)

assert sys.platform == "win32"

# What records sound, those of it that are connected and turned on, and the use of one a person sets a default for.
CAPTURE = 1
ACTIVE = 1
CONSOLE = 0
READ = 0
TEXT = 31
MEDIA_FOUNDATION_VERSION = 0x20070
# Without what plays over a network, which is not used here.
LITE = 1
SOURCE_TYPE = guid("c60ac5fe-252a-478f-a0ef-bc8fa5f7cad3")
CAMERA = guid("8ac3587a-4ae7-42d8-99e0-0a6013eef90f")
CAMERA_PATH = guid("58f0aad8-22bf-4f8a-bb3d-d2c4978c6e2f")
CAMERA_NAME = guid("60d0e559-52f8-4fa2-bbce-acdb34a8ec01")


class Device(NamedTuple):
    """A microphone or a camera."""

    id: str
    """What Windows has for it, which stays the same."""
    name: str


class _PropertyKey(ctypes.Structure):
    _fields_ = (("group", Guid), ("number", wintypes.DWORD))


class _PropertyValue(ctypes.Structure):
    _fields_ = (("kind", wintypes.USHORT), ("reserved", wintypes.USHORT * 3), ("text", ctypes.c_void_p * 2))


FRIENDLY_NAME = _PropertyKey(guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 14)


def microphones() -> list[Device]:
    """The microphones, and whatever else sound comes in by, the one that is the person's default first."""
    enumerator = device_enumerator()
    listing, count = ctypes.c_void_p(), wintypes.UINT()
    try:
        # IMMDeviceEnumerator's EnumAudioEndpoints, and IMMDeviceCollection's GetCount and Item.
        method(enumerator, 3, ctypes.c_int, wintypes.DWORD, ctypes.c_void_p)(CAPTURE, ACTIVE, ctypes.byref(listing))
        method(listing, 3, ctypes.c_void_p)(ctypes.byref(count))
        found: list[Device] = []
        for index in range(count.value):
            endpoint = ctypes.c_void_p()
            method(listing, 4, wintypes.UINT, ctypes.c_void_p)(index, ctypes.byref(endpoint))
            try:
                found.append(Device(_endpoint_id(endpoint), _endpoint_name(endpoint)))
            finally:
                release(endpoint)
        default = _default_microphone(enumerator) if found else ""
        return sorted(found, key=lambda device: device.id != default)
    finally:
        release(listing, enumerator)


def cameras() -> list[Device]:
    """The cameras, in Windows' own order."""
    platform = _media_foundation()
    if platform is None:
        return []
    wanted, listing, count = ctypes.c_void_p(), ctypes.POINTER(ctypes.c_void_p)(), wintypes.UINT()
    platform.MFCreateAttributes(ctypes.byref(wanted), 1)
    try:
        # IMFAttributes' SetGUID.
        method(wanted, 24, ctypes.c_void_p, ctypes.c_void_p)(ctypes.byref(SOURCE_TYPE), ctypes.byref(CAMERA))
        ctypes.OleDLL("mf").MFEnumDeviceSources(wanted, ctypes.byref(listing), ctypes.byref(count))
        found = [ctypes.c_void_p(listing[index]) for index in range(count.value)]
        ole32().CoTaskMemFree(listing)
        try:
            return [Device(_camera_text(each, CAMERA_PATH), _camera_text(each, CAMERA_NAME)) for each in found]
        finally:
            release(*found)
    finally:
        release(wanted)


def _default_microphone(enumerator: ctypes.c_void_p) -> str:
    endpoint = ctypes.c_void_p()
    try:
        # IMMDeviceEnumerator's GetDefaultAudioEndpoint, which fails when there is none.
        method(enumerator, 4, ctypes.c_int, ctypes.c_int, ctypes.c_void_p)(CAPTURE, CONSOLE, ctypes.byref(endpoint))
        return _endpoint_id(endpoint)
    except OSError:
        return ""
    finally:
        release(endpoint)


def _endpoint_id(endpoint: ctypes.c_void_p) -> str:
    text = ctypes.c_void_p()
    # IMMDevice's GetId.
    method(endpoint, 5, ctypes.c_void_p)(ctypes.byref(text))
    return take_text(text)


def _endpoint_name(endpoint: ctypes.c_void_p) -> str:
    store, value = ctypes.c_void_p(), _PropertyValue()
    # IMMDevice's OpenPropertyStore, and IPropertyStore's GetValue.
    method(endpoint, 4, wintypes.DWORD, ctypes.c_void_p)(READ, ctypes.byref(store))
    try:
        method(store, 5, ctypes.c_void_p, ctypes.c_void_p)(ctypes.byref(FRIENDLY_NAME), ctypes.byref(value))
        return ctypes.wstring_at(value.text[0]) if value.kind == TEXT and value.text[0] else ""
    finally:
        ole32().PropVariantClear(ctypes.byref(value))
        release(store)


def _camera_text(camera: ctypes.c_void_p, attribute: Guid) -> str:
    text, length = ctypes.c_void_p(), wintypes.UINT()
    # IMFAttributes' GetAllocatedString.
    method(camera, 13, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)(
        ctypes.byref(attribute), ctypes.byref(text), ctypes.byref(length)
    )
    return take_text(text)


@functools.cache
def _media_foundation() -> ctypes.OleDLL | None:
    """What Windows has for cameras, started; None on an edition that comes without it."""
    ole32()
    try:
        platform = ctypes.OleDLL("mfplat")
        platform.MFStartup(MEDIA_FOUNDATION_VERSION, LITE)
    except OSError:
        return None
    return platform
