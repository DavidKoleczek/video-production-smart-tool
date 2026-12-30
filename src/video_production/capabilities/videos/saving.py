"""Save a video's document, with what others changed in its file since it was read."""

from collections.abc import Callable
import json
from pathlib import Path
from typing import NamedTuple

from video_production.capabilities.videos.merging import merge
from video_production.schemas import VideoDocument
from video_production.shared.documents import changing, parse_document, read_document, revision, write_document


class Saved(NamedTuple):
    document: VideoDocument
    replaced: VideoDocument
    revision: str
    conflicts: list[str]


def save_document(
    directory: Path,
    document: VideoDocument,
    base: VideoDocument | None,
    before_write: Callable[[str], None] | None = None,
    after_write: Callable[[str], None] | None = None,
) -> Saved:
    """Keep `document` for the video in `directory`. When the file is no longer `base`, which it was made from, what
    changed there meanwhile is kept too, and with no `base` the document replaces what is there."""
    conflicts: list[str] = []
    with changing(directory):
        # Read even when it is replaced whole, so a file that someone broke is refused and left for them to fix.
        kept = read_document(directory)
        if before_write is not None:
            before_write(kept.revision)
        if base is not None and kept.document != base:
            document = _merged(base, document, kept.document, conflicts)
        text = write_document(directory, document)
        new_revision = revision(text)
        if after_write is not None:
            after_write(new_revision)
    return Saved(document, kept.document, new_revision, conflicts)


def _merged(base: VideoDocument, ours: VideoDocument, theirs: VideoDocument, conflicts: list[str]) -> VideoDocument:
    # With every field, so what is missing from one of them was taken out of it, and is not only at its default.
    three = [each.model_dump(mode="json", by_alias=True) for each in (base, ours, theirs)]
    merged = merge(*three, path="", conflicts=conflicts)
    return parse_document(json.dumps(merged), "What the two changes come to")
