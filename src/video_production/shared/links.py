"""The folders elsewhere on the computer that are among a video's references. Each stays where it is, and goes by a name in
`.references`.

They are kept in a file, and are not links of the file system: whatever copies or deletes the folder of a video could go
through one of those into the person's own files.
"""

from datetime import datetime
from pathlib import Path

from pydantic import BaseModel, Field

from video_production.shared.files import read_atomically, write_atomically, writing
from video_production.shared.names import within
from video_production.shared.store import REFERENCES_FOLDER, references_directory

LINKS = ".folders.json"


class Link(BaseModel):
    """A folder elsewhere on the computer."""

    folder: Path
    added: datetime


class Links(BaseModel):
    """.folders.json: each linked folder by its path in the video's folder, such as .references/footage."""

    folders: dict[str, Link] = Field(default_factory=dict)


def read_links(directory: Path) -> dict[str, Link]:
    """The linked folders of the video in `directory`, by their paths in it."""
    return _links(links_text(directory))


def links_text(directory: Path) -> str:
    """What the linked folders of the video in `directory` are kept as; empty when there are none."""
    try:
        return read_atomically(directory / REFERENCES_FOLDER / LINKS)
    except OSError:
        return ""


def write_links(directory: Path, links: dict[str, Link]) -> None:
    path = references_directory(directory) / LINKS
    with writing(path):
        write_atomically(path, f"{Links(folders=links).model_dump_json(indent=2)}\n")


def link_at(path: str, directory: Path) -> tuple[str, Link] | None:
    """The linked folder that `path` is or is in, with its own path, in the video in `directory`; None when it is in
    none."""
    if not within(path, REFERENCES_FOLDER):
        return None
    return next((each for each in read_links(directory).items() if within(path, each[0])), None)


def located(path: str, directory: Path) -> tuple[Path, str]:
    """Where a reference of the video in `directory` is on disk, by its `path` there: the folder it is kept in or linked
    from, and its path in that."""
    found = link_at(path, directory)
    if found is None:
        return directory / REFERENCES_FOLDER, path[len(REFERENCES_FOLDER) + 1 :]
    name, link = found
    return link.folder, path[len(name) + 1 :]


def _links(text: str) -> dict[str, Link]:
    try:
        return Links.model_validate_json(text).folders
    except ValueError:
        return {}
