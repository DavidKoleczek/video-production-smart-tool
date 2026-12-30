"""The files of a video and its references, as they are on disk, with what each one holds."""

from concurrent.futures import ThreadPoolExecutor
import contextlib
from datetime import UTC, datetime
import hashlib
import itertools
from pathlib import Path, PurePosixPath
import threading
from typing import NamedTuple

from pydantic import BaseModel, Field

from video_production.schemas import (
    Asset,
    AssetKind,
    AssetListing,
    LinkedFolder,
    ReferenceListing,
    VideoProductionError,
)
from video_production.shared import ffmpeg
from video_production.shared.files import read_atomically, write_atomically
from video_production.shared.folders import walk
from video_production.shared.links import link_at, links_text, located, read_links
from video_production.shared.names import path_named
from video_production.shared.store import ASSETS_FOLDER, REFERENCES_FOLDER, cache_directory, video_directory

EXAMPLE = "assets/city.mp4"
# A linked folder lists at most this many files. Each is read the first time, which takes about 10 ms.
MOST_LINKED_FILES = 1000
# The kind each file is taken for by its extension. Pictures are those a browser shows. Any other file is `other`, such
# as a photo in a format it does not, or the data a component draws.
SUFFIXES: dict[AssetKind, tuple[str, ...]] = {
    "video": (
        ".mp4",
        ".m4v",
        ".mov",
        ".webm",
        ".mkv",
        ".avi",
        ".wmv",
        ".mpg",
        ".mpeg",
        ".mts",
        ".m2ts",
        ".3gp",
        ".ogv",
    ),
    "image": (".png", ".apng", ".jpg", ".jpeg", ".jfif", ".webp", ".gif", ".avif", ".bmp", ".svg"),
    "audio": (".wav", ".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".aiff", ".aif", ".wma"),
}
KINDS = {suffix: kind for kind, suffixes in SUFFIXES.items() for suffix in suffixes}
# What file managers leave in a folder they showed, which is not the person's.
LEFT_BY_FILE_MANAGERS = ("thumbs.db", "desktop.ini")
PROBES = "probes.json"
# Held while files are read, so two listings at once do not both read the same new ones.
_probing = threading.Lock()


class Found(NamedTuple):
    """A file of a video, by its path in the video's folder, or by its whole path when it is in a linked folder."""

    path: str
    size: int
    modified_ns: int


class Probed(BaseModel):
    size: int
    modified_ns: int
    probe: ffmpeg.Probe


class Probes(BaseModel):
    """probes.json: what each file held when it was last read, by its path."""

    files: dict[str, Probed] = Field(default_factory=dict)


def list_assets(video: str, workspace: Path | None = None) -> AssetListing:
    """Every file in the video's assets, in name order, and every folder. Only files that are new or changed since the
    last listing are read."""
    directory = video_directory(video, workspace)
    files, folders = found(directory)
    probes = _probes(directory, files)
    return AssetListing(directory=directory, assets=[_asset(file, probes) for file in files], folders=folders)


def list_references(video: str, workspace: Path | None = None) -> ReferenceListing:
    """Every reference of the video, in name order, with what is in the folders that are linked, and every folder."""
    directory = video_directory(video, workspace)
    files, folders = found(directory, REFERENCES_FOLDER)
    # Each file with what it goes by among the references, which for one in a linked folder is not where it is.
    named = [(file.path, file) for file in files]
    linked: list[LinkedFolder] = []
    for path, link in read_links(directory).items():
        folders.append(path)
        inside = list(itertools.islice(walk(link.folder), MOST_LINKED_FILES + 1))
        for file in inside[:MOST_LINKED_FILES]:
            # A file deleted since the folder was read is left out.
            with contextlib.suppress(OSError):
                status = file.stat()
                name = PurePosixPath(path, file.relative_to(link.folder).as_posix())
                named.append((name.as_posix(), Found(file.as_posix(), status.st_size, status.st_mtime_ns)))
                # Without the top folder, and the one that is in.
                folders.extend(parent.as_posix() for parent in name.parents[:-2])
        linked.append(
            LinkedFolder(
                path=path,
                folder=link.folder,
                is_missing=not link.folder.is_dir(),
                is_cut=len(inside) > MOST_LINKED_FILES,
            )
        )
    probes = _probes(directory, [file for _, file in named])
    assets = [_asset(file, probes).model_copy(update={"path": path}) for path, file in named]
    return ReferenceListing(
        directory=directory,
        assets=sorted(assets, key=lambda each: each.path.casefold()),
        folders=sorted(set(folders), key=str.casefold),
        linked=linked,
    )


def asset(path: str, directory: Path) -> Asset:
    """The file at `path` in the video in `directory`."""
    status = (directory / path).stat()
    file = Found(path, status.st_size, status.st_mtime_ns)
    return _asset(file, _probes(directory, [file]))


def found(directory: Path, top: str = ASSETS_FOLDER) -> tuple[list[Found], list[str]]:
    """The files and the folders in the assets of the video in `directory`, or in another `top` folder of it, each in
    name order, without hidden ones."""
    files: list[Found] = []
    kept: list[str] = []
    for folder, folders, names in (directory / top).walk():
        folders[:] = [each for each in folders if not each.startswith(".")]
        kept.extend((folder / each).relative_to(directory).as_posix() for each in folders)
        for name in names:
            if name.startswith(".") or name.lower() in LEFT_BY_FILE_MANAGERS:
                continue
            # A file deleted since the folder was read is left out.
            with contextlib.suppress(OSError):
                status = (folder / name).stat()
                path = (folder / name).relative_to(directory).as_posix()
                files.append(Found(path, status.st_size, status.st_mtime_ns))
    return sorted(files, key=lambda file: file.path.casefold()), sorted(kept, key=str.casefold)


def assets_revision(directory: Path) -> str:
    """Changes whenever a file or a folder in the video's assets does."""
    return hashlib.sha256(repr(found(directory)).encode("utf-8")).hexdigest()[:16]


def references_revision(directory: Path) -> str:
    """Changes whenever a reference or a folder of them does, or which folders are linked."""
    kept = f"{found(directory, REFERENCES_FOLDER)!r}{links_text(directory)}"
    return hashlib.sha256(kept.encode("utf-8")).hexdigest()[:16]


def in_video(path: str) -> str:
    """`path` as one in the video's folder: among its references when it starts with `.references`, and in its assets
    otherwise, whose `assets/` can be left out."""
    top, _, inside = path.strip().replace("\\", "/").partition("/")
    if top.casefold() == REFERENCES_FOLDER:
        return f"{REFERENCES_FOLDER}/{path_named(inside, EXAMPLE)}" if inside else REFERENCES_FOLDER
    parts = path_named(path, EXAMPLE).parts
    return PurePosixPath(ASSETS_FOLDER, *parts[parts[0].casefold() == ASSETS_FOLDER :]).as_posix()


def top_of(path: str) -> str:
    """The folder of the video that `path`, one in the video's folder, is in: its assets or its references."""
    return path.partition("/")[0]


def asset_named(path: str, directory: Path, folders: bool = False, anywhere: bool = False) -> str:
    """The path the file asked for as `path` has in the video in `directory`, or with `folders` a file or a folder. One
    in a linked folder has its whole path. With `anywhere` it can also be a file outside the video, by its whole path.
    Case is ignored, as Windows and macOS do."""
    if anywhere and Path(path).is_absolute() and Path(path).is_file():
        return Path(path).as_posix()
    named = in_video(path)
    files, there = found(directory, top_of(named))
    names = [file.path for file in files]
    for each in [*names, *(there if folders else [])]:
        if each.casefold() == named.casefold():
            return each
    if link_at(named, directory) is not None:
        root, inside = located(named, directory)
        if (root / inside).is_file() or (folders and (root / inside).is_dir()):
            return (root / inside).as_posix()
    where = "references" if top_of(named) == REFERENCES_FOLDER else "assets"
    raise VideoProductionError(
        f"There is no {'file or folder' if folders else 'file'} {path!r} in the {where} of the video in {directory}. The "
        f"files there: {', '.join(names) or 'none'}. Name one of them.",
        "no-such-asset",
    )


def _asset(file: Found, probes: dict[str, ffmpeg.Probe]) -> Asset:
    kind = _kind(file.path)
    probe = probes.get(file.path, ffmpeg.Probe())
    if kind == "video" and probe.width is None and probe.has_audio:
        kind = "audio"
    return Asset(
        path=file.path,
        kind=kind,
        size_bytes=file.size,
        modified=datetime.fromtimestamp(file.modified_ns / 1e9, UTC).isoformat(),
        **dict(probe),
    )


def _kind(path: str) -> AssetKind:
    return KINDS.get(Path(path).suffix.lower(), "other")


def _probes(directory: Path, files: list[Found]) -> dict[str, ffmpeg.Probe]:
    """What each of `files` that is footage, a picture, or sound holds, reading only those not known as they are."""
    media = [file for file in files if _kind(file.path) != "other"]
    path = cache_directory(directory) / PROBES
    with _probing:
        known = _known(path)
        new = [file for file in media if not _is_known(file, known)]
        if new:
            with ThreadPoolExecutor(ffmpeg.AT_ONCE) as pool:
                read = pool.map(lambda file: ffmpeg.probe(directory / file.path, _kind(file.path) == "image"), new)
                for file, probe in zip(new, read, strict=True):
                    known[file.path] = Probed(size=file.size, modified_ns=file.modified_ns, probe=probe)
            still = {each: probed for each, probed in known.items() if (directory / each).is_file()}
            # What cannot be kept is read again the next time.
            with contextlib.suppress(OSError):
                write_atomically(path, Probes(files=still).model_dump_json())
    return {file.path: known[file.path].probe for file in media}


def _is_known(file: Found, known: dict[str, Probed]) -> bool:
    before = known.get(file.path)
    return before is not None and (before.size, before.modified_ns) == (file.size, file.modified_ns)


def _known(path: Path) -> dict[str, Probed]:
    try:
        return Probes.model_validate_json(read_atomically(path)).files
    except (OSError, ValueError):
        return {}
