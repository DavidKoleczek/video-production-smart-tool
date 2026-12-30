"""Which parts of a video are not as they were in a version. A version is worth saving when any is."""

from pathlib import Path

from video_production.capabilities.versions.store import content, hashes
from video_production.schemas import Version, VideoDocument, VideoPart, VideoProductionError
from video_production.shared.documents import parse_document
from video_production.shared.plans import PLAN, plan_changes, plan_of, without_files
from video_production.shared.store import DOCUMENT

# What of a document is neither drawn nor heard.
NOT_DRAWN = {"title", "meta"}


def changed_parts(directory: Path, version: Version, files: dict[str, bytes]) -> list[VideoPart]:
    """The parts of the video in `directory` that `files`, as `files_now` returns them, have other than `version` does.

    Its title, the files its plan shows, and what of a plan `plan_changes` leaves out, are in none of them, so this can be
    empty when a file is not the same.
    """
    now = hashes(files)
    parts: list[VideoPart] = []
    if now[DOCUMENT] != version.files[DOCUMENT]:
        parts += _in_document(directory, version, files[DOCUMENT])
    if _components(now) != _components(version.files):
        parts.append("components")
    return parts


def _in_document(directory: Path, version: Version, document: bytes) -> list[VideoPart]:
    try:
        was = _parsed(content(directory, version, DOCUMENT))
        now = _parsed(document)
    except (UnicodeDecodeError, VideoProductionError):
        # What one that cannot be read has other than before is not known, and is not to be lost.
        return ["timeline", "plan"]
    parts: list[VideoPart] = []
    if was.model_dump(exclude=NOT_DRAWN) != now.model_dump(exclude=NOT_DRAWN):
        parts.append("timeline")
    if _is_plan_changed(was, now):
        parts.append("plan")
    return parts


def _is_plan_changed(was: VideoDocument, now: VideoDocument) -> bool:
    if was.meta.get(PLAN) == now.meta.get(PLAN):
        return False
    plans = plan_of(was), plan_of(now)
    is_unreadable = any(
        plan is None and PLAN in document.meta for plan, document in zip(plans, (was, now), strict=True)
    )
    return is_unreadable or bool(plan_changes(*map(without_files, plans)))


def _parsed(document: bytes) -> VideoDocument:
    return parse_document(document.decode("utf-8"), DOCUMENT)


def _components(files: dict[str, str]) -> dict[str, str]:
    return {path: name for path, name in files.items() if path != DOCUMENT}
