"""Change the files of a video and its references: bring some in, link a folder, make a folder, move or rename one with the
clips that play it, copy one, and delete one."""

from collections.abc import Generator
import contextlib
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
import secrets
import shutil
from typing import Any

from video_production.capabilities.assets.assets import asset_named, in_video, top_of
from video_production.schemas import AssetImports, AssetRefusal, VideoDocument, VideoProductionError
from video_production.shared import trash
from video_production.shared.documents import changing, read_document, write_document
from video_production.shared.files import locked, rename
from video_production.shared.links import Link, link_at, read_links, write_links
from video_production.shared.names import allowed_name, free_name, moved_path, within
from video_production.shared.plans import PLAN
from video_production.shared.store import (
    ASSETS_FOLDER,
    REFERENCES_FOLDER,
    data_directory,
    references_directory,
    video_directory,
)


def import_assets(
    video: str, paths: list[Path], folder: str | None = None, workspace: Path | None = None
) -> AssetImports:
    """Copy each file and folder at `paths` into the video's assets, or into `folder` of them or of its references, under
    a numbered name where its own is taken. What cannot come in is refused with why, and the rest still comes in."""
    directory = video_directory(video, workspace)
    into = _changeable(in_video(folder), directory) if folder else ASSETS_FOLDER
    imports = AssetImports()
    for path in paths:
        source = path.resolve()
        try:
            if source.is_dir():
                _bring_folder(source, into, directory, imports)
            elif source.is_file():
                imports.assets.append(_bring(source, into, directory))
            else:
                raise VideoProductionError(f"{path} is not a file or a folder. Check the path.", "no-such-file")
        except VideoProductionError as error:
            imports.refused.append(AssetRefusal(name=str(path), reason=error.reason, message=str(error)))
    return imports


def link_folders(video: str, folders: list[Path], workspace: Path | None = None) -> AssetImports:
    """Have each of `folders` among the video's references, under a numbered name where its own is taken, while it stays
    where it is. One that is linked already keeps its name."""
    directory = video_directory(video, workspace)
    imports = AssetImports()
    for folder in folders:
        source = folder.resolve()
        if not source.is_dir():
            message = f"{folder} is not a folder, and only a folder can be linked. Add a file without linking it."
            imports.refused.append(AssetRefusal(name=str(folder), reason="no-such-folder", message=message))
            continue
        with _naming(directory):
            links = read_links(directory)
            path = next((each for each, link in links.items() if link.folder == source), None)
            if path is None:
                # The top of a drive has no name but the drive's letter.
                name = allowed_name(source.name or source.drive.rstrip(":"))
                path = free_name(f"{REFERENCES_FOLDER}/{name}", lambda each: _is_taken(each, directory))
                write_links(directory, {**links, path: Link(folder=source, added=datetime.now(UTC))})
        imports.assets.append(path)
    return imports


@contextlib.contextmanager
def incoming(name: str, folder: str | None, directory: Path) -> Generator[tuple[Path, list[str]]]:
    """Where to write a file called `name` that is coming into `folder` of the video's assets or references. When the
    block ends it gets its name, or the next free one like it, which is added to the list. When the block fails, nothing
    is left."""
    top = _changeable(in_video(folder), directory) if folder else ASSETS_FOLDER
    into = directory / top
    name = allowed_name(name)
    # Hidden, so a listing never has a file that is still being written.
    partial = into / f".{secrets.token_hex(6)}{PurePosixPath(name).suffix}"
    took: list[str] = []
    try:
        into.mkdir(parents=True, exist_ok=True)
        yield partial, took
        with _naming(directory):
            free = free_name(name, lambda each: _is_taken(f"{top}/{each}", directory))
            rename(partial, into / free)
        took.append((into / free).relative_to(directory).as_posix())
    except OSError as error:
        raise VideoProductionError(
            f"{name} could not be written to {into}: {error}. Check that the disk has room.", "not-written"
        ) from None
    finally:
        with contextlib.suppress(OSError):
            partial.unlink(missing_ok=True)


def create_asset_folder(video: str, path: str, workspace: Path | None = None) -> str:
    """Make a folder in the video's assets or references, and any above it, and return its path. One that is there already
    stays."""
    directory = video_directory(video, workspace)
    folder = _changeable(in_video(path), directory)
    try:
        (directory / folder).mkdir(parents=True, exist_ok=True)
    except OSError as error:
        raise VideoProductionError(f"{directory / folder} could not be made: {error}. Pick another name.") from None
    return folder


def move_asset(video: str, path: str, to: str, numbered: bool = False, workspace: Path | None = None) -> str:
    """Give a file or a folder of the video's assets or references the path `to`, have the video's clips play it from
    there, and return the path it has now. A linked folder only gets another name."""
    directory = video_directory(video, workspace)
    link = link_at(in_video(path), directory)
    if link is not None and within(link[0], in_video(path)):
        return _rename_link(link[0], _named_as(link[0], to, directory), directory, numbered)
    old = asset_named(_changeable(in_video(path), directory), directory, folders=True)
    new = _changeable(_named_as(old, to, directory), directory)
    if new == old:
        return old
    if within(new, old) and new.casefold() != old.casefold():
        raise VideoProductionError(
            f"{new} is inside {old}, and a folder cannot be moved into itself. Pick a path outside it.", "bad-path"
        )
    # The document is held from before the file moves, so no save in between writes the old path back.
    with changing(directory), _naming(directory):
        # Read first, so a document that is not right leaves the file where its clips find it.
        document = read_document(directory).document
        following = _following(document, old, new)
        # A plan can show a reference, and a clip cannot.
        if top_of(old) != top_of(new) == REFERENCES_FOLDER and following.sequences != document.sequences:
            raise VideoProductionError(
                f"The video uses {old}, and its references are not part of it. Copy it there instead.", "is-used"
            )
        new = _settled(new, directory, numbered, directory / old)
        _move(directory / old, directory / new)
        write_document(directory, _following(document, old, new))
    return new


def copy_asset(video: str, path: str, to: str, numbered: bool = False, workspace: Path | None = None) -> str:
    """Copy a file or a folder of the video's assets or references to the path `to`, and return the path of the copy. The
    video's clips go on playing the one it was copied from."""
    directory = video_directory(video, workspace)
    old = asset_named(path, directory, folders=True)
    new = _changeable(_named_as(old, to, directory), directory)
    if within(new, old) and new.casefold() != old.casefold():
        raise VideoProductionError(
            f"{new} is inside {old}, and a folder cannot be copied into itself. Pick a path outside it.", "bad-path"
        )
    # Refused before a large file is copied, and settled again once it is, since another may take the name meanwhile.
    _settled(new, directory, numbered)
    source, into = directory / old, (directory / new).parent
    # Hidden, so a listing never has a file that is still being written.
    partial = into / f".{secrets.token_hex(6)}"
    try:
        into.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            # What is hidden is left out, as a file that is still on its way into the folder is.
            shutil.copytree(source, partial, ignore=shutil.ignore_patterns(".*"))
        else:
            shutil.copy2(source, partial)
        with _naming(directory):
            new = _settled(new, directory, numbered)
            rename(partial, directory / new)
    except OSError as error:
        raise VideoProductionError(
            f"{old} could not be copied to {directory / new}: {error}. Check that the disk has room.", "not-written"
        ) from None
    finally:
        with contextlib.suppress(OSError):
            shutil.rmtree(partial) if partial.is_dir() else partial.unlink(missing_ok=True)
    return new


def delete_asset(video: str, path: str, workspace: Path | None = None) -> str:
    """Move a file or a folder of the video's assets or references to the trash, and return the path it had. The clips
    that play it stay, and are listed as problems of the document. A linked folder is only taken off the references."""
    directory = video_directory(video, workspace)
    link = link_at(in_video(path), directory)
    if link is not None and within(link[0], in_video(path)):
        with _naming(directory):
            write_links(directory, {each: kept for each, kept in read_links(directory).items() if each != link[0]})
        return link[0]
    old = asset_named(_changeable(in_video(path), directory), directory, folders=True)
    trash.send(directory / old)
    return old


def _bring_folder(source: Path, into: str, directory: Path, imports: AssetImports) -> None:
    """Bring in the folder `source` under its own name, or the next free one like it, with everything in it that is not
    hidden."""
    # Read before anything is made, so a folder that holds the video never takes in its copy.
    files: list[Path] = []
    for folder, folders, names in source.walk():
        folders[:] = sorted(each for each in folders if not each.startswith("."))
        files.extend(folder / name for name in sorted(names) if not name.startswith("."))
    with _naming(directory):
        top = free_name(allowed_name(source.name), lambda each: _is_taken(f"{into}/{each}", directory))
        (directory / into / top).mkdir(parents=True)
    for file in files:
        parts = [allowed_name(part) for part in file.parent.relative_to(source).parts]
        try:
            imports.assets.append(_bring(file, PurePosixPath(into, top, *parts).as_posix(), directory))
        except VideoProductionError as error:
            imports.refused.append(AssetRefusal(name=str(file), reason=error.reason, message=str(error)))


def _bring(source: Path, into: str, directory: Path) -> str:
    if source.is_relative_to(directory / top_of(into)):
        # It is there already.
        return source.relative_to(directory).as_posix()
    with incoming(source.name, into, directory) as (partial, took):
        shutil.copyfile(source, partial)
    return took[0]


def _changeable(path: str, directory: Path) -> str:
    """`path`, one in the video's folder, once it is known not to be in a linked folder, where the tool changes nothing."""
    link = link_at(path, directory)
    if link is not None:
        raise VideoProductionError(
            f"{path} is in the linked folder {link[1].folder}, which stays as it is. Change it there, or use a path "
            "outside it.",
            "is-linked",
        )
    if top_of(path) == REFERENCES_FOLDER:
        references_directory(directory)
    return path


def _rename_link(old: str, new: str, directory: Path, numbered: bool) -> str:
    if PurePosixPath(new).parent.as_posix() != REFERENCES_FOLDER:
        raise VideoProductionError(
            f"{old} is a linked folder, which stays at the top of the references. Name it such as "
            f"{REFERENCES_FOLDER}/footage, or copy it to have its files elsewhere.",
            "is-linked",
        )
    with _naming(directory):
        links = read_links(directory)
        others = {path: link for path, link in links.items() if path != old}
        if new.casefold() != old.casefold():
            new = _settled(new, directory, numbered)
        write_links(directory, {**others, new: links[old]})
    return new


def _is_taken(path: str, directory: Path) -> bool:
    return (directory / path).exists() or link_at(path, directory) is not None


@contextlib.contextmanager
def _naming(directory: Path) -> Generator[None]:
    """Holds the names of the video's files while the block runs, so two files at once never take the same one."""
    with locked(data_directory(directory) / ASSETS_FOLDER):
        yield


def _named_as(old: str, to: str, directory: Path) -> str:
    """The path asked for as `to` for what is at `old`. A file keeps its extension."""
    into = to.strip().replace("\\", "/")
    if into.endswith("/"):
        return in_video(f"{into}{PurePosixPath(old).name}")
    path = PurePosixPath(in_video(into))
    if path.as_posix() in (ASSETS_FOLDER, REFERENCES_FOLDER):
        return (path / PurePosixPath(old).name).as_posix()
    suffix = PurePosixPath(old).suffix
    if (directory / old).is_file() and path.suffix.lower() != suffix.lower():
        path = path.with_name(f"{path.name}{suffix}")
    return path.as_posix()


def _settled(path: str, directory: Path, numbered: bool, own: Path | None = None) -> str:
    """`path` when nothing but `own`, what is moving there, has it, and else the first free one like it with
    `numbered`."""

    def taken(each: str) -> bool:
        target = directory / each
        # The same file under another case is the file itself, on a file system that ignores case.
        return _is_taken(each, directory) and (own is None or not target.exists() or not target.samefile(own))

    if not taken(path):
        return path
    if numbered:
        return free_name(path, taken)
    raise VideoProductionError(
        f"There is already something at {path} in {directory}. Pick another path, or pass numbered to take the next "
        "free one like it.",
        "already-exists",
    )


def _move(source: Path, target: Path) -> None:
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        rename(source, target)
    except PermissionError:
        raise VideoProductionError(
            f"{source} could not be moved to {target}, since something has it open. Close the program that has it, "
            "then move it again.",
            "in-use",
        ) from None
    except OSError as error:
        raise VideoProductionError(f"{source} could not be moved to {target}: {error}.") from None


def _following(document: VideoDocument, old: str, new: str) -> VideoDocument:
    """`document` with everything in it that names a file at `old`, or in it, naming the file where it is now: what
    clips play, what is set on components, and what the plan's sections link to."""

    def followed(value: Any) -> Any:
        if isinstance(value, str):
            return moved_path(value, old, new)
        if isinstance(value, dict):
            return {key: followed(each) for key, each in value.items()}
        return [followed(each) for each in value] if isinstance(value, list) else value

    data = document.model_dump(mode="json", by_alias=True)
    for sequence in data["sequences"].values():
        for clip in sequence["clips"].values():
            clip["content"], clip["effects"] = followed(clip["content"]), followed(clip["effects"])
        for part in [*sequence["tracks"], *sequence["transitions"].values()]:
            for field in ("effects", "params"):
                if field in part:
                    part[field] = followed(part[field])
    # Nothing keeps a plan that someone wrote in the file from having another shape.
    plan = data["meta"].get(PLAN)
    sections = plan.get("sections") if isinstance(plan, dict) else None
    for section in sections if isinstance(sections, list) else []:
        assets = section.get("assets") if isinstance(section, dict) else None
        for entry in assets if isinstance(assets, list) else []:
            if isinstance(entry, dict) and "asset" in entry:
                entry["asset"] = followed(entry["asset"])
    return VideoDocument.model_validate(data)
