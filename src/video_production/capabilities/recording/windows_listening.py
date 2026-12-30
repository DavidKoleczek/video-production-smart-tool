"""How loud a microphone is on Windows, without recording it. It goes through WASAPI, in the process that asks, since
starting GStreamer takes longer than hearing something."""

from array import array
import contextlib
import ctypes
from ctypes import wintypes
import math
import sys

from video_production.capabilities.recording.levels import level_of
from video_production.capabilities.recording.windows_com import CLSCTX_ALL, device_enumerator, guid, method, release
from video_production.capabilities.recording.windows_tones import (
    CONVERTED,
    IAUDIO_CLIENT,
    IEEE_FLOAT,
    RATE,
    SHARED,
    WaveFormat,
)

assert sys.platform == "win32"

IAUDIO_CAPTURE_CLIENT = guid("c8adbd64-e71e-48a0-a4de-185c395cd317")
SAMPLE_BYTES = 4
# How much Windows holds until it is read, in its units of 100 ns: a second, which is as seldom as a page that is not
# in view reads.
HELD = 10_000_000
# AUDCLNT_BUFFERFLAGS_SILENT: whatever is in the piece, it stands for silence.
SILENT = 2


class Listening:
    """A microphone that is listened to until it is closed. Raises OSError when it cannot be, here and in `level`."""

    def __init__(self, microphone: str) -> None:
        self._client, self._capture = ctypes.c_void_p(), ctypes.c_void_p()
        enumerator, device = device_enumerator(), ctypes.c_void_p()
        try:
            # IMMDeviceEnumerator's GetDevice, and IMMDevice's Activate.
            method(enumerator, 5, ctypes.c_wchar_p, ctypes.c_void_p)(microphone, ctypes.byref(device))
            method(device, 3, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p)(
                ctypes.byref(IAUDIO_CLIENT), CLSCTX_ALL, None, ctypes.byref(self._client)
            )
            given = WaveFormat(IEEE_FLOAT, 1, RATE, RATE * SAMPLE_BYTES, SAMPLE_BYTES, 8 * SAMPLE_BYTES, 0)
            # IAudioClient's Initialize, GetService, and Start.
            method(
                self._client,
                3,
                ctypes.c_int,
                wintypes.DWORD,
                ctypes.c_int64,
                ctypes.c_int64,
                ctypes.c_void_p,
                ctypes.c_void_p,
            )(SHARED, CONVERTED, HELD, 0, ctypes.byref(given), None)
            method(self._client, 14, ctypes.c_void_p, ctypes.c_void_p)(
                ctypes.byref(IAUDIO_CAPTURE_CLIENT), ctypes.byref(self._capture)
            )
            method(self._client, 10)()
        except OSError:
            self.close()
            raise
        finally:
            release(device, enumerator)

    def level(self) -> float:
        """The loudest it was since this was last asked, from 0 to 1."""
        # IAudioCaptureClient's GetNextPacketSize, GetBuffer, and ReleaseBuffer.
        read_size = method(self._capture, 5, ctypes.c_void_p)
        get_buffer = method(self._capture, 3, *[ctypes.c_void_p] * 5)
        release_buffer = method(self._capture, 4, wintypes.UINT)
        size, data, frames, flags = wintypes.UINT(), ctypes.c_void_p(), wintypes.UINT(), wintypes.DWORD()
        loudest = 0.0
        read_size(ctypes.byref(size))
        while size.value:
            get_buffer(ctypes.byref(data), ctypes.byref(frames), ctypes.byref(flags), None, None)
            if not flags.value & SILENT:
                samples = array("f", ctypes.string_at(data, frames.value * SAMPLE_BYTES))
                loudest = max(loudest, max(samples), -min(samples))
            release_buffer(frames.value)
            read_size(ctypes.byref(size))
        return level_of(20 * math.log10(loudest)) if loudest else 0.0

    def close(self) -> None:
        if self._capture:
            # IAudioClient's Stop, which fails for a microphone that was unplugged.
            with contextlib.suppress(OSError):
                method(self._client, 11)()
        release(self._capture, self._client)
        self._client, self._capture = ctypes.c_void_p(), ctypes.c_void_p()
