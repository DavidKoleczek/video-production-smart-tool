"""What an agent names with the commands it runs: its chat, and the version with what it changed."""

import os
from pathlib import Path
from typing import NamedTuple

from video_production.schemas import VideoProductionError
from video_production.shared.files import read_atomically, write_atomically

# Tells a command that an agent runs which run it is in, as `<the video whose chat it is in>/<the run's id>`.
RUN_VARIABLE = "VIDEO_PRODUCTION_RUN"
VERSION_NAME = "version-name"


class OwnRun(NamedTuple):
    """The run whose agent started this process."""

    video: str  # the one whose chat it is in
    id: str


def own_run() -> OwnRun:
    video, _, run = os.environ.get(RUN_VARIABLE, "").partition("/")
    if not run:
        raise VideoProductionError(
            "Only an agent that produce-video started has a chat of its own, and a version to name. Without one, name a "
            "chat with --video and --chat, and a version as you save it (save-version --label).",
            "no-run",
        )
    return OwnRun(video, run)


def run_name(video: str, id: str) -> str:
    """The run as `RUN_VARIABLE` has it."""
    return f"{video}/{id}"


def name_version(run_folder: Path, name: str) -> str:
    """Name the version that the changes of the run are saved as once it ends."""
    # It shows on one line.
    name = " ".join(name.split())
    if not name:
        raise VideoProductionError("A version needs a name. Say what changed, in a few words.", "no-name")
    write_atomically(run_folder / VERSION_NAME, name)
    return name


def version_name(run_folder: Path) -> str | None:
    """What the agent of the run named its version; None when it did not."""
    try:
        return read_atomically(run_folder / VERSION_NAME)
    except FileNotFoundError:
        return None
