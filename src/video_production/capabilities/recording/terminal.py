"""Record a terminal while it does what a script, called a tape, says, with VHS: https://github.com/charmbracelet/vhs."""

from collections.abc import Callable
import os
from pathlib import Path
import re
import tempfile

from video_production.capabilities.recording.landing import SUFFIX, Part, land, parts_directory
from video_production.capabilities.recording.recording import checked_name
from video_production.schemas import RecordedFiles, ToolRun, VideoProductionError
from video_production.shared import ffmpeg
from video_production.shared.store import video_directory

FPS = 60
# VHS captures at the rate a tape sets, but makes a video of this many frames a second and drops the rest. It has ffmpeg
# set the times of the frames last, which loses their rate, and this is what ffmpeg then goes by.
MADE_FPS = 25
FRAMERATE = re.compile(r"^[ \t]*Set[ \t]+Framerate[ \t]+([1-9]\d*)", re.MULTILINE)
PLAYBACK_SPEED = re.compile(r"^[ \t]*Set[ \t]+PlaybackSpeed[ \t]+(\d*\.?\d+)", re.MULTILINE)
SOURCE = re.compile(r"""^[ \t]*Source[ \t]+["'`]?([^"'`\n]+\.tape)["'`]?[ \t]*$""", re.MULTILINE)
# What VHS says of a shell it does not find. It goes on without one, and succeeds.
NO_SHELL = "recording an empty terminal"
# Where programs on Windows keep temporary files.
TEMPORARY = ("TMP", "TEMP")


def record_terminal(
    video: str,
    tape: Path,
    run_vhs: Callable[[list[str], dict[str, str]], ToolRun],
    name: str | None = None,
    workspace: Path | None = None,
) -> RecordedFiles:
    """Do what `tape` says in a terminal, and put a video of it in the assets of `video`. `run_vhs` runs VHS with
    arguments, and with what it is given on top of the environment."""
    called = checked_name(tape.stem if name is None else name)
    directory = video_directory(video, workspace)
    script = SOURCE.sub(_sourced, _read(tape))
    script, fps = _without(FRAMERATE, script, FPS)
    script, speed = _without(PLAYBACK_SPEED, script, 1)
    # Slowed down until every frame captured is one of those VHS keeps. Making the video from its single frames instead
    # would lose the margin, the window bar, and the round corners, which it draws only in a video.
    slowed = f"Set Framerate {fps:.0f} Set PlaybackSpeed {speed * MADE_FPS / fps:.9f} "
    # VHS writes about 10 MB a second here at 1080p, and never deletes all of it by itself. What runs in the terminal
    # keeps the folder it would have otherwise.
    kept = "".join(f'\nEnv {each} "{os.environ[each]}"' for each in TEMPORARY if each in os.environ)
    with tempfile.TemporaryDirectory(prefix="video-production-", ignore_cleanup_errors=True) as folder:
        copy, made = Path(folder, "script.tape"), Path(folder, f"made{SUFFIX}")
        copy.write_text(f"{slowed}{script}{kept}\n", encoding="utf-8")
        # Quoted, since VHS takes a list of outputs with commas between them.
        run = run_vhs(["--output", f'"{made}"', str(copy)], dict.fromkeys(TEMPORARY, folder))
        said = run.output or ""
        if run.exit_code != 0 or NO_SHELL in said:
            # Without its first line, which names the copy, and the empty lines of a screen it shows.
            lines = [line.rstrip() for line in said.splitlines()[1:] if line.strip()]
            raise VideoProductionError(
                f"VHS could not do what {tape} says, and nothing was saved. Correct the tape, and try again. It said:\n"
                + "\n".join(lines),
                "tape-failed",
            )
        parts = parts_directory(directory)
        parts.mkdir(parents=True)
        picture = parts / f"terminal{SUFFIX}"
        ffmpeg.write_terminal(made, picture, fps / MADE_FPS)
    return land(directory, parts, [Part("terminal", "terminal", picture)], called, round(fps))


def _read(tape: Path) -> str:
    try:
        # Windows PowerShell starts a file it writes with a mark, which VHS takes for a command.
        return tape.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as error:
        raise VideoProductionError(
            f"The tape {tape} could not be read: {error}. Name a text file with what to do in the terminal. "
            "`video-production record-terminal --help` has an example.",
            "no-such-tape",
        ) from None


def _sourced(line: re.Match[str]) -> str:
    """The tape a `Source` line names, in its place, so that its settings are seen too."""
    try:
        return _read(Path(line[1]))
    except VideoProductionError:
        # VHS says what is wrong with it, and where.
        return line[0]


def _without(setting: re.Pattern[str], script: str, otherwise: float) -> tuple[str, float]:
    """`script` without its lines of `setting`, and what the last of them sets, or `otherwise`."""
    found = setting.findall(script)
    return setting.sub("", script), float(found[-1]) if found else otherwise
