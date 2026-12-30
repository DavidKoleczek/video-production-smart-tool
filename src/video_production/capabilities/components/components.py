"""The components a video can use: those that come with the tool, those the workspace's videos share, and the video's
own."""

from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re
import shutil
from typing import Any

from pydantic import ValidationError

from video_production.schemas import (
    DOCUMENT_FORMAT,
    SLUG_PATTERN,
    Component,
    ComponentLibrary,
    ComponentManifest,
    VideoProductionError,
)
from video_production.shared.documents import compact, tidy
from video_production.shared.files import read_atomically, rename, write_atomically
from video_production.shared.names import free_slug, slug
from video_production.shared.store import COMPONENTS_FOLDER, video_directory, videos_directory

LIBRARY = Path(__file__).parent / "library"
MANIFEST = "component.json"


def list_components(
    video: str | None = None, workspace: Path | None = None, own: Path | None = None
) -> ComponentLibrary:
    """Every component there is to use, or without `video` those that every video can. One that cannot be used is there
    too, with why in its `problem`. `own` is where the video's own are, in its folder when None."""
    places = [("builtin", LIBRARY), ("shared", videos_directory(workspace) / COMPONENTS_FOLDER)]
    if video is not None:
        places.append(("local", own or video_directory(video, workspace) / COMPONENTS_FOLDER))
    return ComponentLibrary(
        components=[_component(source, folder) for source, place in places for folder in _folders(place)]
    )


def copy_component(video: str, ref: str, name: str | None = None, workspace: Path | None = None) -> Component:
    """Copy a component into the video as its own, titled `name`, to change without changing the one it came from."""
    components = list_components(video, workspace).components
    original = next((each for each in components if each.ref == ref), None)
    if original is None:
        known = ", ".join(each.ref for each in components) or "none"
        raise VideoProductionError(
            f"There is no component {ref!r}. The components are: {known}. Name one of them.", "no-such-component"
        )
    if original.problem is not None:
        raise VideoProductionError(f"{ref} cannot be copied: {original.problem}", "bad-component")
    title = " ".join((name or original.title).split()) or original.title
    place = video_directory(video, workspace) / COMPONENTS_FOLDER
    id = free_slug(slug(title, "component"), lambda each: (place / each).exists())
    partial = place / f".{id}"
    try:
        shutil.rmtree(partial, ignore_errors=True)
        shutil.copytree(original.directory, partial, ignore=lambda _, names: [n for n in names if n.startswith(".")])
        manifest = json.loads(read_atomically(partial / MANIFEST).removeprefix("\ufeff"))
        write_atomically(partial / MANIFEST, f"{compact(tidy({**manifest, 'title': title}))}\n")
        rename(partial, place / id)
    except OSError as error:
        raise VideoProductionError(
            f"{ref} could not be copied to {place / id}: {error}. Check that the folder can be written."
        ) from None
    finally:
        shutil.rmtree(partial, ignore_errors=True)
    return _component("local", place / id)


def components_revision(video: str, workspace: Path | None = None) -> str:
    """Changes whenever a file of a component the video can use does."""
    places = [
        LIBRARY,
        videos_directory(workspace) / COMPONENTS_FOLDER,
        video_directory(video, workspace) / COMPONENTS_FOLDER,
    ]
    files = [
        (path.as_posix(), status.st_size, status.st_mtime_ns)
        for place in places
        for path in sorted(place.rglob("*"))
        if path.is_file() and (status := path.stat())
    ]
    return hashlib.sha256(repr(files).encode("utf-8")).hexdigest()[:16]


def _folders(place: Path) -> list[Path]:
    if not place.is_dir():
        return []
    return sorted(
        (each for each in place.iterdir() if each.is_dir() and not each.name.startswith((".", "_"))),
        key=lambda each: each.name,
    )


def _component(source: str, folder: Path) -> Component:
    """The component in `folder`, whatever is wrong with it."""
    if not re.match(SLUG_PATTERN, folder.name):
        named = slug(folder.name, "component")
        problem = f"Its folder is named {folder.name!r}. Name it in lowercase words joined by dashes, such as {named}."
        return _broken(source, folder, named, {}, problem)
    path = folder / MANIFEST
    try:
        text = read_atomically(path).removeprefix("\ufeff")
    except FileNotFoundError:
        return _broken(source, folder, folder.name, {}, f"There is no {MANIFEST} in {folder}. Write one there.")
    except (OSError, UnicodeDecodeError) as error:
        return _broken(source, folder, folder.name, {}, f"{path} could not be read: {error}.")
    data, problem = _read(text, path)
    if problem is not None:
        return _broken(source, folder, folder.name, data, problem)
    if not (folder / data["entry"]).is_file():
        problem = f"Its entry {data['entry']} is not in {folder}. Write it there, or name the file it is in as `entry`."
    return Component(ref=f"{source}/{folder.name}", directory=folder, problem=problem, **data)


# The same text always reads the same, and an app reads them all each time a video is saved.
@lru_cache(maxsize=512)
def _read(text: str, path: Path) -> tuple[dict[str, Any], str | None]:
    """What the manifest says, with why it is not one when it is not."""
    try:
        return ComponentManifest.model_validate_json(text).model_dump(), None
    except ValidationError as error:
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        problem = f"{path} is not right{f' at {where}' if where else ''}: {first['msg']}. Fix it in the file."
    try:
        data = json.loads(text)
    except ValueError:
        data = None
    return data if isinstance(data, dict) else {}, problem


def _broken(source: str, folder: Path, id: str, data: dict[str, Any], problem: str) -> Component:
    """A component that cannot be used, with as much of what its manifest says as makes sense in a list."""
    kind = data.get("kind")
    title = data.get("title")
    return Component(
        ref=f"{source}/{id}",
        directory=folder,
        format=DOCUMENT_FORMAT,
        kind=kind if kind in ("effect", "transition") else "generator",
        title=title if isinstance(title, str) else folder.name,
        problem=problem,
    )
