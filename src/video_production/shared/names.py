"""What videos, components, and the files of a video are named: ids made from titles, and paths with forward slashes."""

from collections.abc import Callable
from pathlib import PurePosixPath, PureWindowsPath
import re
import unicodedata

from video_production.schemas import VideoProductionError

# What Windows has no file names with. They are refused on every system, so a video opens on any of them.
REFUSED = re.compile(r'[<>:"|?*\x00-\x1f]')
# What Windows has no files or folders named, whatever their extension.
DEVICES = {"con", "prn", "aux", "nul", *(f"{port}{number}" for port in ("com", "lpt") for number in range(1, 10))}
# Short enough that the files in a folder of the name stay within Windows's limit on a path.
LONGEST_SLUG = 48
# What the tab that is recorded is titled for a moment, by which the browser knows to share it without asking anyone.
SHARED_TAB = "video-production-recorded-tab"


def slug(text: str, otherwise: str) -> str:
    """`text` as an id: lowercase words joined by dashes. `otherwise` when none of it can be written so."""
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()
    return re.sub(r"[^a-z0-9]+", "-", plain)[:LONGEST_SLUG].strip("-") or otherwise


def free_slug(wanted: str, taken: Callable[[str], bool]) -> str:
    """`wanted`, or when it is taken the first of `wanted-2`, `wanted-3`, and so on that is not."""
    number, free = 2, wanted
    while free in DEVICES or taken(free):
        free = f"{wanted}-{number}"
        number += 1
    return free


def free_name(name: str, taken: Callable[[str], bool]) -> str:
    """`name`, or when it is taken the first of `name (2)`, `name (3)`, and so on that is not, with the number before
    the extension, as in `city (2).mp4`."""
    path = PurePosixPath(name)
    number, free = 2, name
    while taken(free):
        free = path.with_name(f"{path.stem} ({number}){path.suffix}").as_posix()
        number += 1
    return free


def allowed_name(name: str) -> str:
    """`name` as a file name that every system takes and a listing shows."""
    kept = REFUSED.sub("-", PureWindowsPath(name).name).strip().rstrip(". ").lstrip(".")
    return f"{kept}-file" if PurePosixPath(kept).stem.lower() in DEVICES else kept or "file"


def path_named(name: str, example: str) -> PurePosixPath:
    """`name` as a path, once it is known to be one inside its folder that a listing shows under that name."""
    path = PurePosixPath(name.strip().replace("\\", "/"))
    outside = path.is_absolute() or PureWindowsPath(name).drive or ".." in path.parts
    hidden = any(part.startswith(".") for part in path.parts)
    # Windows drops a dot or a space from the end of a name.
    dropped = any(part.endswith((".", " ")) for part in path.parts)
    if outside or not path.name or hidden or dropped or REFUSED.search(path.as_posix()):
        raise VideoProductionError(
            f"{name!r} is not a path among the video's files. Name it by a path there with no hidden parts, no part "
            f'that ends in a dot or a space, and none of < > : " | ? *, such as {example}.',
            "bad-path",
        )
    return path


def within(path: str, folder: str) -> bool:
    """Whether `path` is `folder` or anything inside it, whatever the case, as Windows and macOS take names."""
    start = path[: len(folder)].casefold()
    return start == folder.casefold() and path[len(folder) : len(folder) + 1] in ("", "/")


def moved_path(path: str, name: str, new_name: str) -> str:
    """Where `path` is once `name` has become `new_name`: with it when it is `name` or inside it, and as it was
    otherwise."""
    return f"{new_name}{path[len(name) :]}" if within(path, name) else path
