"""ffmpeg, which comes with the tool in the imageio-ffmpeg package. Everything the tool reads out of a media file goes
through it."""

from array import array
from collections.abc import Callable, Iterator
import contextlib
from fractions import Fraction
import math
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading

import imageio_ffmpeg
from pydantic import BaseModel

from video_production.schemas import VideoProductionError

# How much decoded sound is read from ffmpeg at a time, a whole number of samples.
BLOCK_BYTES = 1024 * 1024
# On Windows ffmpeg would open a console window when the app runs without one.
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
# Longer than reading what a file holds takes, even from a slow disk.
PROBE_SECONDS = 30
# From this far apart on, a filmstrip's frames are those that stand alone, which most videos have at least this often.
SPARSE_SECONDS = 2.0
# How many of them run at once, so asking for the pictures of a whole folder leaves the computer usable.
AT_ONCE = max(2, min(8, (os.cpu_count() or 4) // 2))

# Only a stream's own line starts with these spaces. What a file says of itself is indented further.
STREAM = re.compile(r"^  Stream #\d+:\d+.*?: (Video|Audio): (.*)$", re.MULTILINE)
DURATION = re.compile(r"^  Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", re.MULTILINE)
PLAYED = re.compile(r"time=(\d+):(\d+):(\d+(?:\.\d+)?)")
SIZE = re.compile(r"[, ](\d{2,5})x(\d{2,5})[, \[]")
PIXEL_SHAPE = re.compile(r"SAR (\d+):(\d+)")
RATE = re.compile(r"([\d.]+) fps")
TURNED = re.compile(r"rotation of (-?[\d.]+) degrees")
SHRUNK = re.compile(rb"out_time_us=(\d+)")

_running = threading.BoundedSemaphore(AT_ONCE)


class Probe(BaseModel):
    """What a media file holds. All of it is None for a file ffmpeg cannot read."""

    duration: float | None = None
    width: int | None = None
    height: int | None = None
    fps: float | None = None
    has_audio: bool = False


def probe(path: Path, still: bool = False) -> Probe:
    """What the file at `path` holds, with the size its picture is shown at: turned as a phone says it was held. A
    `still` one is a picture, which has no duration."""
    # With no output to write ffmpeg says what it found and fails, which is the only way to ask it without ffprobe. A
    # photo is turned only once it is decoded, so for one the output's own line, the last, has the size.
    said = _said(["-i", str(path), *(["-frames:v", "1", "-f", "null", "-"] if still else [])])
    streams = list(STREAM.finditer(said))[-1 if still else 0 :]
    found = Probe(has_audio=any(each[1] == "Audio" for each in streams))
    # The cover of an album is a picture kept with the sound, and not what the file shows.
    picture = next((each for each in streams if each[1] == "Video" and "(attached pic)" not in each[2]), None)
    if picture is not None:
        after = next((each.start() for each in streams if each.start() > picture.start()), len(said))
        found.width, found.height = _shown_size(picture[2], TURNED.search(said, picture.start(), after))
    if still or not streams:
        return found
    if picture is not None and (rate := RATE.search(picture[2])) is not None:
        found.fps = float(rate[1])
    found.duration = _seconds(DURATION.search(said))
    if found.duration is None:
        # A recording made by a browser does not say how long it is. Going through it without decoding tells.
        found.duration = _seconds(PLAYED.search(_said(["-i", str(path), "-map", "0", "-c", "copy", "-f", "null", "-"])))
    return found


def write_picture(path: Path, output: Path, height: int, at: float | None) -> None:
    """Write the frame of `path` at `at` seconds, or the picture it is when None, to `output`, `height` pixels high."""
    # Seeking before `-i` jumps to the frame instead of decoding everything before it.
    before = [] if at is None else ["-ss", f"{at:.3f}"]
    scale = f"scale=w=trunc(oh*dar/2)*2:h={height},setsar=1"
    if output.suffix == ".png":
        # A picture with a palette keeps what can be seen through in it, which scaling would otherwise drop.
        scale = f"format=rgba,{scale}"
    _write(path, output, ["-an", "-frames:v", "1", "-vf", scale, "-q:v", "4", "-update", "1"], before)


def write_filmstrip(path: Path, output: Path, count: int, interval: float, width: int, height: int) -> None:
    """Write `count` frames of the video at `path`, `interval` seconds apart from its start, side by side to `output`."""
    # `round=up` has each place show the last frame at or before its moment. The last frame is held, since a video can
    # end a little before it says, and the places after it would be black.
    places = f"fps=fps=1/{interval:.6f}:start_time=0:round=up"
    tiles = f"scale={width}:{height},setsar=1,tpad=stop_mode=clone:stop=-1,{places},tile={count}x1"
    # Decoding only the frames that stand alone is many times faster, and with this much between two places the nearest
    # of them is close enough.
    before = ["-skip_frame", "nokey"] if interval >= SPARSE_SECONDS else ["-skip_frame", "noref"]
    _write(path, output, ["-an", "-frames:v", "1", "-vf", tiles, "-q:v", "5", "-update", "1"], before)


def samples(path: Path, rate: int) -> Iterator[array]:
    """The sound of `path` decoded to one channel of 16-bit samples at `rate`, a block at a time, so a long file does
    not have to fit in memory. Sound that starts after the picture has silence before it."""
    how = ["-vn", "-af", _from(0), "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"]
    command = _command(["-v", "error", "-i", str(path), *how])
    with (
        _running,
        tempfile.TemporaryFile() as errors,
        subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=errors, creationflags=NO_WINDOW
        ) as process,
    ):
        assert process.stdout is not None
        while block := process.stdout.read(BLOCK_BYTES):
            yield array("h", block[: len(block) // 2 * 2])
        if process.wait() != 0:
            errors.seek(0)
            raise _unreadable(path, errors.read())


def sound(path: Path, start: float, length: float, speed: float = 1) -> bytes:
    """`length` seconds of the sound of `path` from its second `start` on, as a WAV of the channels and rate it has. At
    another `speed` it lasts shorter or longer, and keeps its pitch."""
    filters = [_from(0)]
    if speed != 1:
        # The filter goes no slower than this at once.
        halves = max(0, math.ceil(-math.log2(speed)) - 1)
        filters += [*["atempo=0.5"] * halves, f"atempo={speed * 2**halves:.9f}"]
    how = ["-vn", "-af", ",".join(filters), "-t", f"{length / speed:.6f}", "-c:a", "pcm_s16le"]
    with tempfile.TemporaryDirectory() as folder:
        # A file, since the size at the start of a WAV is written last, which a pipe cannot go back to.
        output = Path(folder) / "sound.wav"
        _write(path, output, how, ["-ss", f"{start:.6f}"])
        return output.read_bytes()


def write_recording(
    picture: Path, sound: Path | None, output: Path, sound_starts: float, fps: int, seconds: float | None = None
) -> None:
    """Write the `picture` of a recording as it is, without encoding it again, with its `sound` to the MP4 `output`, at
    most `seconds` of it. The picture starts `sound_starts` seconds into the sound, or before it when that is less than
    0."""
    # Its times are in whole milliseconds, which a frame at most rates is not. Each goes back on its frame.
    unit = 1000
    exact = ":".join(
        [
            f"setts=time_base=1/{fps * unit}",
            "prescale=1",
            *(f"{which}=round({which.upper()}/{unit})*{unit}" for which in ("pts", "dts")),
        ]
    )
    how = ["-map", "0:v", "-c:v", "copy", "-bsf:v", exact, "-movflags", "+faststart"]
    if sound is not None:
        placed = f"{_from(sound_starts)},apad"
        # As AAC, since many players have no sound for an MP4 with a lossless kind in it.
        how = ["-i", str(sound), *how, "-map", "1:a", "-af", placed, "-c:a", "aac", "-b:a", "320k", "-shortest"]
    if seconds is not None:
        # A little less, since it goes by the times as they are before, which would let in one frame more.
        how += ["-t", f"{round(seconds * fps) / fps - 1 / unit:.6f}"]
    _write(picture, output, how, [])


def write_terminal(path: Path, output: Path, speed: float) -> None:
    """Write the video of a terminal at `path`, which VHS made, to the MP4 `output`, `speed` times as fast and with every
    frame, without encoding it again."""
    # VHS does not say which colors it has. A player takes a large picture without them for one in `bt709`, which these
    # are not, and shows them wrong.
    colors = "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=6"
    faster = f"setts=ts=TS/{speed:.9f}:duration=DURATION/{speed:.9f}"
    _write(path, output, ["-map", "0:v", "-c", "copy", "-bsf:v", f"{faster},{colors}"], [])


def write_export(picture: Path, sound: Path | None, output: Path, rate: Fraction, sound_rate: int, matrix: int) -> None:
    """Write an exported video to the MP4 `output`: its `picture`, H.264 as it came out of the encoder, at `rate` frames a
    second, and its `sound`, 32-bit floats in stereo. `matrix` is how its colors were turned into what it has, by H.264's
    number for it."""
    timed = f"setts=time_base={rate.denominator}/{rate.numerator}:prescale=1:pts=N:dts=N:duration=1"
    colors = f"video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients={matrix}"
    how = ["-map", "0:v", "-c:v", "copy", "-bsf:v", f"h264_metadata={colors},{timed}"]
    # Written beside the pictures as well, from what is said here.
    how += ["-color_range", "tv", "-color_primaries", "1", "-color_trc", "1", "-colorspace", str(matrix)]
    how += ["-movflags", "+faststart"]
    if sound is not None:
        kind = ["-f", "f32le", "-ar", str(sound_rate), "-ac", "2"]
        how = [*kind, "-i", str(sound), *how, "-map", "1:a", "-c:a", "aac", "-b:a", "320k"]
    _write(picture, output, how, ["-f", "h264", "-framerate", str(rate)])


def shrink_recording(path: Path, output: Path, crf: int, fps: int, go_on: Callable[[float], bool]) -> bool:
    """Write the MP4 at `path` to `output` again in fewer bytes, with the picture at x264's quality `crf` and the sound as
    it is. `go_on` is told how many seconds are done, again and again, and ends it by returning False. Returns whether it
    got to the end."""
    # `fast` is as good at this as the slower ones, and `veryfast` loses more than it saves in time. A frame that stands
    # alone every second is where a player can jump to.
    how = ["-map", "0", "-c", "copy", "-c:v", "libx264", "-preset", "fast", "-crf", str(crf), "-g", str(fps)]
    told = ["-nostats", "-progress", "pipe:1", "-stats_period", "0.2"]
    command = _command(["-v", "error", *told, "-i", str(path), *how, "-movflags", "+faststart", "-y", str(output)])
    with (
        tempfile.TemporaryFile() as errors,
        # It takes all of the processor it can get, so whatever else runs goes first.
        subprocess.Popen(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=errors,
            creationflags=NO_WINDOW | getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0),
        ) as process,
    ):
        assert process.stdout is not None
        for line in process.stdout:
            done = SHRUNK.match(line)
            if done is not None and not go_on(int(done[1]) / 1_000_000):
                process.kill()
                return False
        if process.wait() != 0:
            errors.seek(0)
            raise _unreadable(path, errors.read())
    return True


def write_recorded_sound(sound: Path, output: Path, starts: float, seconds: float | None = None) -> None:
    """Write the `sound` of a recording to the FLAC `output`, from `starts` seconds into it on, or with silence before
    it when that is less than 0, and `seconds` long unless that is None."""
    lasting = [] if seconds is None else ["-t", f"{seconds:.6f}"]
    # In pieces of one size, since a FLAC cannot be started with the few samples the first can have left.
    placed = f"{_from(starts)}{'' if seconds is None else ',apad'},asetnsamples=n=4096:p=0"
    # In 24 bits, so a voice that was quiet can be turned up.
    how = ["-af", placed, "-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24", *lasting]
    _write(sound, output, how, [])


def _from(starts: float) -> str:
    """The filter that has a recorded sound start `starts` seconds into it. Its samples are put where their times say,
    so a gap in them stays one instead of moving what comes after it."""
    return f"asetpts=PTS-({starts:.6f})/TB,aresample=async=1:min_hard_comp=0.05:first_pts=0"


def _shown_size(line: str, turned: re.Match[str] | None) -> tuple[int | None, int | None]:
    """The size a stream's picture is shown at, from what ffmpeg says of it: with pixels that are not square made so, and
    on its side when it is `turned` by a quarter."""
    size, pixel = SIZE.search(line), PIXEL_SHAPE.search(line)
    if size is None:
        return None, None
    width, height = int(size[1]), int(size[2])
    if pixel is not None and int(pixel[1]) and int(pixel[2]):
        width = round(width * int(pixel[1]) / int(pixel[2]))
    sideways = turned is not None and round(float(turned[1]) / 90) % 2 == 1
    return (height, width) if sideways else (width, height)


def _seconds(found: re.Match[str] | None) -> float | None:
    return None if found is None else round(int(found[1]) * 3600 + int(found[2]) * 60 + float(found[3]), 6)


def _write(path: Path, output: Path, how: list[str], before: list[str]) -> None:
    # Written aside, so a reader never gets half a file.
    partial = output.with_name(f".{output.stem}.{threading.get_ident()}{output.suffix}")
    try:
        with _running:
            done = subprocess.run(
                _command(["-v", "error", *before, "-i", str(path), *how, "-y", str(partial)]),
                stdin=subprocess.DEVNULL,
                capture_output=True,
                check=False,
                creationflags=NO_WINDOW,
            )
        if done.returncode != 0 or not partial.is_file() or partial.stat().st_size == 0:
            raise _unreadable(path, done.stderr)
        partial.replace(output)
    finally:
        with contextlib.suppress(OSError):
            partial.unlink(missing_ok=True)


def _said(arguments: list[str]) -> str:
    try:
        with _running:
            done = subprocess.run(
                _command(arguments),
                stdin=subprocess.DEVNULL,
                capture_output=True,
                check=False,
                timeout=PROBE_SECONDS,
                creationflags=NO_WINDOW,
            )
    except subprocess.TimeoutExpired:
        return ""
    return done.stderr.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")


def _command(arguments: list[str]) -> list[str]:
    return [imageio_ffmpeg.get_ffmpeg_exe(), "-hide_banner", "-nostdin", *arguments]


def _unreadable(path: Path, errors: bytes) -> VideoProductionError:
    lines = errors.decode("utf-8", errors="replace").strip().splitlines()
    return VideoProductionError(
        f"{path} could not be read: {lines[-1] if lines else 'nothing in it can be decoded'}. Check that it plays in "
        "another program, and export it again from where it was made if it does not.",
        "unreadable-media",
    )
