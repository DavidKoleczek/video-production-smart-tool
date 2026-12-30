"""Where a video's versions are kept: `versions/` in its data folder, with an index of them, and each file they are made
of once, under a name made from what is in it."""

import hashlib
from pathlib import Path
import zlib

from pydantic import BaseModel, Field

from video_production.schemas import Author, Fork, Version, VideoProductionError
from video_production.shared.documents import document_text, parse_document
from video_production.shared.files import read_atomically, replace, write_atomically
from video_production.shared.store import COMPONENTS_FOLDER, DOCUMENT, data_directory

FOLDER = "versions"
INDEX = "index.json"
OBJECTS = "objects"
WORKING = "working.json"


class Working(BaseModel):
    """Who made the uncommitted edit on disk, and the document's revision right after it."""

    author: Author
    revision: str
    # Whether an agent made it on top of one by a person, which is in no version either.
    has_person: bool = False


class Index(BaseModel):
    """index.json: every version, oldest first, the forks they are on, and the fork being worked on."""

    versions: list[Version] = Field(default_factory=list)
    # How agents found the video, and how they left it when that was not worth a version. Each has the number of the
    # version it came after. They are not in the history.
    run_states: list[Version] = Field(default_factory=list)
    forks: list[Fork] = Field(default_factory=list)
    current: str | None = None

    def version(self, id: str) -> Version:
        for each in self.versions:
            if each.id == id:
                return each
        raise VideoProductionError(
            f"There is no version {id!r}. The versions are: {', '.join(each.id for each in self.versions) or 'none'}. "
            "Name one of them, as `video-production list-versions` does.",
            "no-such-version",
        )

    def version_or_state(self, id: str) -> Version:
        return next((each for each in self.run_states if each.id == id), None) or self.version(id)

    def fork(self, id: str) -> Fork:
        for each in self.forks:
            if each.id == id:
                return each
        raise VideoProductionError(
            f"There is no fork {id!r}. The forks are: {', '.join(each.id for each in self.forks) or 'none'}. Name one "
            "of them.",
            "no-such-fork",
        )

    def head(self) -> Version | None:
        """The newest version of the fork being worked on; None before the first."""
        return None if self.current is None else self.version(self.fork(self.current).head)


def index_path(directory: Path) -> Path:
    return data_directory(directory) / FOLDER / INDEX


def read_index(directory: Path) -> Index:
    """The versions of the video in `directory`; none when none was saved. An index that cannot be read is refused, so a
    save never writes over versions it could not see."""
    path = index_path(directory)
    try:
        return Index.model_validate_json(read_atomically(path))
    except FileNotFoundError:
        return Index()
    except (OSError, ValueError) as error:
        raise VideoProductionError(
            f"The versions of the video in {directory} could not be read: {path} is not right. Put back the file from "
            f"before it changed, or move {path.parent} away to start over with no versions. {error}",
            "bad-versions",
        ) from None


def write_index(directory: Path, index: Index) -> None:
    write_atomically(index_path(directory), f"{index.model_dump_json(indent=1)}\n")


def working_path(directory: Path) -> Path:
    return data_directory(directory) / WORKING


def read_working(directory: Path) -> Working | None:
    """Who made the current uncommitted edit on disk; None when clean or unknown."""
    try:
        return Working.model_validate_json(read_atomically(working_path(directory)))
    except (OSError, ValueError):
        return None


def write_working(directory: Path, working: Working) -> None:
    path = working_path(directory)
    text = f"{working.model_dump_json()}\n"
    if not path.is_file() or path.read_bytes() != text.encode("utf-8"):
        write_atomically(path, text)


def clear_working(directory: Path) -> None:
    working_path(directory).unlink(missing_ok=True)


def files_now(directory: Path) -> dict[str, bytes]:
    """What a version of the video keeps, as it is on disk: the document and the video's own components, by path."""
    files = {DOCUMENT: _settled((directory / DOCUMENT).read_bytes())}
    components = directory / COMPONENTS_FOLDER
    for path in sorted(components.rglob("*")):
        inside = path.relative_to(directory)
        if path.is_file() and not any(part.startswith(".") for part in inside.parts):
            files[inside.as_posix()] = path.read_bytes()
    return files


def hashes(files: dict[str, bytes]) -> dict[str, str]:
    return {path: hashlib.sha256(content).hexdigest() for path, content in files.items()}


def keep(directory: Path, files: dict[str, bytes]) -> dict[str, str]:
    """Keep what is in `files`, and return the name each is kept under, by path."""
    kept = hashes(files)
    for path, name in kept.items():
        object_path = _object(directory, name)
        if not object_path.is_file():
            object_path.parent.mkdir(parents=True, exist_ok=True)
            partial = object_path.with_name(f".{name}.tmp")
            partial.write_bytes(zlib.compress(files[path]))
            replace(partial, object_path)
    return kept


def content(directory: Path, version: Version, path: str) -> bytes:
    """What the file at `path` was in `version`."""
    kept = _object(directory, version.files[path])
    try:
        return zlib.decompress(kept.read_bytes())
    except (OSError, zlib.error) as error:
        raise VideoProductionError(
            f"{path} of version {version.number} could not be read from {kept}: {error}. Put the file back from a copy "
            "of the project, or pick another version.",
            "bad-versions",
        ) from None


def put_back(directory: Path, version: Version, document: bytes | None = None) -> None:
    """Make the document and the video's own components what they were in `version`, or the document what is given. What
    is there now must be in a version already."""
    # Read first, so a version that is not whole changes nothing.
    contents = {path: content(directory, version, path) for path in version.files}
    if document is not None:
        contents[DOCUMENT] = document
    for path in files_now(directory):
        if path not in contents:
            (directory / path).unlink(missing_ok=True)
    # The document goes last, so an app that takes it in finds the components it names.
    for path in sorted(contents, key=lambda path: path == DOCUMENT):
        target = directory / path
        if target.is_file() and target.read_bytes() == contents[path]:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        partial = target.with_name(f".{target.name}.tmp")
        partial.write_bytes(contents[path])
        replace(partial, target)
    for folder, _, _ in (directory / COMPONENTS_FOLDER).walk(top_down=False):
        if not any(folder.iterdir()):
            folder.rmdir()


def _settled(document: bytes) -> bytes:
    """The document as the tool writes it, so one whose file only looks different is the same version. One that is not
    right is kept as it is."""
    try:
        return document_text(parse_document(document.decode("utf-8"), DOCUMENT)).encode("utf-8")
    except (UnicodeDecodeError, VideoProductionError):
        return document


def _object(directory: Path, name: str) -> Path:
    return data_directory(directory) / FOLDER / OBJECTS / name[:2] / name[2:]
