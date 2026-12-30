"""Record windows and monitors of this computer, with their sound, a camera, and a microphone, or a page of a hidden
browser, into a video's assets."""

from collections.abc import Callable
from importlib.util import find_spec
from pathlib import Path
import platform
import sys
import time
from typing import TYPE_CHECKING, get_args

from video_production.capabilities.recording.detached import Detached
from video_production.capabilities.recording.landing import NAME, SOUND_SUFFIX, SUFFIX, parts_directory
from video_production.capabilities.recording.recorder import (
    STOP,
    RecorderCamera,
    RecorderReport,
    RecorderRequest,
    RecorderSource,
    unavailable,
)
from video_production.capabilities.recording.recorder_process import RecorderProcess, failure
from video_production.schemas import (
    RecordedFiles,
    RecordingDevice,
    RecordingFps,
    RecordingMonitor,
    RecordingProgress,
    RecordingQuality,
    RecordingSources,
    RecordingWindow,
    VideoProductionError,
    WebPage,
)
from video_production.shared.names import allowed_name, free_slug, slug
from video_production.shared.store import video_directory

if TYPE_CHECKING:
    from video_production.capabilities.recording.windows_devices import Device
    from video_production.capabilities.recording.windows_screen import Window

# The files of a long recording can be large, and are copied once at its end.
SAVE_SECONDS = 1800
# What the recorder is made with, which comes with the tool where there is one for the Python it runs on.
NEEDED = ("gstreamer_libs", "gstreamer_plugins", "gstreamer_python")
# How long a camera gets to turn off. It takes a fraction of a second.
CLOSE_SECONDS = 3
PICTURE_SIZE = (320, 180)
# Text is hard to read in less.
LEAST_SIZE = 360
# Names the first microphone or camera there is.
DEFAULT = "default"


class RecordingCamera:
    """A camera that is on, so it can be seen before it is recorded, and a recording with it starts sooner."""

    def __init__(self, id: str, name: str) -> None:
        self.id = id
        self._process = RecorderProcess()
        self._process.send(RecorderCamera(device=id, name=name))
        self._is_recorded = False

    def picture(self) -> bytes | None:
        """What it shows now, as a small JPEG; None until it has something, which takes a few seconds."""
        if self._process.ended.is_set() and not self._is_recorded:
            raise self._process.failure()
        return self._process.picture

    def close(self) -> None:
        """Turn it off, unless it is being recorded, which goes on. Returns once other programs can use it."""
        if not self._is_recorded:
            self._process.leave()
            self._process.ended.wait(CLOSE_SECONDS)

    def handed_over(self) -> RecorderProcess:
        """The process it is on in, which is the recording's from now on."""
        self._is_recorded = True
        return self._process


class RecordingMicrophone:
    """A microphone that is listened to, so how loud it is can be seen before it is recorded."""

    def __init__(self, id: str, name: str) -> None:
        from video_production.capabilities.recording.windows_listening import Listening

        self.id = id
        self._name = name
        try:
            self._listening = Listening(id)
        except OSError:
            raise unavailable("microphone", name) from None

    def level(self) -> float:
        """The loudest it was since this was last asked, from 0 to 1."""
        try:
            return self._listening.level()
        except OSError:
            raise unavailable("microphone", self._name) from None

    def close(self) -> None:
        """Stop listening."""
        self._listening.close()


class Recording:
    """A recording that goes on in a process of its own, until `stop` or what it was limited to."""

    def __init__(self, video: str, request: RecorderRequest, camera: RecordingCamera | None = None) -> None:
        self.video = video
        """The id of the video it goes to."""
        self.directory = request.directory
        self._process = RecorderProcess() if camera is None else camera.handed_over()
        self._process.send(request)
        self._process.heard.wait()
        if self._process.ended.is_set() and self._process.last.files is None:
            raise self._process.failure()

    def progress(self) -> RecordingProgress:
        """How far it has come."""
        last = self._process.last
        has_ended = self._process.ended.is_set()
        since = 0 if last.is_saving or has_ended else time.monotonic() - self._process.last_came
        return RecordingProgress(
            seconds=last.seconds + since,
            level=last.level,
            microphone_level=last.microphone_level,
            is_saving=last.is_saving and not has_ended,
            shrunk=None if has_ended else last.shrunk,
            has_ended=has_ended,
        )

    def wait(self, seconds: float | None = None) -> bool:
        """Wait until it is over, by itself or stopped, and its files are saved; at most `seconds`, unless None.
        Returns whether it is."""
        return self._process.ended.wait(seconds)

    def stop(self) -> RecordedFiles:
        """End it, unless it already is, and return its files once they are in the video's assets."""
        self._process.send(STOP)
        stopped = time.monotonic()
        while not self._process.ended.wait(1):
            # Making its files smaller can take longer than it was, and is reported on all along.
            if time.monotonic() - max(stopped, self._process.last_came) > SAVE_SECONDS:
                raise VideoProductionError(
                    f"The recording was not saved within {SAVE_SECONDS // 60} minutes.", "recording-failed"
                )
        if self._process.last.files is None:
            raise self._process.failure()
        return self._process.last.files

    def close(self) -> None:
        """End it, unless it already is, and return once it is saved. Its files are not made any smaller, which can take
        long."""
        # A detached one goes on when it is only left.
        self._process.send(STOP)
        self._process.leave()
        self._process.ended.wait(SAVE_SECONDS)


def list_recording_sources() -> RecordingSources:
    """What can be recorded."""
    _check_can_record()
    from video_production.capabilities.recording import windows_devices, windows_screen

    return RecordingSources(
        windows=[
            RecordingWindow(
                id=str(window.handle),
                title=window.title,
                program=window.program,
                width=None if window.is_minimized else window.width,
                height=None if window.is_minimized else window.height,
                is_minimized=window.is_minimized,
            )
            for window in windows_screen.windows()
        ],
        monitors=[
            RecordingMonitor(number=number, width=screen.width, height=screen.height, is_main=screen.is_primary)
            for number, screen in enumerate(windows_screen.screens(), 1)
        ],
        microphones=[RecordingDevice(id=each.id, name=each.name) for each in windows_devices.microphones()],
        cameras=[RecordingDevice(id=each.id, name=each.name) for each in windows_devices.cameras()],
    )


def read_recording_picture(window: str | None = None, monitor: int | None = None) -> bytes | None:
    """What a window or a monitor shows now, as a small PNG; None when it cannot be drawn."""
    _check_can_record()
    from video_production.capabilities.recording import windows_screen

    if monitor is not None:
        return windows_screen.picture_of_screen(windows_screen.screen_numbered(monitor), *PICTURE_SIZE)
    found = next((each for each in windows_screen.windows() if str(each.handle) == window), None)
    return None if found is None else windows_screen.picture_of_window(found, *PICTURE_SIZE)


def open_recording_window(window: str) -> None:
    """Open a window behind the others when it is minimized."""
    _check_can_record()
    opened_window(window)


def opened_window(window: str) -> "Window":
    """The window `window` names, opened behind the others when it is minimized."""
    found = _window_named(window)
    _open(found)
    return found


def open_recording_camera(camera: str) -> RecordingCamera:
    """Turn a camera on."""
    _check_can_record()
    from video_production.capabilities.recording import windows_devices

    found = _device_named("camera", camera, windows_devices.cameras())
    return RecordingCamera(found.id, found.name)


def open_recording_microphone(microphone: str) -> RecordingMicrophone:
    """Listen to a microphone."""
    _check_can_record()
    from video_production.capabilities.recording import windows_devices

    found = _device_named("microphone", microphone, windows_devices.microphones())
    return RecordingMicrophone(found.id, found.name)


def start_recording(
    video: str,
    windows: list[str] | None = None,
    monitors: list[int] | None = None,
    name: str | None = None,
    sound: bool = True,
    microphone: str | None = None,
    camera: str | RecordingCamera | None = None,
    duration_seconds: float | None = None,
    quality: RecordingQuality = "high",
    fps: RecordingFps = 60,
    size: int | None = None,
    shrink: bool = False,
    detach: bool = False,
    workspace: Path | None = None,
    page: Callable[[], WebPage] | None = None,
    pointer: bool = True,
    run: str = "",
) -> Recording:
    """Start recording, and return the recording once it is going. `page` finds the one to record, once all else is
    known to be right. `run` is the one whose agent asks for it, when one does."""
    others = bool(windows or monitors) or microphone is not None or camera is not None
    if not others and page is None:
        raise VideoProductionError(
            "Name what to record: windows (--window), monitors (--monitor), a camera (--camera), a microphone "
            "(--microphone), or any of them together, or a page (--web).",
            "bad-arguments",
        )
    if others and page is not None:
        raise VideoProductionError(
            "A page (--web) is recorded by itself. Leave out the windows, monitors, camera, and microphone.",
            "bad-arguments",
        )
    if duration_seconds is not None and duration_seconds <= 0:
        raise VideoProductionError("How long to record (--duration-seconds) is more than 0.", "bad-arguments")
    if quality not in get_args(RecordingQuality) or fps not in get_args(RecordingFps):
        raise VideoProductionError(
            "The quality (--quality) is highest, high, or smaller, and the frames a second (--fps) are 30 or 60.",
            "bad-arguments",
        )
    if size is not None and size < LEAST_SIZE:
        raise VideoProductionError(
            f"The size (--size) is how many pixels the shorter side has at most, {LEAST_SIZE} or more, such as 1080.",
            "bad-arguments",
        )
    called = NAME if name is None else checked_name(name)
    directory = video_directory(video, workspace)
    _check_can_record()
    is_on = isinstance(camera, RecordingCamera)
    camera_id = camera.id if is_on else camera
    request = RecorderRequest(
        sources=[RecorderSource(kind="web", label="web", page=page(), sound=sound)]
        if page is not None
        else [*_sources(windows or [], monitors or [], sound), *_devices(camera_id, microphone)],
        directory=directory,
        parts=parts_directory(directory),
        name=called,
        duration_seconds=duration_seconds,
        quality=quality,
        fps=fps,
        size=size,
        pointer=pointer,
        shrink=shrink,
        detach=detach,
        run=run,
    )
    return Recording(directory.name, request, camera if is_on else None)


def stop_recording(video: str, workspace: Path | None = None) -> RecordedFiles:
    """End the detached recording of `video`, unless it already is, and return its files once they are saved."""
    last = RecorderReport.model_validate_json(Detached(video_directory(video, workspace)).stop())
    if last.files is None:
        raise failure(last)
    return last.files


def end_recording_for(run: str, directory: Path) -> None:
    """End the detached recording of the video in `directory` when the agent of `run` started it and it still goes on."""
    Detached(directory).end_for(run)


def _check_can_record() -> None:
    if sys.platform != "win32":
        raise VideoProductionError(
            "Recording only works on Windows so far. Record with another program, and bring the file in with "
            "`video-production import-assets`.",
            "cannot-record-here",
        )
    if any(find_spec(name) is None for name in NEEDED):
        raise VideoProductionError(
            "What records comes with the tool only for Python 3.13 on an Intel or AMD computer, and this is Python "
            f"{sys.version_info.major}.{sys.version_info.minor} on {platform.machine()}. Install the tool again with "
            "`--python 3.13` after `uv tool install`.",
            "cannot-record-here",
        )


def checked_name(name: str) -> str:
    """`name` without the extension, once it is known to be one a file can have."""
    wanted = name.strip()
    if wanted.lower().endswith((SUFFIX, SOUND_SUFFIX)):
        wanted = wanted[: wanted.rindex(".")]
    if allowed_name(wanted) != wanted:
        raise VideoProductionError(
            f"A recording cannot be named {name!r} (--name). Leave out folders, a dot at the start or the end, and "
            '< > : " | ? *, such as "city tour".',
            "bad-name",
        )
    return wanted


def _sources(windows: list[str], monitors: list[int], sound: bool) -> list[RecorderSource]:
    """What to record of the screen, each once: the monitors by number, and then the windows as they were named. Each
    sound is recorded once too: what every program plays with the first monitor, and what one plays with its first
    window."""
    from video_production.capabilities.recording import windows_screen

    sources: list[RecorderSource] = []
    for number in sorted(set(monitors)):
        screen = windows_screen.screen_numbered(number)
        sources.append(
            RecorderSource(
                kind="monitor",
                label=f"monitor-{number}",
                monitor=screen.handle,
                screen=(screen.width, screen.height),
                sound=sound and not sources,
            )
        )
    named = list({each.handle: each for each in map(_window_named, windows)}.values())
    for window in named:
        _open(window)
    programs = {each.process for each in named}
    heard: set[int] = set()
    for window in named:
        screen = windows_screen.screen_of(window)
        # Those of a camera and a microphone are their own, whatever programs are called.
        labels = {"camera", "microphone", *(each.label for each in sources)}
        sources.append(
            RecorderSource(
                kind="window",
                label=free_slug(slug(window.program, "window"), labels.__contains__),
                window=window.handle,
                screen=(screen.width, screen.height),
                sound=sound and window.process not in heard,
                process=window.process,
                # Windows gives what a program plays with the sound of the one that started it as well, though not with
                # that of the one that started that.
                repeats_sound=bool(monitors) or windows_screen.parent_of(window.process) in programs,
            )
        )
        heard.add(window.process)
    return sources


def _devices(camera: str | None, microphone: str | None) -> list[RecorderSource]:
    """The camera and the microphone to record, those that were named."""
    from video_production.capabilities.recording import windows_devices

    sources: list[RecorderSource] = []
    if camera is not None:
        found = _device_named("camera", camera, windows_devices.cameras())
        sources.append(RecorderSource(kind="camera", label="camera", device=found.id, name=found.name, sound=False))
    if microphone is not None:
        found = _device_named("microphone", microphone, windows_devices.microphones())
        sources.append(
            RecorderSource(kind="microphone", label="microphone", device=found.id, name=found.name, sound=True)
        )
    return sources


def _device_named(kind: str, wanted: str, there: list["Device"]) -> "Device":
    """The microphone or camera `wanted` is the id of or names, or the first when it is `DEFAULT`."""
    if not there:
        raise VideoProductionError(f"No {kind} is connected. Connect one, or record without it.", f"no-such-{kind}")
    if wanted.strip().casefold() == DEFAULT:
        return there[0]
    found = _those_named(wanted, there, lambda each: each.id, lambda each: [each.name])
    if len(found) != 1:
        named = ", ".join(f"{each.name!r} ({each.id})" for each in found or there)
        raise VideoProductionError(
            f"There is no {kind} named {wanted!r}. There is {named}. Name one of them, or use {DEFAULT!r}."
            if not found
            else f"There are {len(found)} {kind}s named {wanted!r}: {named}. Name one by the id in brackets.",
            f"no-such-{kind}",
        )
    return found[0]


def _window_named(window: str) -> "Window":
    """The window with the id `window`, or the one whose title or program has it."""
    from video_production.capabilities.recording import windows_screen

    there = windows_screen.windows()
    found = _those_named(window, there, lambda each: str(each.handle), lambda each: [each.title, each.program])
    if len(found) != 1:
        named = ", ".join(f"{each.title!r} ({each.handle})" for each in found or there)
        raise VideoProductionError(
            f"There is no window named {window!r}. The windows: {named or 'none'}. Name one of them."
            if not found
            else f"There are {len(found)} windows named {window!r}: {named}. Name one by the id in brackets.",
            "no-such-window",
        )
    return found[0]


def _open(window: "Window") -> None:
    from video_production.capabilities.recording import windows_screen

    if window.is_minimized and not windows_screen.open_behind(window.handle):
        raise VideoProductionError(
            f"The window {window.title!r} is minimized, so nothing draws it, and it did not open. Open it yourself. "
            "Others may cover it.",
            "window-minimized",
        )


def _those_named[Each](
    wanted: str, there: list[Each], id_of: Callable[[Each], str], names_of: Callable[[Each], list[str]]
) -> list[Each]:
    """The one with the id `wanted`, or else those with it as a name, or else those with it in one."""
    text = wanted.strip().casefold()
    return (
        [each for each in there if id_of(each).casefold() == text]
        or [each for each in there if text in (name.casefold() for name in names_of(each))]
        or [each for each in there if any(text in name.casefold() for name in names_of(each))]
    )
