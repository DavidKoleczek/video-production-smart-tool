"""What is in a folder of the person's, which the tool did not make and may be as large as a drive."""

from collections.abc import Iterator
import itertools
import os
from pathlib import Path
import re
import stat

# It goes into this many folders at most, so it still answers soon.
MOST_FOLDERS = 1000
# What a tool made for itself.
SKIPPED_FOLDERS = ("node_modules", "__pycache__")


def walk(folder: Path) -> Iterator[Path]:
    """The files in `folder`, by name, and then those in each folder in it. What is hidden is left out."""
    for at, folders, names in itertools.islice(os.walk(folder), MOST_FOLDERS):
        here = Path(at)
        folders[:] = sorted(
            (each for each in folders if each not in SKIPPED_FOLDERS and not _is_hidden(here / each)), key=_natural
        )
        yield from (here / name for name in sorted(names, key=_natural) if not _is_hidden(here / name))


def _natural(name: str) -> list[tuple[int, str]]:
    """Orders names as a file manager does, with `2` before `10`."""
    pieces = re.split(r"(\d+)", name.casefold())
    return [(int(piece), "") if index % 2 else (0, piece) for index, piece in enumerate(pieces)]


def _is_hidden(path: Path) -> bool:
    if path.name.startswith("."):
        return True
    try:
        attributes = getattr(path.stat(follow_symlinks=False), "st_file_attributes", 0)
    except OSError:
        return True
    return bool(attributes & stat.FILE_ATTRIBUTE_HIDDEN)
