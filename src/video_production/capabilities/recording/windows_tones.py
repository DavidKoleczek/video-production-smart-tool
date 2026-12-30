"""Playing sound on Windows with the moment each sample is heard known, which is what measuring how late a recording gets
it takes. It goes through WASAPI."""

from array import array
from collections.abc import Callable, Generator
import contextlib
import ctypes
from ctypes import wintypes
import sys
import time

from video_production.capabilities.recording.windows_com import CLSCTX_ALL, device_enumerator, guid, method, release

assert sys.platform == "win32"

RATE = 48000
CHANNELS = 2
FRAME_BYTES = CHANNELS * 4
IEEE_FLOAT = 3
SHARED = 0
# AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM and SRC_DEFAULT_QUALITY, which have Windows take the format given, whatever that of
# the output.
CONVERTED = 0x80000000 | 0x08000000
# How much Windows holds for the output, in its units of 100 ns: 50 ms.
HELD = 500_000
# The output, and the use of it, whose sound the person hears by default.
RENDER = 0
CONSOLE = 0
WAIT_SECONDS = 0.0005


class WaveFormat(ctypes.Structure):
    _pack_ = 1
    _fields_ = (
        ("tag", wintypes.WORD),
        ("channels", wintypes.WORD),
        ("rate", wintypes.DWORD),
        ("bytes_per_second", wintypes.DWORD),
        ("frame_bytes", wintypes.WORD),
        ("sample_bits", wintypes.WORD),
        ("extra_bytes", wintypes.WORD),
    )


IAUDIO_CLIENT = guid("1cb9ad4c-dbfa-4c32-b178-c2f568a703b2")
IAUDIO_RENDER_CLIENT = guid("f294acfc-3146-4483-a7bf-addca7c260e2")


@contextlib.contextmanager
def playing() -> Generator[Callable[[array], float]]:
    """Plays to the default output while the block runs. Gives what plays samples of 32-bit floats, `CHANNELS` in each
    frame, right after those before them, and returns when their first is heard, as `time.perf_counter` counts. Raises
    OSError when there is no output."""
    enumerator = device_enumerator()
    device, client, render = (ctypes.c_void_p() for _ in range(3))
    try:
        # IMMDeviceEnumerator's GetDefaultAudioEndpoint, and IMMDevice's Activate.
        method(enumerator, 4, ctypes.c_int, ctypes.c_int, ctypes.c_void_p)(RENDER, CONSOLE, ctypes.byref(device))
        method(device, 3, ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p)(
            ctypes.byref(IAUDIO_CLIENT), CLSCTX_ALL, None, ctypes.byref(client)
        )
        given = WaveFormat(IEEE_FLOAT, CHANNELS, RATE, RATE * FRAME_BYTES, FRAME_BYTES, 32, 0)
        # IAudioClient's Initialize, GetBufferSize, and GetService.
        method(
            client, 3, ctypes.c_int, wintypes.DWORD, ctypes.c_int64, ctypes.c_int64, ctypes.c_void_p, ctypes.c_void_p
        )(SHARED, CONVERTED, HELD, 0, ctypes.byref(given), None)
        room = wintypes.UINT()
        method(client, 4, ctypes.c_void_p)(ctypes.byref(room))
        method(client, 14, ctypes.c_void_p, ctypes.c_void_p)(ctypes.byref(IAUDIO_RENDER_CLIENT), ctypes.byref(render))
        # IAudioClient's GetCurrentPadding, and IAudioRenderClient's GetBuffer and ReleaseBuffer.
        read_waiting = method(client, 6, ctypes.c_void_p)
        get_buffer = method(render, 3, wintypes.UINT, ctypes.c_void_p)
        release_buffer = method(render, 4, wintypes.UINT, wintypes.DWORD)
        waiting, buffer = wintypes.UINT(), ctypes.c_void_p()

        def play(samples: array) -> float:
            frames = len(samples) // CHANNELS
            read_waiting(ctypes.byref(waiting))
            while room.value - waiting.value < frames:
                time.sleep(WAIT_SECONDS)
                read_waiting(ctypes.byref(waiting))
            heard = time.perf_counter() + waiting.value / RATE
            get_buffer(frames, ctypes.byref(buffer))
            ctypes.memmove(buffer, samples.tobytes(), frames * FRAME_BYTES)
            release_buffer(frames, 0)
            return heard

        # IAudioClient's Start and Stop.
        method(client, 10)()
        try:
            yield play
        finally:
            method(client, 11)()
    finally:
        release(render, client, device, enumerator)
