"""The process a recording is made in, with GStreamer. Its request is the first line on its stdin, and it reports a line on
stdout as it starts, as it goes on, and once the files are saved. The line before that can name a camera, which is then
on, and seen in what it reports, until the request comes.

It is a process of its own because GStreamer can wait forever for a part of it that failed, and a busy app would be too
late for what comes in. It ends the recording when it is told to, or when its stdin closes, so one never goes on without
whoever started it, and is saved however they ended. Only one that is asked to be detached goes on then.
"""

from base64 import b64encode
import contextlib
from dataclasses import dataclass, field
import math
import os
from pathlib import Path
import queue
import shutil
import sys
import threading
import time
from typing import Any, NamedTuple

from pydantic import BaseModel, Field, TypeAdapter

from video_production.capabilities.recording.camera import Camera
from video_production.capabilities.recording.detached import Detached
from video_production.capabilities.recording.landing import Part, Shrinking, land
from video_production.capabilities.recording.levels import level_of
from video_production.capabilities.recording.pipelines import let_go, load_gstreamer, quoted
from video_production.schemas import RecordedFiles, RecordedKind, RecordingQuality, VideoProductionError, WebPage

STOP = "stop"
# What the screen is captured at, whatever it is recorded at. At 30, changes come up to 100 ms off.
CAPTURED_FPS = 60
# How many frames ahead of its time a picture is put, for a screen that is drawn more often than it is recorded.
MOST_AHEAD = 2
# How much goes by once every source has pictures. Until the encoders are open, some changes come several frames late.
SETTLE_SECONDS = 0.25
# How often the recording says how far it has come.
REPORT_SECONDS = 0.1
# How long the first picture, and the end of the files, get to come before what waits for them is taken to have failed.
START_SECONDS = 8
END_SECONDS = 10
# How long it goes on once it is over, for sound, which comes late, and at most for the pictures of a slow camera.
TAIL_SECONDS = 0.15
MOST_TAIL_SECONDS = 1
# H.264 on a graphics card goes no larger, in either direction.
MOST_PIXELS = 4096
# A game that fills the screen can have a window a little larger than it.
OVER_PIXELS = 8
# The most H.264 has at the sizes that are recorded, in kbit a second. NVIDIA's encoder allows itself less.
MOST_BITRATE = 240_000


class Encoder(NamedTuple):
    """One of the encoders a computer may have. Each keeps the quality the same and lets the size vary."""

    name: str
    settings: dict[str, str]
    # What sets its quality, and to what, lower being better.
    quality_in: tuple[str, ...]
    steps: dict[RecordingQuality, int]
    takes_from_card: bool = True

    def described(self, gst: Any, quality: RecordingQuality, fps: int) -> str:
        """It as a part of a pipeline, with a frame that stands alone every second, which is where a player can jump
        to."""
        made = gst.ElementFactory.make(self.name)
        known = [f"{name}={value}" for name, value in self.settings.items() if made.find_property(name)]
        for name, value in {**dict.fromkeys(self.quality_in, self.steps[quality]), "gop-size": fps}.items():
            # The one in Windows is that of the graphics card's maker, and has only what that one can do. A value that is
            # out of its range would leave it as it is without that.
            if (has := made.find_property(name)) is not None:
                known.append(f"{name}={max(value, int(has.minimum))}")
        return " ".join(["" if self.takes_from_card else "d3d11download !", self.name, *known])


# The best first. The last is a part of Windows. Their steps are where they are as good as each other by VMAF, on a game
# and on code: 98.8, 98.5, and 97.6 for the game, at 180, 100, and 40 percent of the size.
ENCODERS = (
    Encoder(
        "nvd3d11h264enc",
        {"rc-mode": "vbr", "max-bitrate": str(MOST_BITRATE)},
        ("const-quality",),
        {"highest": 14, "high": 19, "smaller": 26},
    ),
    Encoder("amfh264enc", {"rate-control": "cqp"}, ("qp-i", "qp-p"), {"highest": 11, "high": 15, "smaller": 20}),
    Encoder(
        "mfh264enc",
        {"rc-mode": "qvbr"},
        # It goes by the first alone on some graphics cards, and not at all on others.
        ("qp", "qp-i", "qp-p", "qp-b"),
        {"highest": 11, "high": 15, "smaller": 21},
        takes_from_card=False,
    ),
)


class RecorderSource(BaseModel):
    """Something to record, into a file of its own."""

    kind: RecordedKind
    label: str = Field(description="What its file is called after, among those of the others")
    window: int | None = Field(default=None, description="The handle of a window")
    monitor: int | None = Field(default=None, description="The handle of a monitor")
    device: str | None = Field(default=None, description="The id of a camera or a microphone")
    page: WebPage | None = None
    name: str = Field(default="", description="What the person knows a camera or a microphone by")
    screen: tuple[int, int] | None = Field(
        default=None, description="The size of the monitor, or of the one the window is on"
    )
    sound: bool
    process: int | None = Field(default=None, description="Whose sound to record; None for every program's")
    repeats_sound: bool = Field(default=False, description="As in `RecordedFile`")

    @property
    def is_on_screen(self) -> bool:
        return self.kind in ("monitor", "window")

    @property
    def is_microphone(self) -> bool:
        return self.kind == "microphone"


class RecorderCamera(BaseModel):
    """A camera to have on until the request comes."""

    device: str = Field(description="Its id")
    name: str = Field(description="What the person knows it by")


class RecorderRequest(BaseModel):
    """What to record, and where to."""

    sources: list[RecorderSource]
    directory: Path = Field(description="The video's folder")
    parts: Path = Field(description="The folder to write in while it goes on")
    name: str = Field(description="What to call its file, without the extension")
    duration_seconds: float | None = None
    quality: RecordingQuality = "high"
    fps: int = 60
    size: int | None = Field(default=None, description="The most pixels the shorter side of a picture has")
    pointer: bool = Field(default=True, description="Whether the mouse pointer is in the pictures")
    shrink: bool = Field(default=False, description="Whether to make the files smaller once it is over")
    detach: bool = Field(
        default=False, description="Whether it goes on once whoever started it is gone, and can be stopped by others"
    )
    run: str = Field(default="", description="The run whose agent asked for it, when one did")


class RecorderReport(BaseModel):
    """One line of what the recorder says. The first says that it is recording, or why it cannot."""

    seconds: float = 0
    level: float | None = Field(default=None, description="As in `RecordingProgress`, as is `microphone_level`")
    microphone_level: float | None = None
    is_saving: bool = False
    shrunk: float | None = Field(default=None, description="As in `RecordingProgress`")
    picture: str | None = Field(
        default=None,
        description="What the camera shows before anything is recorded, a JPEG in base64; alone in its line",
    )
    files: RecordedFiles | None = Field(default=None, description="Once it is saved")
    error: str | None = None
    reason: str | None = None


def main() -> int:
    said: queue.SimpleQueue[bytes] = queue.SimpleQueue()
    threading.Thread(target=_hear, args=(said,), daemon=True).start()
    try:
        files = _record(said)
        if files is not None:
            _report(RecorderReport(seconds=files.duration, files=files))
        code = 0
    except Exception as error:  # whatever ended it, whoever started it is waiting to hear
        _report(_failure(error))
        code = 1
    with contextlib.suppress(OSError):
        sys.stdout.flush()
    # Not by returning, which waits for threads of GStreamer that may never end.
    os._exit(code)


def _failure(error: Exception) -> RecorderReport:
    if isinstance(error, VideoProductionError):
        return RecorderReport(error=str(error), reason=error.reason)
    return RecorderReport(error=f"{type(error).__name__}: {error}", reason="recording-failed")


def _hear(said: queue.SimpleQueue[bytes]) -> None:
    """Take in the lines on stdin, with an empty one once whoever started this is gone."""
    for line in sys.stdin.buffer:
        said.put(line)
    said.put(b"")


def _record(said: queue.SimpleQueue[bytes]) -> RecordedFiles | None:
    """Make the recording that is asked for; None when only a camera was."""
    gst = load_gstreamer()
    # Its time is the one `time.perf_counter` counts by.
    clock = gst.SystemClock.obtain()
    asked = TypeAdapter(RecorderCamera | RecorderRequest).validate_json(said.get())
    if isinstance(asked, RecorderRequest):
        return _recorded(gst, clock, asked, said)
    camera = Camera(gst, clock, asked.device, see=_show)
    while said.empty():
        if camera.failure() is not None:
            raise unavailable("camera", asked.name)
        time.sleep(REPORT_SECONDS)
    line = said.get()
    if not line:
        return None
    return _recorded(gst, clock, RecorderRequest.model_validate_json(line), said, camera)


def _recorded(
    gst: Any, clock: Any, request: RecorderRequest, said: queue.SimpleQueue[bytes], camera: Camera | None = None
) -> RecordedFiles:
    def record(said: queue.SimpleQueue[bytes]) -> RecordedFiles:
        page = request.sources[0].page
        if page is not None:
            return _record_page(gst, page, request, said)
        return _Recorder(gst, clock, request, said, camera).record()

    if not request.detach:
        return record(said)
    detached = Detached(request.directory)
    detached.hold(request.run)
    told: queue.SimpleQueue[bytes] = queue.SimpleQueue()
    threading.Thread(target=_hear_anyone, args=(detached, said, told), daemon=True).start()
    try:
        files = record(told)
    except Exception as error:
        detached.say(_failure(error).model_dump_json())
        raise
    detached.say(RecorderReport(seconds=files.duration, files=files).model_dump_json())
    return files


def _hear_anyone(detached: Detached, said: queue.SimpleQueue[bytes], told: queue.SimpleQueue[bytes]) -> None:
    """Pass on that a detached recording is told to stop, by whoever started it or by another. That whoever started it is
    gone only counts once they have stopped it."""
    while not detached.is_told_to_stop():
        with contextlib.suppress(queue.Empty):
            if line := said.get(timeout=REPORT_SECONDS):
                told.put(line)
                told.put(said.get())
                return
    told.put(STOP.encode())


def _record_page(gst: Any, page: WebPage, request: RecorderRequest, said: queue.SimpleQueue[bytes]) -> RecordedFiles:
    """Record a page, which is recorded by itself: what it is made of comes from the browser, already encoded."""
    from video_production.capabilities.recording.web import WebTake

    sound = request.sources[0].sound
    request.parts.mkdir(parents=True, exist_ok=True)
    try:
        take = WebTake(gst, page, request.parts, request.quality, request.fps, request.size, sound, request.pointer)
        try:
            take.start()
        except Exception:
            take.close()
            raise
    except Exception:
        shutil.rmtree(request.parts, ignore_errors=True)
        raise
    limit = request.duration_seconds or math.inf
    while said.empty() and take.ended_by is None and take.seconds() < limit:
        _report(RecorderReport(seconds=take.seconds(), level=take.level()))
        take.follow(REPORT_SECONDS)
    if said.empty() and take.ended_by is None and request.detach:
        take.ended_by = _limit_reached(limit)
    seconds = _whole_frames(min(take.seconds(), limit), request.fps)
    _report(RecorderReport(seconds=seconds, is_saving=True))
    return _land(request, [take.stop(seconds)], seconds, said)


def _limit_reached(limit: float) -> str:
    return f"It had gone on for {limit:g} seconds, the most it was given (--duration-seconds)."


def _whole_frames(seconds: float, fps: int) -> float:
    """`seconds` in whole frames, so all files can be equally long."""
    return round(seconds * fps) / fps


def _land(request: RecorderRequest, parts: list[Part], seconds: float, said: queue.SimpleQueue[bytes]) -> RecordedFiles:
    """The files of a recording of `seconds`, once they are in the video's assets."""
    is_left = False

    def go_on(done: float) -> bool:
        """Report how much of making them smaller is done. It goes on until whoever started the recording is gone."""
        nonlocal is_left
        _report(RecorderReport(seconds=seconds, is_saving=True, shrunk=round(done, 3)))
        while not said.empty():
            is_left = is_left or not said.get()
        return not is_left

    return land(
        directory=request.directory,
        written=request.parts,
        parts=parts,
        name=request.name,
        fps=request.fps,
        shrinking=Shrinking(request.quality, go_on) if request.shrink else None,
    )


def _show(picture: bytes) -> None:
    _report(RecorderReport(picture=b64encode(picture).decode()))


# Held while a line is written, since what the camera shows is written by a thread of its own.
_reporting = threading.Lock()


def _report(report: RecorderReport) -> None:
    # Whoever started it may be gone, and what is recorded is saved all the same.
    with _reporting, contextlib.suppress(OSError):
        sys.stdout.buffer.write(f"{report.model_dump_json()}\n".encode())
        sys.stdout.buffer.flush()


def unavailable(kind: str, name: str) -> VideoProductionError:
    return VideoProductionError(
        f"Nothing came of the {kind} {name!r}, as when another program uses it. Close that, and check that Windows lets "
        f"desktop apps use the {kind}, in Settings under Privacy & security.",
        f"{kind}-unavailable",
    )


@dataclass
class _Take:
    """One of the sources as it is recorded."""

    source: RecorderSource
    branch: Any
    """What records it, a part of the pipeline."""
    picture_file: Path
    sound_file: Path
    frame: int | None = None
    """The newest that came before the recording began; for a microphone, that of its first sound."""
    first: dict[str, float] = field(default_factory=dict)
    """When the first written of its picture and of its sound was, in seconds of the pipeline."""
    newest: Any = None
    """The last picture that came of a window."""
    is_black: bool = False
    """Whether it is black in place of a window that is minimized."""
    ended_by: str | None = None

    @property
    def has_begun(self) -> bool:
        return ("sound" if self.source.is_microphone else "picture") in self.first


@dataclass
class _Problem:
    """What went wrong with one of the sources."""

    take: _Take
    said: str
    is_source: bool
    """Whether it is what gives its pictures or its sound that failed, and not what is done with them."""


class _Recorder:
    def __init__(
        self,
        gst: Any,
        clock: Any,
        request: RecorderRequest,
        said: queue.SimpleQueue[bytes],
        camera: Camera | None = None,
    ) -> None:
        self._gst = gst
        self._clock = clock
        self._request = request
        self._fps = request.fps
        # Once anything more is said, the recording is over: it is told to stop, or whoever started it is gone.
        self._said = said
        self._camera = camera
        # What is put among the pictures from here did not come from a window.
        self._thread = threading.get_ident()
        self._takes: list[_Take] = []
        # The frame every file starts with, counted from the start of the pipeline.
        self._first_frame: int | None = None
        self._first_frame_lock = threading.Lock()
        # How loud it is, by whether that is the microphone or what programs play.
        self._levels: dict[bool, float] = {}

    def record(self) -> RecordedFiles:
        from video_production.capabilities.recording.sound_delay import SoundDelay

        self._request.parts.mkdir(parents=True, exist_ok=True)
        wanted = next((source.device for source in self._request.sources if source.kind == "camera"), None)
        if self._camera is None and wanted is not None:
            self._camera = Camera(self._gst, self._clock, wanted)
        try:
            pipeline = self._start()
        except Exception:
            shutil.rmtree(self._request.parts, ignore_errors=True)
            raise
        # A microphone's own sound is not late.
        is_heard = any(source.sound and not source.is_microphone for source in self._request.sources)
        delay = SoundDelay(self._gst, self._clock) if is_heard else None
        ended_by = self._go_on(pipeline)
        seconds = _whole_frames(min(self._seconds(pipeline), self._request.duration_seconds or math.inf), self._fps)
        _report(RecorderReport(seconds=seconds, is_saving=True))
        self._wait_for_late(pipeline, self._begins() + seconds)
        self._end(pipeline)
        late = delay.seconds() if delay else 0
        return _land(
            self._request,
            [
                Part(
                    kind=take.source.kind,
                    label=take.source.label,
                    picture=None if take.source.is_microphone else take.picture_file,
                    sound=take.sound_file if "sound" in take.first else None,
                    sound_starts=self._begins()
                    - take.first.get("sound", 0)
                    + (0 if take.source.is_microphone else late),
                    seconds=seconds if take.ended_by is None else None,
                    repeats_sound=take.source.repeats_sound and "sound" in take.first,
                    ended_by=take.ended_by or ended_by,
                )
                for take in self._takes
            ],
            seconds,
            self._said,
        )

    def _start(self) -> Any:
        """The pipeline once pictures of every source come through it, each with the first encoder that works for it. A
        graphics card can have fewer than there are sources."""
        there = [each for each in ENCODERS if self._gst.ElementFactory.find(each.name) is not None]
        used = [0] * len(self._request.sources)
        problems: list[str] = []
        while all(each < len(there) for each in used):
            pipeline = self._pipeline([there[each] for each in used])
            pipeline.set_state(self._gst.State.PLAYING)
            failed = self._until_all_begin(pipeline)
            if not failed:
                return pipeline
            let_go(self._gst, pipeline)
            for problem in failed:
                source = problem.take.source
                if problem.is_source and not source.is_on_screen:
                    raise unavailable(source.kind, source.name)
                at = self._takes.index(problem.take)
                problems.append(f"{source.label} with {there[used[at]].name}: {problem.said}")
                used[at] += 1
        raise VideoProductionError(
            "The recording could not start. "
            + (f"What was tried: {'; '.join(problems)}. " if problems else "No video encoder was found. ")
            + "Check that each window is still open, and that the graphics driver is up to date.",
            "recording-failed",
        )

    def _until_all_begin(self, pipeline: Any) -> list[_Problem]:
        """Wait for the first of every source to be written, and return what kept any from coming."""
        until = time.monotonic() + START_SECONDS
        while time.monotonic() < until:
            problem = self._problem(pipeline, 0.05)
            if problem is not None:
                return [problem]
            if all(take.has_begun for take in self._takes) and self._seconds(pipeline) > 0:
                return []
        late = [_Problem(take, "Nothing came of it.", True) for take in self._takes if take.frame is None]
        # One that nothing came of keeps the others back, which have nothing wrong with them.
        return late or [
            _Problem(take, f"No picture was written within {START_SECONDS} seconds.", False)
            for take in self._takes
            if not take.has_begun
        ]

    def _go_on(self, pipeline: Any) -> str | None:
        """Record until told to stop, for as long as was asked, or until something has ended every take of what is on
        screen, which a camera and a microphone only go along with. Returns what ended it when whoever stops it later
        cannot know."""
        limit = self._request.duration_seconds
        leading = [take for take in self._takes if take.source.is_on_screen] or self._takes
        while self._said.empty() and any(take.ended_by is None for take in leading):
            seconds = self._seconds(pipeline)
            if limit is not None and seconds >= limit:
                if self._request.detach:
                    return _limit_reached(limit)
                break
            _report(
                RecorderReport(seconds=seconds, level=self._levels.get(False), microphone_level=self._levels.get(True))
            )
            # The loudest since the last report, so a short sound shows.
            self._levels = dict.fromkeys(self._levels, 0.0)
            for take in self._takes:
                if take.source.window is not None and take.ended_by is None:
                    self._follow_minimized(take, take.source.window)
            problem = self._problem(pipeline, REPORT_SECONDS)
            if problem is not None and problem.take.ended_by is None:
                take = problem.take
                take.ended_by = self._worded(problem)
                if take.source.is_microphone:
                    self._levels.pop(True, None)
                # Its file is finished now, and the others go on.
                take.branch.send_event(self._gst.Event.new_eos())
        return None

    def _wait_for_late(self, pipeline: Any, end: float) -> None:
        """Go on until everything up to `end`, in seconds of the pipeline, has come."""
        until = time.monotonic() + MOST_TAIL_SECONDS
        time.sleep(TAIL_SECONDS)
        is_on = any(take.source.kind == "camera" and take.ended_by is None for take in self._takes)
        last = pipeline.get_base_time() + end * self._gst.SECOND
        while is_on and self._camera is not None and self._camera.taken < last and time.monotonic() < until:
            time.sleep(0.01)

    def _follow_minimized(self, take: _Take, window: int) -> None:
        """Have `take` be black while its window is minimized, which Windows gives no pictures of, so it is not taken for
        one where nothing happens."""
        from video_production.capabilities.recording.windows_screen import is_minimized

        minimized = is_minimized(window)
        if minimized == take.is_black:
            return
        picture = take.newest
        if minimized:
            picture = picture.copy_deep()
            picture.memset(0, 0, picture.get_size())
        # A window that looks as it did has no new picture once it is open again, so it gets back the one it had.
        take.branch.get_by_name("source").get_static_pad("src").push(picture)
        take.is_black = minimized

    def _worded(self, problem: _Problem) -> str:
        """`problem` as a person would know it. GStreamer says only that its data stopped."""
        from video_production.capabilities.recording.windows_screen import is_open

        source = problem.take.source
        if source.window is not None and not is_open(source.window):
            return "The window was closed."
        if problem.is_source and not source.is_on_screen:
            return f"The {source.kind} stopped, as it does when it is unplugged."
        return problem.said

    def _begins(self) -> float:
        """When every file starts, in seconds of the pipeline."""
        return (self._first_frame or 0) / self._fps

    def _seconds(self, pipeline: Any) -> float:
        now = (self._clock.get_time() - pipeline.get_base_time()) / self._gst.SECOND
        return max(0.0, now - self._begins())

    def _problem(self, pipeline: Any, seconds: float) -> _Problem | None:
        """What went wrong within `seconds`, taking in how loud the sound is meanwhile."""
        gst = self._gst
        until = time.monotonic() + seconds
        while (left := until - time.monotonic()) > 0:
            message = pipeline.get_bus().timed_pop_filtered(
                int(left * gst.SECOND), gst.MessageType.ERROR | gst.MessageType.ELEMENT
            )
            if message is None:
                break
            its = (take for take in self._takes if message.src.has_as_ancestor(take.branch))
            take = next(its, self._takes[0])
            if message.type == gst.MessageType.ERROR:
                return _Problem(take, message.parse_error()[0].message, message.src.get_name() == "source")
            structure = message.get_structure()
            if structure is not None and structure.get_name() == "level":
                loudest = max(structure.get_value("peak"), default=-math.inf)
                of_microphone = take.source.is_microphone
                self._levels[of_microphone] = max(self._levels.get(of_microphone, 0.0), level_of(loudest))
        failure = self._camera.failure() if self._camera else None
        if failure is None:
            return None
        return _Problem(next(take for take in self._takes if take.source.kind == "camera"), failure, True)

    def _end(self, pipeline: Any) -> None:
        """Have what is on its way written, and the files finished."""
        gst = self._gst
        pipeline.send_event(gst.Event.new_eos())
        until = time.monotonic() + END_SECONDS
        while (left := until - time.monotonic()) > 0:
            # What ended the recording may have more to say of itself, which is no reason not to wait for the rest.
            message = pipeline.get_bus().timed_pop_filtered(int(left * gst.SECOND), gst.MessageType.EOS)
            if message is not None:
                break
        let_go(gst, pipeline)
        if self._camera is not None:
            self._camera.close()

    def _pipeline(self, encoders: list[Encoder]) -> Any:
        """A pipeline that records each source with the encoder in its place, for which `_takes` is made anew. In one
        pipeline they all go by the same time."""
        pipeline = self._gst.Pipeline.new(None)
        pipeline.use_clock(self._clock)
        self._first_frame = None
        self._takes = [
            self._take(pipeline, source, encoder)
            for source, encoder in zip(self._request.sources, encoders, strict=True)
        ]
        return pipeline

    def _take(self, pipeline: Any, source: RecorderSource, encoder: Encoder) -> _Take:
        gst = self._gst
        made = []
        if not source.is_microphone:
            # Scaled in two steps when it is recorded smaller, since one alone skips pixels when it goes far.
            halfway = "" if self._request.size is None else "! d3d11convert ! capsfilter name=halfway "
            made.append(
                f"{_pictures(source, self._fps, self._request.pointer)} ! videocrop name=crop {halfway}! d3d11convert ! capsfilter name=size "
                f"! {encoder.described(gst, self._request.quality, self._fps)} "
                "! h264parse ! queue name=picture ! matroskamux ! filesink name=picture-file"
            )
        if source.sound:
            made.append(
                f"{_sound(source)} ! level interval={gst.SECOND // 20} ! queue name=sound ! matroskamux "
                "! filesink name=sound-file"
            )
        branch = gst.parse_bin_from_description(" ".join(made), False)
        pipeline.add(branch)
        take = _Take(
            source=source,
            branch=branch,
            picture_file=self._request.parts / f"{source.label}-picture.mkv",
            sound_file=self._request.parts / f"{source.label}-sound.mkv",
        )
        if not source.is_microphone:
            branch.get_by_name("picture-file").set_property("location", str(take.picture_file))
            pictures = branch.get_by_name("source").get_static_pad("src")
            pictures.add_probe(gst.PadProbeType.EVENT_DOWNSTREAM, self._sizes(take))
            if source.is_on_screen:
                pictures.add_probe(gst.PadProbeType.BUFFER, self._stamps(pipeline, take))
            elif self._camera is not None:
                self._camera.hand_to(pipeline, branch.get_by_name("source"))
            branch.get_by_name("crop").get_static_pad("sink").add_probe(gst.PadProbeType.BUFFER, self._waits(take))
            self._note_first(take, "picture")
        if source.sound:
            branch.get_by_name("sound-file").set_property("location", str(take.sound_file))
            self._note_first(take, "sound")
        return take

    def _stamps(self, pipeline: Any, take: _Take) -> Any:
        """Gives each picture the time of the frame it came in, or of the next when that has one, so every frame of the
        file is as long as the others. The source gives it the time it began to wait for it, so while little changes on
        screen most pictures would be taken for late ones, and dropped."""
        gst = self._gst
        last = -1

        def came(_: Any, info: Any) -> Any:
            nonlocal last
            now = (self._clock.get_time() - pipeline.get_base_time()) * CAPTURED_FPS / gst.SECOND
            frame = max(last + 1, round(now))
            if frame - now > MOST_AHEAD:
                return gst.PadProbeReturn.DROP
            last = frame
            with info.writable_object() as buffer:
                buffer.pts = round(frame * gst.SECOND / CAPTURED_FPS)
                # The source says how long it took to come, by which livesync would space the pictures it repeats.
                buffer.duration = round((frame + 1) * gst.SECOND / CAPTURED_FPS) - buffer.pts
            if take.source.window is not None and threading.get_ident() != self._thread:
                take.newest = info.get_buffer()
            return gst.PadProbeReturn.OK

        return came

    def _waits(self, take: _Take) -> Any:
        """Leaves out the pictures of `take` until there is something of every take and they have settled, so all files
        start with the same frame."""
        gst = self._gst

        def came(pad: Any, info: Any) -> Any:
            frame = round(self._running_seconds(pad, info.get_buffer()) * self._fps)
            if not self._is_begun(take, frame):
                return gst.PadProbeReturn.DROP
            return gst.PadProbeReturn.REMOVE

        return came

    def _is_begun(self, take: _Take, frame: int) -> bool:
        """Whether the files have started by `frame`, which `take` has something at. They do once every take has."""
        with self._first_frame_lock:
            if self._first_frame is None:
                take.frame = frame
                newest = [each.frame for each in self._takes if each.frame is not None]
                if len(newest) == len(self._takes):
                    self._first_frame = max(newest) + round(SETTLE_SECONDS * self._fps)
            return self._first_frame is not None and frame >= self._first_frame

    def _sizes(self, take: _Take) -> Any:
        """Has the video keep the size the first picture has. One of another size, as when the window is resized, is
        fitted in it."""
        gst = self._gst
        crop, halfway, size = (take.branch.get_by_name(name) for name in ("crop", "halfway", "size"))

        def came(_: Any, info: Any) -> Any:
            event = info.get_event()
            if event.type != gst.EventType.CAPS:
                return gst.PadProbeReturn.OK
            picture = event.parse_caps().get_structure(0)
            whole = [picture.get_value(side) for side in SIDES]
            across, down = (_cut(*each) for each in zip(whole, take.source.screen or whole, strict=True))
            for side, value in (
                ("right", whole[0] - across),
                ("bottom", whole[1] - down),
            ):
                crop.set_property(side, value)
            wanted = self._request.size or min(across, down)
            scale = min(1, MOST_PIXELS / max(across, down), wanted / min(across, down))
            if halfway is not None:
                halfway.set_property("caps", gst.Caps.from_string(_scaled(across, down, min(1, 2 * scale), "BGRA")))
            caps = f"{_scaled(across, down, scale, 'NV12')},colorimetry=bt709"
            size.set_property("caps", gst.Caps.from_string(caps))
            return gst.PadProbeReturn.REMOVE

        return came

    def _note_first(self, take: _Take, name: str) -> None:
        gst = self._gst

        def came(pad: Any, info: Any) -> Any:
            take.first[name] = seconds = self._running_seconds(pad, info.get_buffer())
            if take.source.is_microphone:
                self._is_begun(take, round(seconds * self._fps))
            return gst.PadProbeReturn.REMOVE

        take.branch.get_by_name(name).get_static_pad("src").add_probe(gst.PadProbeType.BUFFER, came)

    def _running_seconds(self, pad: Any, buffer: Any) -> float:
        """When `buffer` is, in seconds of the pipeline. An encoder counts from a start of its own, which the segment it
        sends says."""
        gst = self._gst
        segment = pad.get_sticky_event(gst.EventType.SEGMENT, 0).parse_segment()
        return segment.to_running_time(gst.Format.TIME, buffer.pts) / gst.SECOND


SIDES = ("width", "height")


def _scaled(width: int, height: int, scale: float, coded: str) -> str:
    """A picture on the graphics card at `scale`, with sides that are even, which video needs."""
    width, height = (max(2, int(each * scale) // 2 * 2) for each in (width, height))
    return f"video/x-raw(memory:D3D11Memory),format={coded},width={width},height={height},pixel-aspect-ratio=1/1"


def _pictures(source: RecorderSource, fps: int, pointer: bool) -> str:
    """What gives the pictures of `source` at an even rate, on the graphics card."""
    if source.kind == "camera":
        # videorate repeats a picture until the next, which is all a camera that is slower than the video needs. From one
        # way of coding colors to another, d3d11convert has them right only by way of RGB.
        return (
            "appsrc name=source is-live=true format=time ! queue ! d3d11upload ! d3d11convert ! video/x-raw(memory:D3D11Memory),format=BGRA "
            f"! videorate skip-to-first=true ! video/x-raw(memory:D3D11Memory),framerate={fps}/1"
        )
    what = f"window-handle={source.window}" if source.window else f"monitor-handle={source.monitor}"
    # Its other way of capturing, `dxgi`, repeats pictures of a monitor with the wrong times. livesync repeats the last
    # picture while nothing changes, and drops nearly every new one without some latency to work with. The one frame it
    # can leave out before a new picture is filled in by videorate, which alone would lose more than that.
    return (
        f"d3d11screencapturesrc name=source capture-api=wgc show-cursor={str(pointer).lower()} {what} "
        f"! video/x-raw(memory:D3D11Memory),framerate={CAPTURED_FPS}/1 ! queue ! livesync latency=50000000 ! videorate "
        f"! video/x-raw(memory:D3D11Memory),framerate={CAPTURED_FPS}/1 ! videorate "
        f"! video/x-raw(memory:D3D11Memory),framerate={fps}/1"
    )


def _sound(source: RecorderSource) -> str:
    """What gives the sound of `source`."""
    # Without its times made anew, sound is off by a different amount in every recording.
    recorded = "wasapi2src slave-method=re-timestamp"
    if source.is_microphone:
        # In one channel, since many have a voice in only the left of two.
        return (
            f"{recorded} name=source device={quoted(source.device or '')} ! queue ! audioconvert ! audioresample "
            "! audio/x-raw,format=F32LE,rate=48000,channels=1"
        )
    # Every program but this one is on whichever output each plays. The sound of one output would be gone when another
    # is switched to.
    whose = (
        f"exclude-process-tree loopback-target-pid={os.getpid()}"
        if source.process is None
        else f"include-process-tree loopback-target-pid={source.process}"
    )
    return (
        f"{recorded} loopback=true loopback-mode={whose} ! queue ! audioconvert ! audioresample "
        "! audio/x-raw,format=S16LE,rate=48000,channels=2"
    )


def _cut(length: int, screen: int) -> int:
    """How much of a picture's side is kept: what is on the screen, and an even number, which video needs."""
    kept = screen if screen < length <= screen + OVER_PIXELS else length
    return kept // 2 * 2


if __name__ == "__main__":
    raise SystemExit(main())
