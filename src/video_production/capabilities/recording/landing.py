"""Where a recording ends up: made into files that are ready to edit and to share, in the video's assets."""

from collections.abc import Callable
import contextlib
from pathlib import Path
import secrets
import shutil
from typing import NamedTuple

from video_production.schemas import RecordedFile, RecordedFiles, RecordedKind, RecordingQuality, VideoProductionError
from video_production.shared import ffmpeg
from video_production.shared.files import locked, rename
from video_production.shared.names import free_name
from video_production.shared.store import ASSETS_FOLDER, cache_directory, data_directory

FOLDER = "recordings"
NAME = "recording"
SUFFIX = ".mp4"
# Lossless, and smaller than a WAV.
SOUND_SUFFIX = ".flac"
# x264's quality for a recording that is made smaller. By VMAF, a detailed 4K game that was recorded at `high`, which
# scores 98, scores 97.2, 96.5, and 94.2 after it, at 45, 29, and 14 percent of the size.
SHRUNK_CRF: dict[RecordingQuality, int] = {"highest": 14, "high": 17, "smaller": 22}


class Part(NamedTuple):
    """One of the things recorded, as it was written while the recording went on."""

    kind: RecordedKind
    label: str
    # None for a microphone.
    picture: Path | None = None
    sound: Path | None = None
    # Where in `sound` the recording starts, which is with its first picture.
    sound_starts: float = 0
    # How long to make it, which everything that was recorded to the end is; None for as long as it is.
    seconds: float | None = None
    repeats_sound: bool = False
    ended_by: str | None = None

    @property
    def suffix(self) -> str:
        return SOUND_SUFFIX if self.picture is None else SUFFIX


def parts_directory(directory: Path) -> Path:
    """A folder for what a recording writes as it goes on, which is not there yet. The cache is out of the way of the
    video's files, and a project does not commit it."""
    return cache_directory(directory) / f"{NAME}-{secrets.token_hex(6)}"


class Shrinking(NamedTuple):
    """Making the files of a recording smaller."""

    quality: RecordingQuality
    # Told how much is done, from 0 to 1, and returns whether to go on. The files stay as they were recorded if not.
    go_on: Callable[[float], bool]


def land(
    directory: Path, written: Path, parts: list[Part], name: str, fps: int, shrinking: Shrinking | None = None
) -> RecordedFiles:
    """Put a recording in the assets of the video in `directory`: one part as the file `name`, and several in a folder of
    that name, each called by its label. When it is taken, the next free one like it is used. The folder `written`, which
    has the parts, goes once all of them are there, and stays when one cannot be made."""
    recordings = directory / ASSETS_FOLDER / FOLDER
    # Hidden, so a listing never has a file that is still being written.
    partial = recordings / f".{secrets.token_hex(6)}"
    made = [partial / f"{part.label}{part.suffix}" for part in parts]
    try:
        partial.mkdir(parents=True)
        for part, file in zip(parts, made, strict=True):
            if part.picture is not None:
                ffmpeg.write_recording(part.picture, part.sound, file, part.sound_starts, fps, part.seconds)
            elif part.sound is not None:
                ffmpeg.write_recorded_sound(part.sound, file, part.sound_starts, part.seconds)
        lengths = [ffmpeg.probe(file).duration or 0 for file in made]
        if shrinking is not None:
            pictures = {file: length for file, length, part in zip(made, lengths, parts, strict=True) if part.picture}
            _shrink(pictures, fps, shrinking)
        with locked(data_directory(directory) / ASSETS_FOLDER):
            if len(parts) == 1:
                [file] = made
                free = free_name(f"{name}{file.suffix}", lambda each: (recordings / each).exists())
                files = [recordings / free]
                rename(file, files[0])
            else:
                folder = recordings / free_name(name, lambda each: (recordings / each).exists())
                files = [folder / file.name for file in made]
                rename(partial, folder)
    except (OSError, VideoProductionError) as error:
        raise VideoProductionError(
            f"The recording could not be put in {recordings}: {error} What was recorded is still in {written}. Check "
            "that the disk has room, then bring it in from there with `video-production import-assets`.",
            "recording-not-saved",
        ) from None
    finally:
        # Gone already when it became the recording's own folder.
        shutil.rmtree(partial, ignore_errors=True)
    shutil.rmtree(written, ignore_errors=True)
    return RecordedFiles(
        files=[
            RecordedFile(
                path=file.relative_to(directory).as_posix(),
                kind=part.kind,
                duration=seconds,
                repeats_sound=part.repeats_sound,
                ended_by=part.ended_by,
            )
            for part, file, seconds in zip(parts, files, lengths, strict=True)
        ],
        duration=max(lengths),
    )


def _shrink(files: dict[Path, float], fps: int, shrinking: Shrinking) -> None:
    """Make each of `files`, which are as long as it says, smaller. One it cannot be done to, or that would not get
    smaller, stays as it is."""
    before, whole = 0.0, sum(files.values()) or 1
    for file, seconds in files.items():
        # Hidden, which no other file of the recording is.
        smaller = file.with_name(f".{file.name}")

        def go_on(done: float, before: float = before) -> bool:
            return shrinking.go_on(min(1.0, (before + done) / whole))

        with contextlib.suppress(OSError, VideoProductionError):
            if not go_on(0) or not ffmpeg.shrink_recording(file, smaller, SHRUNK_CRF[shrinking.quality], fps, go_on):
                break
            if smaller.stat().st_size < file.stat().st_size:
                smaller.replace(file)
        before += seconds
    for file in files:
        # A folder of several becomes the recording's own, so nothing else can be left in it.
        file.with_name(f".{file.name}").unlink(missing_ok=True)
