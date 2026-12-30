"""The files the app offers to attach to a message besides those of the video: those the person pinned, those attached
before, and those in the folders they added."""

from datetime import UTC, datetime
import itertools
from pathlib import Path
import secrets

from video_production.schemas import (
    AssetKind,
    AttachableFile,
    AttachableFiles,
    AttachableFolder,
    Chats,
    PinnedFiles,
    VideoProductionError,
)
from video_production.shared.files import locked, read_atomically, write_atomically, writing
from video_production.shared.folders import walk
from video_production.shared.names import allowed_name
from video_production.shared.runs.attached import is_copy
from video_production.shared.store import (
    ASSETS_FOLDER,
    CACHE_FOLDER,
    DATA_FOLDER,
    cache_directory,
    data_directory,
    make_videos_directory,
    videos_directory,
)

PINNED = "attachments.json"
# In the cache of a video: what was dropped or pasted into a message about it, each in a folder of its own.
UPLOADS = "attached"
# How many of those used before are offered.
MOST_USED = 50
# A folder lists at most this many files, so one as large as a drive still answers soon.
MOST_FILES = 2000


class Attachments:
    """What there is to attach to a message about a video of `workspace`. `kinds` says what a file is by its suffix."""

    def __init__(self, workspace: Path, kinds: dict[str, AssetKind]) -> None:
        self._root = videos_directory(workspace)
        self._path = self._root / DATA_FOLDER / PINNED
        self._kinds = kinds

    def offered(self, directory: Path, chats: Chats) -> AttachableFiles:
        """What is pinned, and what was attached in the video's `chats` before, of what is still there."""
        pinned = self._pinned()
        return AttachableFiles(
            used=[self._file(path) for path in self._used(directory, chats)],
            pinned=[self._file(path) for path in reversed(pinned.files) if path.is_file()],
            folders=pinned.folders,
        )

    def require_offered(self, path: Path, chosen: set[Path]) -> Path:
        """`path`, once it is known to be a file the app offers, so no other file of this computer can be read or sent
        through the app."""
        if not self.is_offered(path, chosen):
            raise VideoProductionError(
                f"{path} is not a file the app offers to attach, or is not there any more. Choose it in the file dialog, "
                "or add the folder it is in.",
                "not-offered",
            )
        return path

    def is_offered(self, path: Path, chosen: set[Path]) -> bool:
        """Whether the app offers the file, or it was `chosen` in the file dialog, and it is there."""
        pinned = self._pinned()
        return (
            ".." not in path.parts
            and path.is_file()
            and (
                path in chosen
                or path in pinned.files
                or any(path.is_relative_to(folder) for folder in pinned.folders)
                or self._is_of_video(path)
            )
        )

    def pin(self, path: Path, is_pinned: bool) -> None:
        """Keep a file, or a folder to attach files from, among those pinned, or take it out."""
        make_videos_directory(self._root)
        data_directory(self._root)
        with locked(self._path):
            pinned = self._pinned()
            for kept, is_kind in ((pinned.files, path.is_file()), (pinned.folders, path.is_dir())):
                if path in kept:
                    kept.remove(path)
                if is_pinned and is_kind:
                    kept.append(path)
            with writing(self._path):
                write_atomically(self._path, f"{pinned.model_dump_json(indent=2)}\n")

    def list_folder(self, folder: Path) -> AttachableFolder:
        """The files in a folder the person added, and in the folders in it."""
        if folder not in self._pinned().folders:
            raise VideoProductionError(
                f"{folder} is not one of the folders to attach from. Add it first.", "not-offered"
            )
        if not folder.is_dir():
            raise VideoProductionError(
                f"{folder} is not there any more. If it moved, take it out and add it again.", "no-such-file"
            )
        paths = list(itertools.islice(walk(folder), MOST_FILES + 1))
        files: list[AttachableFile] = []
        for path in paths[:MOST_FILES]:
            inside = path.parent.relative_to(folder).as_posix()
            files.append(self._file(path, "" if inside == "." else inside))
        return AttachableFolder(files=files, is_cut=len(paths) > MOST_FILES)

    def _pinned(self) -> PinnedFiles:
        try:
            return PinnedFiles.model_validate_json(read_atomically(self._path))
        except (OSError, ValueError):
            return PinnedFiles()

    def _used(self, directory: Path, chats: Chats) -> list[Path]:
        messages = sorted(
            (each for chat in chats.chats for each in chat.messages), key=lambda each: each.at, reverse=True
        )
        used: list[Path] = []
        seen: set[tuple[str, int]] = set()
        for path in (directory / file for message in messages for file in message.files):
            if path.is_file() and len(used) < MOST_USED:
                # One attached again was copied again, so it counts once, by its name and size.
                same = (path.name.casefold(), path.stat().st_size)
                if same not in seen:
                    seen.add(same)
                    used.append(path)
        return used

    def _is_of_video(self, path: Path) -> bool:
        """Whether it is in the assets of one of the workspace's videos, or was attached to a message about one."""
        if not path.is_relative_to(self._root):
            return False
        video, *inside = path.relative_to(self._root).parts
        directory = self._root / video
        return inside[:1] == [ASSETS_FOLDER] or path.is_relative_to(_uploads(directory)) or is_copy(path, directory)

    def _file(self, path: Path, folder: str = "") -> AttachableFile:
        return AttachableFile(
            name=path.name,
            path=path,
            kind=self._kinds.get(path.suffix.lower(), "other"),
            folder=folder,
            modified=datetime.fromtimestamp(path.stat().st_mtime, UTC).isoformat(),
        )


def new_upload(directory: Path, name: str) -> Path:
    """Where to write a file called `name` that comes in for a message about the video in `directory`."""
    folder = cache_directory(directory) / UPLOADS / secrets.token_hex(4)
    folder.mkdir(parents=True)
    return folder / allowed_name(name)


def _uploads(directory: Path) -> Path:
    return directory / DATA_FOLDER / CACHE_FOLDER / UPLOADS
