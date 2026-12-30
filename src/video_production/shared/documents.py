"""A video's document: `video.json` read, checked for its shape, and written, and the one rule for what frame a moment
is."""

from collections.abc import Generator
import contextlib
import hashlib
import json
import math
from pathlib import Path
from typing import Any, NamedTuple

from pydantic import ValidationError

from video_production.schemas import Sequence, VideoDocument, VideoProductionError
from video_production.shared.files import locked, read_atomically, write_atomically, writing
from video_production.shared.store import DOCUMENT, data_directory

# The rates that are written rounded and mean an exact fraction, by the whole rate each is just under.
NTSC = (24, 30, 48, 60, 120)
LINE_WIDTH = 120
# How many of a document's problems a failure names, so a file of another kind does not fill the screen.
PROBLEMS_NAMED = 5


class Kept(NamedTuple):
    """A document as it is on disk."""

    document: VideoDocument
    text: str

    @property
    def revision(self) -> str:
        return revision(self.text)


def exact_rate(fps: float) -> float:
    """The exact rate `fps` stands for: 29.97 is 30000/1001."""
    ntsc = next((whole for whole in NTSC if abs(fps - whole / 1.001) < 0.005), None)
    return fps if ntsc is None else ntsc * 1000 / 1001


def frame_at(time: float, fps: float) -> int:
    """The frame on screen at `time`. Not `round`, which takes 2.5 to 2 where JavaScript's takes it to 3."""
    return math.floor(time * exact_rate(fps) + 0.5)


def length_of(sequence: Sequence | None) -> float:
    """How long a sequence plays: to the end of its last clip."""
    clips = sequence.clips.values() if sequence is not None else ()
    return round(max((clip.start + clip.duration for clip in clips), default=0.0), 6)


def revision(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


@contextlib.contextmanager
def changing(directory: Path) -> Generator[None]:
    """Holds the document of the video in `directory` while the block runs, so what is read there and then written, no
    other process of the tool changes in between."""
    with locked(data_directory(directory) / DOCUMENT):
        yield


def read_document(directory: Path) -> Kept:
    """The document of the video in `directory`, refusing one that does not have the shape of one."""
    path = directory / DOCUMENT
    try:
        text = read_atomically(path)
    except UnicodeDecodeError:
        raise VideoProductionError(f"{path} is not UTF-8 text. Save it again as UTF-8.", "bad-document") from None
    except OSError as error:
        raise VideoProductionError(f"{path} could not be read: {error}.", "bad-document") from None
    return Kept(parse_document(text, str(path)), text)


def document_revision(directory: Path) -> str:
    """The revision of the document of the video in `directory`, whether or not it is right, so a caller who asks what
    changed learns that it did and reads it to learn what is wrong."""
    try:
        return revision(read_atomically(directory / DOCUMENT))
    except (OSError, UnicodeDecodeError):
        return ""


def write_document(directory: Path, document: VideoDocument) -> str:
    """Write the document of the video in `directory`, unless it already says the same, and return its text."""
    text = document_text(document)
    path = directory / DOCUMENT
    with writing(path):
        if not path.is_file() or path.read_bytes() != text.encode("utf-8"):
            write_atomically(path, text)
    return text


def parse_document(text: str, name: str) -> VideoDocument:
    """The document `text` is. A failure calls it `name`, and names each place in it that is not right."""
    # Windows's editors can start a file with a byte order mark, which JSON does not allow.
    text = text.removeprefix("\ufeff")
    try:
        return VideoDocument.model_validate_json(text)
    except ValidationError as error:
        problems = [_problem(each["loc"], each["type"], each["msg"], text) for each in error.errors()]
        more = len(problems) - PROBLEMS_NAMED
        rest = f"\nand {more} more" if more > 0 else ""
        raise VideoProductionError(
            f"{name} is not a video's document:\n{'\n'.join(problems[:PROBLEMS_NAMED])}{rest}\n"
            "Fix each of them in the file. `video-production read-video --help` has the shape of a document.",
            "bad-document",
        ) from None


def document_text(document: VideoDocument) -> str:
    """The document as its file has it: without the fields that are at their defaults."""
    return f"{compact(document_data(document))}\n"


def document_data(document: VideoDocument) -> dict[str, Any]:
    return tidy(document.model_dump(mode="json", by_alias=True, exclude_defaults=True))


def tidy(value: Any) -> Any:
    """`value` with whole floats as integers, so Python and JavaScript write the same digits."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {key: tidy(each) for key, each in value.items()}
    return [tidy(each) for each in value] if isinstance(value, list | tuple) else value


def compact(value: Any, indent: int = 0) -> str:
    """JSON in which whatever fits on one line is on one line, so a clip reads as a row and a diff stays short."""
    flat = json.dumps(value, ensure_ascii=False)
    if len(flat) + indent <= LINE_WIDTH or not isinstance(value, dict | list) or not value:
        return flat
    inside = " " * (indent + 2)
    if isinstance(value, dict):
        rows = [
            f"{inside}{json.dumps(key, ensure_ascii=False)}: {compact(each, indent + 2)}" for key, each in value.items()
        ]
        opening, closing = "{}"
    else:
        rows = [f"{inside}{compact(each, indent + 2)}" for each in value]
        opening, closing = "[]"
    return f"{opening}\n{',\n'.join(rows)}\n{' ' * indent}{closing}"


def _problem(where: tuple[int | str, ...], kind: str, message: str, text: str) -> str:
    """One thing pydantic found, at its place in the file."""
    if kind == "json_invalid":
        return f"- {message}"
    here: Any = json.loads(text)
    parts: list[str] = []
    for part in where:
        if (isinstance(here, dict) and part in here) or (isinstance(here, list) and isinstance(part, int)):
            here = here[part]
            parts.append(str(part))
        elif kind == "missing" and part == where[-1]:
            parts.append(str(part))
        # Any other part is pydantic's name for which kind of content or value it took it for, and not in the file.
    return f"- {'.'.join(parts) or 'the whole of it'}: {message}"
