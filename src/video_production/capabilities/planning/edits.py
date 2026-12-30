"""What a person changed in the plan of a video that no agent was told of yet. The plan as agents know it is kept from the
first such change on, until one is told."""

from pathlib import Path

from video_production.schemas import VideoDocument, VideoPlan
from video_production.shared.files import locked, read_atomically, write_atomically
from video_production.shared.plans import plan_changes, plan_of
from video_production.shared.store import DATA_FOLDER, data_directory

KNOWN = "plan-known.json"


def follow(directory: Path, before: VideoDocument, now: VideoDocument) -> None:
    """Take in that a person changed the document of the video in `directory` from `before` to `now`."""
    was, plan = plan_of(before), plan_of(now)
    # One that was just started has nothing in it that the video does not.
    if was is None or not plan_changes(was, plan):
        return
    path = data_directory(directory) / KNOWN
    with locked(path):
        known = _read(path)
        if plan is None or not plan_changes(known or was, plan):
            path.unlink(missing_ok=True)
        elif known is None:
            _write(path, was)


def unseen(directory: Path, document: VideoDocument) -> list[str]:
    """What the person changed in the plan, each change in words."""
    known = _read(directory / DATA_FOLDER / KNOWN)
    return [] if known is None else plan_changes(known, plan_of(document))


def take(directory: Path, document: VideoDocument) -> tuple[list[str], VideoPlan | None]:
    """`unseen`, for an agent that is told of it now, and the plan as agents knew it until then, for `put_back`."""
    path = data_directory(directory) / KNOWN
    with locked(path):
        known = _read(path)
        path.unlink(missing_ok=True)
    return ([], None) if known is None else (plan_changes(known, plan_of(document)), known)


def put_back(directory: Path, known: VideoPlan | None) -> None:
    """Have what `take` gave be unseen again, as when the agent that was told of it did not finish."""
    if known is not None:
        path = data_directory(directory) / KNOWN
        with locked(path):
            _write(path, known)


def forget(directory: Path) -> None:
    """Take the plan as it is for one that agents know, as after going back to a version."""
    (directory / DATA_FOLDER / KNOWN).unlink(missing_ok=True)


def edits_revision(directory: Path) -> str:
    """Empty when agents know the plan as it is."""
    try:
        return str((directory / DATA_FOLDER / KNOWN).stat().st_mtime_ns)
    except OSError:
        return ""


def _read(path: Path) -> VideoPlan | None:
    try:
        return VideoPlan.model_validate_json(read_atomically(path))
    except (OSError, ValueError):
        return None


def _write(path: Path, plan: VideoPlan) -> None:
    write_atomically(path, f"{plan.model_dump_json(by_alias=True, exclude_defaults=True)}\n")
