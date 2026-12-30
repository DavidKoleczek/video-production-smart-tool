"""How late Windows gives what programs play to whoever records it.

It is some tens of milliseconds, and differs from one computer to the next and by up to 10 ms from one start of a program's
sound to the next, so it is measured for each recording: with short tones too quiet to hear, played by the recorder, whose
own sound is in no recording. When each was played is known, and when it came back says how late it is.
"""

from array import array
import cmath
from itertools import accumulate
import math
import os
import statistics
import threading
import time
from typing import Any

from video_production.capabilities.recording.windows_tones import CHANNELS, RATE, playing

TONE_HERTZ = 17500
TONE_LEVEL = 0.0005
TONE_SECONDS = 0.05
APART_SECONDS = 0.2
# Before its first tone a stream plays nothing for this long, since Windows is still settling when that is heard.
QUIET_SECONDS = 0.3
TONES = 4
# The delay settles somewhere new within 10 ms each time a stream starts, so the middle of several is taken.
STREAMS = 3
BLOCK_SECONDS = 0.01
# How long the last tone gets to come back.
LATE_SECONDS = 0.15
# What is later than this is another tone than the one it was taken for.
MOST_SECONDS = 0.095
# For a computer it cannot be measured on, as one with nothing to play on.
USUAL_SECONDS = 0.036
# How long a recording that is over waits for it. Measuring takes about 3 seconds.
WAIT_SECONDS = 6


class SoundDelay:
    """Measures how late sound is while a recording goes on, which takes some seconds."""

    def __init__(self, gst: Any, clock: Any) -> None:
        self._gst = gst
        self._clock = clock
        self._played: list[float] = []
        self._came: list[tuple[int, bytes]] = []
        # Adds to a time of the pipeline's clock to make one of `time.perf_counter`.
        self._offset = 0.0
        self._done = threading.Event()
        threading.Thread(target=self._measure, daemon=True).start()

    def seconds(self) -> float:
        """How late sound is, once it is measured; the usual when it could not be."""
        if not self._done.wait(WAIT_SECONDS):
            return USUAL_SECONDS
        heard = [at + self._offset for at in _tones(self._came)]
        late = [min((each - played for each in heard), key=abs, default=0.0) for played in self._played]
        likely = [each for each in late if 0 < each < MOST_SECONDS]
        # Less than half of them is as likely to be something else that was heard.
        return statistics.median(likely) if len(likely) > len(self._played) / 2 else USUAL_SECONDS

    def _measure(self) -> None:
        gst = self._gst
        pipeline = gst.parse_launch(
            "wasapi2src loopback=true slave-method=re-timestamp loopback-mode=include-process-tree "
            f"loopback-target-pid={os.getpid()} ! audioconvert ! audioresample "
            f"! audio/x-raw,format=S16LE,rate={RATE},channels=1 ! fakesink name=end sync=false"
        )
        pipeline.use_clock(self._clock)

        def came(_: Any, info: Any) -> Any:
            buffer = info.get_buffer()
            self._came.append((buffer.pts, buffer.extract_dup(0, buffer.get_size())))
            return gst.PadProbeReturn.OK

        pipeline.get_by_name("end").get_static_pad("sink").add_probe(gst.PadProbeType.BUFFER, came)
        pipeline.set_state(gst.State.PLAYING)
        try:
            for _ in range(STREAMS):
                self._played += _play_tones()
            time.sleep(LATE_SECONDS)
            now = time.perf_counter() - self._clock.get_time() / gst.SECOND
            self._offset = pipeline.get_base_time() / gst.SECOND + now
        except OSError:
            # Nothing to play on, so nothing to measure with.
            self._played.clear()
        self._done.set()
        pipeline.set_state(gst.State.NULL)


def _play_tones() -> list[float]:
    """Play a stream of tones, and return when each was heard, as `time.perf_counter` counts."""
    block = round(BLOCK_SECONDS * RATE)
    # The tone's waves fit in a block a whole number of times, so blocks of it follow each other without a click.
    waves = [TONE_LEVEL * math.sin(2 * math.pi * TONE_HERTZ * frame / RATE) for frame in range(block)]
    tone = array("f", [sample for each in waves for sample in (each,) * CHANNELS])
    silence = array("f", bytes(len(tone) * tone.itemsize))
    heard: list[float] = []
    with playing() as play:
        for _ in range(round(QUIET_SECONDS / BLOCK_SECONDS)):
            play(silence)
        for _ in range(TONES):
            first, *_ = [play(tone) for _ in range(round(TONE_SECONDS / BLOCK_SECONDS))]
            heard.append(first)
            for _ in range(round((APART_SECONDS - TONE_SECONDS) / BLOCK_SECONDS)):
                play(silence)
    return heard


def _tones(came: list[tuple[int, bytes]]) -> list[float]:
    """When each tone starts in the sound that came, in seconds of the pipeline it came through."""
    samples = array("h")
    starts: list[tuple[int, int]] = []
    for at, data in came:
        starts.append((len(samples), at))
        samples.frombytes(data)
    # How much of the tone is in each stretch as long as one block, from sums over all before it.
    block = round(BLOCK_SECONDS * RATE)
    turns = [cmath.exp(-2j * math.pi * TONE_HERTZ * frame / RATE) for frame in range(block)]
    sums = [0j, *accumulate(sample * turns[index % block] for index, sample in enumerate(samples))]
    # Half as loud as the tone, which is where a stretch half filled by it is.
    enough = TONE_LEVEL * 32768 * block / 4
    apart = round(APART_SECONDS * RATE / 2)
    found: list[float] = []
    index, piece = 0, 0
    while index + block < len(sums):
        if abs(sums[index + block] - sums[index]) < enough:
            index += 1
            continue
        middle = index + block // 2
        while piece + 1 < len(starts) and starts[piece + 1][0] <= middle:
            piece += 1
        first, at = starts[piece]
        found.append(at / 1e9 + (middle - first) / RATE)
        index += apart
    return found
