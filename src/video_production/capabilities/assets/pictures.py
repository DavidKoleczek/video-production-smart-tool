"""What a timeline and a list draw of a video's files: strips of frames, single frames, and how loud each file is over
time. Each is made once, and kept in the video's cache until its file changes."""

from array import array
from collections.abc import Callable
import contextlib
import hashlib
import json
import math
from pathlib import Path
import threading

from video_production.capabilities.assets.assets import asset, asset_named
from video_production.schemas import Asset, Filmstrip, Peaks, VideoProductionError
from video_production.shared import ffmpeg
from video_production.shared.files import read_atomically, write_atomically
from video_production.shared.store import cache_directory, video_directory

# Twice the height a clip shows its frames at, for screens that draw two pixels for one.
TILE_HEIGHT = 72
# Wider pictures than this are more than some graphics cards take.
STRIP_WIDTH = 16_000
# Frames closer than this look the same side by side.
LEAST_INTERVAL = 0.5
THUMBNAIL_HEIGHTS = (16, 2160)
# How far before a file's end its last frame is looked for, since a video can end a little before it says.
LAST_FRAME_SECONDS = 0.1
# Pictures in these can be seen through, which a JPEG cannot.
SEEN_THROUGH = (".png", ".apng", ".webp", ".gif", ".avif")

PEAK_RATE = 100
# A long file has fewer of them a second, so what an app reads stays small.
MOST_PEAKS = 60_000
SAMPLE_RATE = 16_000
FULL_SCALE = 32_768

# One of them is held while a file is made, so two requests for the same one make it once.
_making = [threading.Lock() for _ in range(64)]


def read_filmstrip(video: str, path: str, workspace: Path | None = None) -> Filmstrip:
    """Frames of a video or a picture among the video's files, side by side in one picture in the cache."""
    directory = video_directory(video, workspace)
    file = asset(asset_named(path, directory), directory)
    if not file.width or not file.height or file.kind not in ("video", "image"):
        raise VideoProductionError(
            f"{file.path} has no picture that could be read, so it has no filmstrip.", "no-picture"
        )
    tile_width = min(STRIP_WIDTH, max(2, round(TILE_HEIGHT * file.width / file.height / 2) * 2))
    if file.kind == "image" or not file.duration:
        count, interval = 1, 1.0
    else:
        interval = max(LEAST_INTERVAL, file.duration / (STRIP_WIDTH // tile_width))
        # Six decimals, or a duration that divides evenly would come out one frame longer.
        interval = round(interval, 6)
        count = max(1, min(STRIP_WIDTH // tile_width, math.ceil(round(file.duration / interval, 3))))
    strip = _kept(
        directory,
        "strip",
        file,
        f"{count}-{interval}-{tile_width}",
        ".jpg",
        lambda source, output: ffmpeg.write_filmstrip(source, output, count, interval, tile_width, TILE_HEIGHT),
    )
    return Filmstrip(file=strip.name, count=count, interval=interval, tile_width=tile_width, tile_height=TILE_HEIGHT)


def read_thumbnail(
    video: str,
    path: str,
    at: float = 0,
    height: int = TILE_HEIGHT,
    workspace: Path | None = None,
    anywhere: bool = False,
) -> Path:
    """One frame of a video among the video's files, or a picture, `height` pixels high, as a file in the cache. With
    `anywhere` it can also be a file outside its assets, by its whole path."""
    directory = video_directory(video, workspace)
    file = asset(asset_named(path, directory, anywhere=anywhere), directory)
    if file.kind == "image" and file.width is None:
        # Only a browser draws it, as it does an SVG, at any size.
        return directory / file.path
    if file.width is None:
        raise VideoProductionError(f"{file.path} has no picture that could be read.", "no-picture")
    least, most = THUMBNAIL_HEIGHTS
    # Never larger than it is, and even, which some formats need.
    height = max(least, min(most, height, file.height or most)) // 2 * 2
    last = max(0.0, (file.duration or 0.0) - LAST_FRAME_SECONDS)
    moment = None if file.kind == "image" else round(max(0.0, min(at, last)), 3)
    suffix = ".png" if Path(file.path).suffix.lower() in SEEN_THROUGH else ".jpg"
    return _kept(
        directory,
        "thumb",
        file,
        f"{moment}-{height}{suffix}",
        suffix,
        lambda source, output: ffmpeg.write_picture(source, output, height, moment),
    )


def read_peaks(video: str, path: str, workspace: Path | None = None) -> Peaks:
    """How loud a file with sound among the video's files is over time."""
    directory = video_directory(video, workspace)
    file = asset(asset_named(path, directory), directory)
    if not file.has_audio:
        raise VideoProductionError(f"{file.path} has no sound that could be read.", "no-sound")
    step = max(SAMPLE_RATE // PEAK_RATE, math.ceil((file.duration or 0) * SAMPLE_RATE / MOST_PEAKS))

    def write(source: Path, output: Path) -> None:
        peaks = Peaks(rate=SAMPLE_RATE / step, peaks=_loudest(source, step))
        write_atomically(output, json.dumps(peaks.model_dump(), separators=(",", ":")))

    return Peaks.model_validate_json(
        read_atomically(_kept(directory, "peaks", file, f"{step}-{SAMPLE_RATE}", ".json", write))
    )


def read_sound(
    video: str, path: str, start: float, length: float, workspace: Path | None = None, speed: float = 1
) -> bytes:
    """A piece of the sound of a file among the video's files, `length` seconds from its second `start` on, played at
    `speed`, as a WAV."""
    directory = video_directory(video, workspace)
    file = asset(asset_named(path, directory), directory)
    if not file.has_audio:
        raise VideoProductionError(f"{file.path} has no sound that could be read.", "no-sound")
    return ffmpeg.sound(directory / file.path, start, length, speed)


def _loudest(path: Path, step: int) -> list[float]:
    """The loudest sample of every `step` samples of the sound at `path`, from 0 to 1."""
    peaks: list[float] = []
    rest = array("h")
    for block in ffmpeg.samples(path, SAMPLE_RATE):
        # A block can end partway through a step, so what is left over goes at the start of the next block.
        rest.extend(block)
        whole = len(rest) - len(rest) % step
        peaks.extend(_peak(rest[start : start + step]) for start in range(0, whole, step))
        rest = rest[whole:]
    if rest:
        peaks.append(_peak(rest))
    return peaks


def _peak(samples: array) -> float:
    # Three places is finer than a waveform is drawn, and keeps the JSON short.
    return round(max(max(samples), -min(samples)) / FULL_SCALE, 3)


def _kept(directory: Path, kind: str, file: Asset, how: str, suffix: str, make: Callable[[Path, Path], None]) -> Path:
    """What `make` writes from the file, kept in the cache under a name of its own for the file as it is now. What was
    made from the file before it changed is cleared."""
    cache = cache_directory(directory)
    of_file = f"{kind}-{_short(file.path)}-"
    as_it_is = f"{of_file}{_short(f'{file.size_bytes} {file.modified}')}-"
    path = cache / f"{as_it_is}{_short(how)}{suffix}"
    with _making[hash(path.name) % len(_making)]:
        if not path.is_file():
            make(directory / file.path, path)
            for old in cache.glob(f"{of_file}*"):
                if not old.name.startswith(as_it_is):
                    with contextlib.suppress(OSError):
                        old.unlink()
    return path


def _short(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]
