"""Make a file of a video. A page in a hidden browser draws every frame with the code that draws it in the app, mixes its
sound the same way, and encodes the pictures. What it sends is put together here."""

from base64 import b64decode
from collections.abc import Callable
import contextlib
from fractions import Fraction
import math
import os
from pathlib import Path
import secrets
import shutil
import threading
import time
from typing import Any, BinaryIO

from video_production.schemas import (
    Asset,
    Component,
    ExportedVideo,
    ExportListing,
    Problem,
    RecordingQuality,
    Video,
    VideoDocument,
    VideoProblemsError,
    VideoProductionError,
    WebPage,
)
from video_production.shared import ffmpeg, files
from video_production.shared.documents import exact_rate, frame_at, length_of
from video_production.shared.drawing import DrawingPage, OpenPage, to_draw, video_url
from video_production.shared.encoding import MOST_PIXELS, PIXEL_BITS, QUANTIZERS
from video_production.shared.names import allowed_name, free_name
from video_production.shared.plans import is_of_plan
from video_production.shared.store import EXPORTS_FOLDER, cache_directory, data_directory

SUFFIX = ".mp4"
LEAST_PIXELS = 16
# How long the page may go without a word. One frame can take a component a while.
QUIET_SECONDS = 120
# In turns, since Windows does not interrupt one wait without end.
TURN_SECONDS = 1
# How colors were turned into brightness and the rest, by the names the browser has for it, as H.264 numbers them.
MATRICES = {"bt709": 1, "bt470bg": 5, "smpte170m": 6}
PROBLEMS_NAMED = 5
# Below this duration, starting a second hidden browser costs more time than splitting frames saves.
PARALLEL_MIN_SECONDS = 10.0
# Two concurrent hardware encode sessions stay within consumer GPU limits while scaling 4K and heavy scenes.
PARALLEL_WORKERS = 2


class _ShardCancelledError(Exception):
    """Stops a shard worker after another shard failed or the caller cancelled."""


def list_exports(video: Video) -> ExportListing:
    """What was exported of `video`, and what the next export is called."""
    there = (video.directory / EXPORTS_FOLDER).glob(f"*{SUFFIX}")
    return ExportListing(
        name=_checked_name(video.document.title, is_title=True), files=sorted(each.name for each in there)
    )


def export_video(
    video: Video,
    components: list[Component],
    assets: list[Asset],
    open_page: OpenPage,
    name: str | None = None,
    replace: bool = True,
    size: int | None = None,
    fps: float | None = None,
    quality: RecordingQuality = "high",
    start: float = 0,
    end: float | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> ExportedVideo:
    """Export `video` as it was read, with what there is for it, on the page that `open_page` opens."""
    called = _checked_name(video.document.title if name is None else name, is_title=name is None)
    _refuse_problems([each for each in video.problems if not is_of_plan(each)])
    document = _at_rate(video.document, fps)
    first, last = _frames(document, start, end)
    width, height = _size(document, size)
    if quality not in QUANTIZERS:
        raise _bad(f"There is no quality {quality!r} (--quality). Use one of: {', '.join(QUANTIZERS)}.")
    if replace:
        _refuse_in_use(video.directory / EXPORTS_FOLDER / f"{called}{SUFFIX}")
    on_progress = on_progress or (lambda done: None)
    on_progress(0)
    rate = Fraction(exact_rate(document.fps)).limit_denominator(1001)
    written = cache_directory(video.directory) / f"export-{secrets.token_hex(6)}"
    written.mkdir()
    try:
        base_asked = {
            **to_draw(document, components, assets, width, height, written.name),
            "quantizer": QUANTIZERS[quality],
            "bitrate": round(width * height * float(rate) * PIXEL_BITS[quality]),
        }
        ranges = _shard_ranges(first, last, rate)
        if len(ranges) == 1:
            picture, sound, sound_rate, matrix = _draw_single(
                video.id, document, width, first, last, base_asked, open_page, written, on_progress
            )
        else:
            picture, sound, sound_rate, matrix = _draw_parallel(
                video.id, document, width, first, last, ranges, base_asked, open_page, written, on_progress
            )
        whole = written / f"whole{SUFFIX}"
        ffmpeg.write_export(picture, sound, whole, rate, sound_rate, matrix)
        file = _landed(video.directory, whole, called, replace)
    except OSError as error:
        raise _failed(f"{error}. Check that the disk has room.") from None
    finally:
        shutil.rmtree(written, ignore_errors=True)
    return ExportedVideo(
        file=file, duration=round((last - first) / float(rate), 6), width=width, height=height, fps=document.fps
    )


def _shard_ranges(first: int, last: int, rate: Fraction, workers: int | None = None) -> list[tuple[int, int]]:
    """GOP-aligned frame ranges for parallel export. Splits only on 1-second keyframe boundaries so concatenating the
    resulting Annex-B H.264 streams preserves identical keyframes and per-GOP quality."""
    total = last - first
    max_workers = PARALLEL_WORKERS if workers is None else workers
    if max_workers <= 1 or (os.cpu_count() or 1) < 4 or total / float(rate) < PARALLEL_MIN_SECONDS:
        return [(first, last)]
    gop = max(1, round(float(rate)))
    total_gops = total // gop
    count = min(max_workers, total_gops)
    if count <= 1:
        return [(first, last)]
    ranges: list[tuple[int, int]] = []
    for index in range(count):
        start_frame = first + (index * total_gops // count) * gop
        end_frame = last if index == count - 1 else first + ((index + 1) * total_gops // count) * gop
        if end_frame > start_frame:
            ranges.append((start_frame, end_frame))
    return ranges


def _draw_single(
    video_id: str,
    document: VideoDocument,
    width: int,
    first: int,
    last: int,
    base_asked: dict[str, Any],
    open_page: OpenPage,
    written: Path,
    on_progress: Callable[[float], None],
) -> tuple[Path, Path | None, int, int]:
    with open_page() as (stage, page):
        asked = {
            **base_asked,
            "files": f"{video_url(stage, video_id)}/files",
            "from": first,
            "to": last,
        }
        made = _Drawing(page, written, last - first, on_progress)
        made.draw(asked, document, width)
    return made.picture, made.sound, made.sound_rate, made.matrix


def _draw_parallel(
    video_id: str,
    document: VideoDocument,
    width: int,
    first: int,
    last: int,
    ranges: list[tuple[int, int]],
    base_asked: dict[str, Any],
    open_page: OpenPage,
    written: Path,
    on_progress: Callable[[float], None],
) -> tuple[Path, Path | None, int, int]:
    total_frames = last - first
    lock = threading.Lock()
    drawn = [0] * len(ranges)
    updated = threading.Event()
    cancelled = threading.Event()
    active: list[_Drawing] = []
    errors: list[BaseException] = []
    results: list[_Drawing | None] = [None] * len(ranges)

    def stop_all() -> None:
        with lock:
            cancelled.set()
            drawings = list(active)
        for each in drawings:
            cancel = getattr(each, "cancel", None)
            if callable(cancel):
                cancel()

    def run_shard(index: int, start_frame: int, end_frame: int) -> None:
        shard_dir = written / f"shard-{index}"
        shard_dir.mkdir()
        shard_frames = end_frame - start_frame

        def shard_progress(fraction: float) -> None:
            if cancelled.is_set():
                raise _ShardCancelledError
            with lock:
                drawn[index] = min(shard_frames, max(drawn[index], round(fraction * shard_frames)))
            updated.set()

        try:
            with open_page() as (stage, page):
                if cancelled.is_set():
                    return
                asked = {
                    **base_asked,
                    "files": f"{video_url(stage, video_id)}/files",
                    "from": start_frame,
                    "to": end_frame,
                    # Only the first shard mixes the full range's sound; the rest render video only.
                    "sound": {"from": first, "to": last} if index == 0 else None,
                }
                drawing = _Drawing(page, shard_dir, shard_frames, shard_progress)
                with lock:
                    if cancelled.is_set():
                        cancel = getattr(drawing, "cancel", None)
                        if callable(cancel):
                            cancel()
                        return
                    active.append(drawing)
                drawing.draw(asked, document, width)
                results[index] = drawing
        except _ShardCancelledError:
            pass
        except BaseException as error:
            with lock:
                is_first = not cancelled.is_set()
                if is_first:
                    errors.append(error)
            if is_first:
                stop_all()
        finally:
            updated.set()

    threads = [
        threading.Thread(target=run_shard, args=(index, start_frame, end_frame), daemon=True)
        for index, (start_frame, end_frame) in enumerate(ranges)
    ]
    for thread in threads:
        thread.start()
    last_reported = -1.0
    try:
        while any(thread.is_alive() for thread in threads):
            updated.wait(TURN_SECONDS)
            updated.clear()
            with lock:
                done_frames = sum(drawn)
                first_error = errors[0] if errors else None
            if first_error is not None:
                break
            progress = min(1.0, done_frames / total_frames)
            # Called on every turn as well as on progress, so cancellation interrupts even while a frame takes long.
            on_progress(progress)
            last_reported = progress
    except BaseException:
        stop_all()
        for thread in threads:
            thread.join()
        raise
    for thread in threads:
        thread.join()
    if errors:
        raise errors[0]
    if last_reported < 1.0:
        on_progress(1.0)
    finished = [each for each in results if each is not None]
    if len(finished) != len(ranges):
        raise _failed("A part of the export did not finish.")
    combined = written / "picture.h264"
    with combined.open("wb") as output:
        for shard in finished:
            with shard.picture.open("rb") as part:
                shutil.copyfileobj(part, output)
    return combined, finished[0].sound, finished[0].sound_rate, finished[0].matrix


class _Drawing:
    """The files that the page's pictures and sound are written to as they come."""

    def __init__(self, page: WebPage, written: Path, frames: int, on_progress: Callable[[float], None]) -> None:
        self.picture = written / "picture.h264"
        self.sound: Path | None = None
        self.sound_rate = 0
        self.matrix = MATRICES["bt709"]
        self._written = written
        self._frames = frames
        self._on_progress = on_progress
        self._page = DrawingPage(page, _failed)

    def cancel(self) -> None:
        """Close the browser connection so an in-flight draw returns promptly."""
        self._page.close()

    def draw(self, asked: dict[str, Any], document: VideoDocument, width: int) -> None:
        """Have the page draw what is `asked`, and return once all of it is written."""
        try:
            self._on_progress(0)
            self._page.ask("exportVideo", asked, document.canvas, width)
            with self.picture.open("wb") as picture, (self._written / "sound.f32").open("wb") as sound:
                self._take_in(picture, sound)
        finally:
            self._page.close()

    def _take_in(self, picture: BinaryIO, sound: BinaryIO) -> None:
        drawn, heard_last = 0, time.monotonic()
        while True:
            came = self._page.said(TURN_SECONDS)
            if came is None:
                # Whoever asked for it can end it in there, also while a frame or the sound takes long.
                self._on_progress(drawn / self._frames)
                if time.monotonic() - heard_last > QUIET_SECONDS:
                    raise _failed(f"Frame {drawn + 1} was not drawn within {QUIET_SECONDS} seconds.")
                continue
            heard_last = time.monotonic()
            match came["kind"]:
                case "sound":
                    self.sound, self.sound_rate = Path(sound.name), came["rate"]
                    sound.write(b64decode(came["data"]))
                case "colors":
                    self.matrix = MATRICES.get(came["matrix"], self.matrix)
                case "picture":
                    picture.write(b64decode(came["data"]))
                    drawn += 1
                    self._on_progress(drawn / self._frames)
                case "wrong":
                    _refuse_problems([Problem(where=each["id"], message=each["message"]) for each in came["wrong"]])
                case "failed":
                    raise _failed(came["said"])
                case "done":
                    if drawn != self._frames:
                        raise _failed(f"Only {drawn} of its {self._frames} frames were made.")
                    return


def _refuse_in_use(file: Path) -> None:
    if not file.exists():
        return
    try:
        # Windows refuses this too while another program has it open.
        files.rename(file, file)
    except PermissionError:
        raise VideoProductionError(
            f"{file} cannot be replaced, since another program has it open. Close it there, or call this export "
            "something else (--name).",
            "in-use",
        ) from None


def _landed(directory: Path, whole: Path, name: str, is_replacing: bool) -> Path:
    exports = directory / EXPORTS_FOLDER
    exports.mkdir(exist_ok=True)
    file = exports / f"{name}{SUFFIX}"
    with files.locked(data_directory(directory) / EXPORTS_FOLDER):
        if is_replacing:
            # One that was opened meanwhile stays, and this one is numbered rather than lost.
            with contextlib.suppress(PermissionError):
                files.replace(whole, file)
                return file
        file = exports / free_name(file.name, lambda each: (exports / each).exists())
        files.rename(whole, file)
    return file


def _checked_name(name: str, is_title: bool) -> str:
    """`name` without the extension, once it is known to be one a file can have. A title is made into one."""
    wanted = name.strip()
    if wanted.lower().endswith(SUFFIX):
        wanted = wanted[: -len(SUFFIX)]
    allowed = allowed_name(wanted)
    if allowed != wanted and not is_title:
        raise VideoProductionError(
            f"An export cannot be named {name!r} (--name). Leave out folders, a dot at the start or the end, and "
            '< > : " | ? *, such as "city tour".',
            "bad-name",
        )
    return allowed


def _at_rate(document: VideoDocument, fps: float | None) -> VideoDocument:
    if fps is None:
        return document
    if not 1 <= fps <= 240:
        raise _bad(f"There are no videos of {fps} frames a second (--fps). Use 1 to 240.")
    return document.model_copy(update={"fps": fps})


def _frames(document: VideoDocument, start: float, end: float | None) -> tuple[int, int]:
    """The first frame from `start` to `end`, and the one after the last."""
    length = length_of(document.sequences.get(document.main))
    if length == 0:
        raise VideoProductionError("There is nothing in the video yet. Put a clip in it first.", "empty-video")
    wanted = length if end is None else min(end, length)
    first, last = frame_at(start, document.fps), frame_at(wanted, document.fps)
    if start < 0 or last <= first:
        raise _bad(
            f"There is nothing from {start:g} to {wanted:g} seconds (--start, --end). The video is {length:g} seconds "
            "long. Start before it ends, and end after the start."
        )
    return first, last


def _size(document: VideoDocument, size: int | None) -> tuple[int, int]:
    """How large the file's picture is. H.264 has even sides."""
    canvas = document.canvas
    shorter, longer = sorted((canvas.width, canvas.height))
    if size is not None and size < LEAST_PIXELS:
        raise _bad(f"A video cannot be {size} pixels high (--size). Use {LEAST_PIXELS} or more, such as 1080.")
    scale = min((size or shorter) / shorter, MOST_PIXELS / longer)
    width, height = (max(2, math.floor(side * scale / 2 + 0.5) * 2) for side in (canvas.width, canvas.height))
    return width, height


def _refuse_problems(problems: list[Problem]) -> None:
    if not problems:
        return
    named = "\n".join(f"- {each.where}: {each.message}" for each in problems[:PROBLEMS_NAMED])
    more = len(problems) - PROBLEMS_NAMED
    raise VideoProblemsError(
        f"The video has something in it that cannot be exported. Fix it, and export again:\n{named}"
        + (f"\nand {more} more, which `video-production check-video` prints" if more > 0 else ""),
        "video-has-problems",
        problems,
    )


def _bad(message: str) -> VideoProductionError:
    return VideoProductionError(message, "bad-arguments")


def _failed(said: str) -> VideoProductionError:
    return VideoProductionError(f"The video could not be exported. {said}", "export-failed")
