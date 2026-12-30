"""Pictures of a video and of its files, for whoever cannot watch them: which frames, and on which sheets."""

from base64 import b64decode
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
import contextlib
import math
from pathlib import Path
import secrets
import shutil
import time

from video_production.capabilities.viewing import moments, sheets
from video_production.schemas import (
    Asset,
    Component,
    Problem,
    Video,
    VideoDocument,
    VideoPictures,
    VideoProductionError,
    ViewedFrame,
    ViewPicture,
)
from video_production.shared.documents import exact_rate, frame_at, length_of
from video_production.shared.drawing import DrawingPage, OpenPage, to_draw, video_url
from video_production.shared.store import cache_directory

VIEWS_FOLDER = "views"
# How long the pictures are kept. Whoever asked for them looks at them right away.
KEPT_SECONDS = 24 * 60 * 60
MOST_FRAMES = 96
QUIET_SECONDS = 60
LEAST_PIXELS = 16
# A picture of its own is as large as this on its shorter side, unless the frame is smaller.
SEPARATE_SIZE = 1080
# Frames of a file closer than this look the same side by side.
LEAST_INTERVAL = 0.5
# How many are taken of each of several files, at least.
OF_EACH = 3
READERS = 8


def view_video(
    video: Video,
    components: list[Component],
    assets: list[Asset],
    open_page: OpenPage,
    at: list[float] | None = None,
    start: float = 0,
    end: float | None = None,
    fps: float | None = None,
    clip: str | None = None,
    cuts: bool = False,
    size: int | None = None,
    separate: bool = False,
    own: str | None = None,
) -> VideoPictures:
    """Draw frames of `video` as it was read, on the page that `open_page` opens. `own` is the folder in its cache with its
    own components, when they are not those in its folder."""
    document = video.document
    frames = _frames(document, at, start, end, fps, clip, cuts)
    spans = moments.on_screen(document.sequences[document.main], document.fps)
    canvas = document.canvas
    layout = _layout(len(frames), canvas.width, canvas.height, size, separate)
    rate = exact_rate(document.fps)
    shown = [ViewedFrame(time=round(each / rate, 3), shows=moments.clips_at(spans, each)) for each in frames]
    folder = _new_folder(video.directory)
    with open_page() as (stage, page):
        url = video_url(stage, video.id)
        asked = to_draw(document, components, assets, layout.width, layout.height, folder.name)
        asked |= {"files": f"{url}/files", "frames": frames}
        if own is not None:
            asked["own"] = f"{url}/cache/{own}"
        drawing = DrawingPage(page, _failed)
        try:
            drawing.ask("drawFrames", asked, canvas, layout.width)
            files, wrong = _taken_in(drawing, len(frames), folder)
        finally:
            drawing.close()
    pictures = _pictures(files, shown, layout, folder, separate)
    return VideoPictures(
        pictures=pictures, problems=[*video.problems, *(Problem(where=where, message=said) for where, said in wrong)]
    )


def view_assets(
    directory: Path,
    assets: list[Asset],
    read_frame: Callable[[str, float, int], Path],
    at: list[float] | None = None,
    start: float = 0,
    end: float | None = None,
    fps: float | None = None,
    size: int | None = None,
    separate: bool = False,
) -> VideoPictures:
    """Take frames of `assets`, files of the video in `directory`, with `read_frame`, which is given a path, a second, and
    how many pixels high the picture is to be."""
    for asset in assets:
        if not asset.width or not asset.height:
            raise VideoProductionError(
                f"{asset.path} has no picture that could be read. `video-production list-assets` has what it holds. To see "
                "one that only a browser draws, such as an SVG, put it in the video and use view-video.",
                "no-picture",
            )
    each = max(OF_EACH, sheets.MOST_TILES // len(assets))
    wanted = [(asset, time) for asset in assets for time in _times(asset, at, start, end, fps, each)]
    _refuse_too_many(len(wanted))
    # As the widest and the highest of them need it, so each fits in a place of the same size.
    width, height = max(asset.width or 1 for asset in assets), max(asset.height or 1 for asset in assets)
    layout = _layout(len(wanted), width, height, size, separate)
    folder = _new_folder(directory)

    def taken(one: tuple[Asset, float]) -> Path:
        asset, moment = one
        return read_frame(asset.path, moment, layout.height)

    with ThreadPoolExecutor(READERS) as pool:
        files = list(pool.map(taken, wanted))
    shown = [
        ViewedFrame(time=None if asset.kind == "image" else round(moment, 3), shows=[asset.path])
        for asset, moment in wanted
    ]
    return VideoPictures(pictures=_pictures(files, shown, layout, folder, separate))


def _frames(
    document: VideoDocument,
    at: list[float] | None,
    start: float,
    end: float | None,
    fps: float | None,
    clip: str | None,
    cuts: bool,
) -> list[int]:
    """The frames to draw, in order."""
    sequence = document.sequences.get(document.main)
    length = length_of(sequence)
    if sequence is None or length == 0:
        raise VideoProductionError("There is nothing in the video yet. Put a clip in it first.", "empty-video")
    rate, last = document.fps, frame_at(length, document.fps) - 1
    if at:
        beyond = next((each for each in at if not 0 <= each <= length), None)
        if beyond is not None:
            raise _bad(f"There is nothing at {beyond:g} seconds (--at). The video is {length:g} seconds long.")
        frames = sorted({min(frame_at(each, rate), last) for each in at})
        _refuse_too_many(len(frames))
        return frames
    spans = moments.on_screen(sequence, rate)
    if clip is not None:
        span = next((each for each in spans if each.clip == clip), None)
        if span is None:
            known = ", ".join(each.clip for each in spans) or "none"
            raise _bad(f"There is no clip {clip!r} on screen (--clip). Those with a picture: {known}.")
        first, stop = span.start, span.end
    else:
        first, stop = frame_at(start, rate), min(last + 1, last + 1 if end is None else frame_at(end, rate))
        if start < 0 or stop <= first:
            raise _bad(
                f"There is nothing from {start:g} to {length if end is None else end:g} seconds (--from, --to). The video "
                f"is {length:g} seconds long."
            )
    if fps is not None:
        frames = _at_rate(first, stop, fps, exact_rate(rate))
    elif cuts:
        frames = moments.beside_cuts(spans, first, stop)
        if not frames:
            raise _bad("There is no cut there (--cuts): no clip starts or ends in between.")
    elif clip is not None:
        frames = moments.spread(first, stop)
    else:
        frames = moments.sampled(spans, first, stop, rate, sheets.MOST_TILES)
    _refuse_too_many(len(frames))
    return frames


def _at_rate(first: int, stop: int, fps: float, rate: float) -> list[int]:
    if fps <= 0:
        raise _bad(f"There are no {fps:g} frames a second to look at (--fps). Use more than 0, such as 6.")
    step = max(1.0, rate / fps)
    return [first + math.floor(index * step) for index in range(math.ceil((stop - first) / step))]


def _times(
    asset: Asset, at: list[float] | None, start: float, end: float | None, fps: float | None, most: int
) -> list[float]:
    """The seconds of a file to take a frame at; its start for a picture."""
    if asset.kind == "image" or not asset.duration:
        return [0]
    length = asset.duration
    if at:
        beyond = next((each for each in at if not 0 <= each <= length), None)
        if beyond is not None:
            raise _bad(f"There is nothing at {beyond:g} seconds (--at). {asset.path} is {length:g} seconds long.")
        return sorted(set(at))
    stop = length if end is None else min(end, length)
    if start < 0 or stop <= start:
        raise _bad(
            f"There is nothing from {start:g} to {stop:g} seconds (--from, --to). {asset.path} is {length:g} seconds long."
        )
    if fps is not None:
        if fps <= 0:
            raise _bad(f"There are no {fps:g} frames a second to look at (--fps). Use more than 0, such as 6.")
        return [start + index / fps for index in range(math.ceil((stop - start) * fps))]
    count = max(1, min(most, math.ceil((stop - start) / LEAST_INTERVAL)))
    # In the middle of each part, since a file often starts and ends on something that is not what it shows.
    return [start + (stop - start) * (index + 0.5) / count for index in range(count)]


def _layout(count: int, width: int, height: int, size: int | None, separate: bool) -> sheets.Layout:
    if size is not None and size < LEAST_PIXELS:
        raise _bad(f"A frame cannot be {size} pixels high (--size). Use {LEAST_PIXELS} or more, such as 720.")
    if separate and size is None:
        size = min(SEPARATE_SIZE, width, height)
    return sheets.layout_for(count, width, height, size)


def _taken_in(drawing: DrawingPage, count: int, folder: Path) -> tuple[list[Path], list[tuple[str, str]]]:
    """The file of each frame the page draws, and what it could not draw as it should be, by the clip it is in."""
    files: list[Path] = []
    while True:
        came = drawing.said(QUIET_SECONDS)
        if came is None:
            raise _failed(f"Frame {len(files) + 1} was not drawn within {QUIET_SECONDS} seconds.")
        match came["kind"]:
            case "frame":
                files.append(folder / f"frame-{len(files) + 1}.png")
                files[-1].write_bytes(b64decode(came["data"]))
            case "failed":
                raise _failed(came["said"])
            case "done":
                if len(files) != count:
                    raise _failed(f"Only {len(files)} of its {count} frames were drawn.")
                return files, [(each["id"], each["message"]) for each in came["wrong"]]


def _pictures(
    files: list[Path], shown: list[ViewedFrame], layout: sheets.Layout, folder: Path, separate: bool
) -> list[ViewPicture]:
    if separate:
        return [ViewPicture(file=file, frames=[frame]) for file, frame in zip(files, shown, strict=True)]
    labels = [("" if each.time is None else f"{each.time:g} s", ", ".join(each.shows)) for each in shown]
    each = layout.columns * layout.rows
    written = sheets.write_sheets(files, labels, layout, folder)
    for file in files:
        if file.is_relative_to(folder):
            file.unlink()
    return [
        ViewPicture(file=file, frames=shown[index * each : (index + 1) * each]) for index, file in enumerate(written)
    ]


def _new_folder(directory: Path) -> Path:
    """A folder for the pictures of one look, once those of long ago are gone."""
    views = cache_directory(directory) / VIEWS_FOLDER
    views.mkdir(exist_ok=True)
    for old in views.iterdir():
        # One that another look is just taking away is gone as well.
        with contextlib.suppress(OSError):
            if time.time() - old.stat().st_mtime > KEPT_SECONDS:
                shutil.rmtree(old, ignore_errors=True)
    folder = views / secrets.token_hex(4)
    folder.mkdir()
    return folder


def _refuse_too_many(count: int) -> None:
    if count > MOST_FRAMES:
        raise _bad(
            f"That is {count} frames, and at most {MOST_FRAMES} are drawn at once. Look at a shorter part (--from, --to), "
            "or at fewer frames a second (--fps)."
        )


def _bad(message: str) -> VideoProductionError:
    return VideoProductionError(message, "bad-arguments")


def _failed(said: str) -> VideoProductionError:
    return VideoProductionError(f"The video could not be drawn. {said}", "view-failed")
