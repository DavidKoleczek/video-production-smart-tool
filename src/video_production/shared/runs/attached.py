"""The files that come with a message for an agent.

What is in the folder of the chat's video is given as it is. Any other file is copied into the run's folder, so the agent
can still read it later in the chat, whatever became of the one it was copied from.
"""

from pathlib import Path
import shutil

from video_production.schemas import VideoProductionError
from video_production.shared.files import locked
from video_production.shared.names import free_name
from video_production.shared.runs.store import RUN_FOLDERS, run_folder
from video_production.shared.store import ASSETS_FOLDER, DATA_FOLDER

FILES = "files"
# One larger than this is given by its own path, since a copy would take long and a lot of room.
LARGEST_COPY_BYTES = 512 * 1024 * 1024


def resolved(paths: list[Path]) -> list[Path]:
    """The paths made absolute, once each is known to be a file."""
    for path in paths:
        if not path.is_file():
            raise VideoProductionError(
                f"{path} is not a file, so it cannot be attached. Name each file by its path.", "no-such-file"
            )
    return [path.resolve() for path in paths]


def given(paths: list[Path], directory: Path, run_id: str) -> list[str]:
    """What the message keeps each file by: its path in `directory`, the folder of the chat's video, or its whole path.
    Those from elsewhere are copied into the run's folder first."""
    return [_given(path, directory, run_id) for path in resolved(paths)]


def files(kept: list[str], directory: Path) -> list[Path]:
    """Where each file is that a message keeps by these."""
    # A whole path takes the place of the folder it is joined to.
    return [directory / each for each in kept]


def is_copy(path: Path, directory: Path) -> bool:
    """Whether `path` is of a copy that a run of the video in `directory` has."""
    return path.parent.name == FILES and path.is_relative_to(directory / DATA_FOLDER / RUN_FOLDERS)


def _given(source: Path, directory: Path, run_id: str) -> str:
    if source.is_relative_to(directory / ASSETS_FOLDER):
        return source.relative_to(directory).as_posix()
    if source.stat().st_size > LARGEST_COPY_BYTES:
        return str(source)
    folder = run_folder(directory / DATA_FOLDER, run_id) / FILES
    folder.mkdir(parents=True, exist_ok=True)
    # Held, so messages sent at once never write to one file.
    with locked(folder):
        copy = folder / free_name(source.name, lambda name: (folder / name).exists())
        try:
            shutil.copyfile(source, copy)
        except OSError as error:
            raise VideoProductionError(
                f"{source} could not be copied to {folder}: {error}. Check that it can be read and that the disk has "
                "room.",
                "not-copied",
            ) from None
    return copy.relative_to(directory).as_posix()
