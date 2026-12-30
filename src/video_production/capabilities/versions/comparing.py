"""What changed in a video since a version, in words for an agent that knew it as it was then."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from video_production.capabilities.versions.parts import changed_parts
from video_production.capabilities.versions.store import files_now, hashes, read_index
from video_production.capabilities.versions.versions import read_version
from video_production.schemas import Sequence, VideoDocument
from video_production.shared.documents import read_document
from video_production.shared.links import read_links
from video_production.shared.plans import PLAN, plan_changes, plan_of
from video_production.shared.store import ASSETS_FOLDER, COMPONENTS_FOLDER, REFERENCES_FOLDER, video_directory

# A longer list says less than looking at the video does.
MOST_CHANGES = 30


def is_changed(video: str, since: str, workspace: Path | None = None) -> bool:
    """Whether anything in the video is not as in its version `since`."""
    directory = video_directory(video, workspace)
    return hashes(files_now(directory)) != read_index(directory).version_or_state(since).files


def is_redrawn(video: str, since: str, workspace: Path | None = None) -> bool:
    """Whether the video looks or sounds other than in its version `since`, and not only its title, its notes, or its
    plan are."""
    directory = video_directory(video, workspace)
    parts = changed_parts(directory, read_index(directory).version_or_state(since), files_now(directory))
    return "timeline" in parts or "components" in parts


def changes_since(video: str, since: str, when: datetime, workspace: Path | None = None) -> list[str]:
    """What is not as it was in the version `since`, which the video was at `when`; empty when all is."""
    directory = video_directory(video, workspace)
    version = read_version(video, since, workspace)
    before, now = version.document, read_document(directory).document
    changes = _of_video(before, now)
    # The main sequence first.
    for id in sorted({**before.sequences, **now.sequences}, key=lambda id: (id != now.main, id)):
        changes += _of_sequence(id, before.sequences.get(id), now.sequences.get(id), now.main)
    was, is_now = _components(version.version.files), _components(hashes(files_now(directory)))
    for name in sorted({**was, **is_now}):
        changes += _change(f"component `local/{name}`", was.get(name), is_now.get(name))
    changes += [f"The file {path} is new." for path in _new_files(directory, ASSETS_FOLDER, when)]
    changes += [f"The reference {path} is new." for path in _new_files(directory, REFERENCES_FOLDER, when)]
    changes += [
        f"The folder {link.folder} is new among the references."
        for link in read_links(directory).values()
        if link.added > when
    ]
    more = len(changes) - MOST_CHANGES
    return changes if more <= 0 else [*changes[:MOST_CHANGES], f"And {more} more. It was at version {since} then."]


def _of_video(before: VideoDocument, now: VideoDocument) -> list[str]:
    changes = []
    if before.title != now.title:
        changes.append(f'It is now called "{now.title}".')
    if (before.canvas, before.fps) != (now.canvas, now.fps):
        changes.append(f"It is now {now.canvas.width} by {now.canvas.height}, {now.fps:g} frames a second.")
    if before.meta.get(PLAN) != now.meta.get(PLAN):
        changes += plan_changes(plan_of(before), plan_of(now))
    return changes


def _of_sequence(id: str, before: Sequence | None, now: Sequence | None, main: str) -> list[str]:
    if before is None or now is None:
        return _change(f"sequence `{id}`", before, now)
    where = "" if id == main else f" in the sequence `{id}`"
    changes = []
    for kind, was, is_now in (
        ("clip", before.clips, now.clips),
        ("transition", before.transitions, now.transitions),
        ("marker", before.markers, now.markers),
        ("track", {each.id: each for each in before.tracks}, {each.id: each for each in now.tracks}),
    ):
        for each in {**was, **is_now}:
            changes += _change(f"{kind} `{each}`{where}", was.get(each), is_now.get(each))
    return changes


def _change(what: str, before: Any, now: Any) -> list[str]:
    if before == now:
        return []
    if before is None:
        return [f"The {what} was added."]
    if now is None:
        return [f"The {what} was removed."]
    fields = _fields(before, now)
    return [f"The {what} was changed{f': {", ".join(fields)}' if fields else ''}."]


def _fields(before: Any, now: Any) -> list[str]:
    """What of a thing in the document is not as it was, by its names there."""
    if not isinstance(before, BaseModel) or not isinstance(now, BaseModel):
        return []
    was, is_now = before.model_dump(by_alias=True), now.model_dump(by_alias=True)
    return [name for name in is_now if was.get(name) != is_now[name]]


def _components(files: dict[str, str]) -> dict[str, dict[str, str]]:
    """The files of each of the video's own components, by the component's name."""
    components: dict[str, dict[str, str]] = {}
    for path, content in files.items():
        folder, _, rest = path.partition("/")
        if folder == COMPONENTS_FOLDER:
            components.setdefault(rest.partition("/")[0], {})[path] = content
    return components


def _new_files(directory: Path, folder: str, when: datetime) -> list[str]:
    """The files that came into `folder` of the video after `when`."""
    found = []
    for path in sorted((directory / folder).rglob("*")):
        inside = path.relative_to(directory / folder)
        if any(part.startswith(".") for part in inside.parts) or not path.is_file():
            continue
        status = path.stat()
        # A copy can keep the time its content was made, and Windows then says when the copy was.
        came = max(status.st_mtime, getattr(status, "st_birthtime", 0))
        if datetime.fromtimestamp(came, UTC) > when:
            found.append(path.relative_to(directory).as_posix())
    return found
