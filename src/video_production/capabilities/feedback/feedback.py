"""What the person says about a video: the chats about it. They are kept beside its versions and in none of them, so going
back to a version keeps what was said."""

from collections.abc import Generator
import contextlib
from datetime import UTC, datetime
import hashlib
from pathlib import Path
import secrets

from video_production.schemas import Author, Chat, Chats, Message, Reference, SentMessage, VideoProductionError
from video_production.shared.files import locked, read_atomically, write_atomically, writing
from video_production.shared.store import DATA_FOLDER, data_directory, video_directory

CHATS = "chats.json"
TITLE_LENGTH = 60


def read_chats(video: str, workspace: Path | None = None) -> Chats:
    """The chats about the video, the one written in last first."""
    return _read(video_directory(video, workspace) / DATA_FOLDER / CHATS)


def send_message(
    video: str,
    text: str,
    author: Author,
    chat: str | None = None,
    references: list[Reference] | None = None,
    files: list[str] | None = None,
    run: str | None = None,
    is_answer: bool = False,
    workspace: Path | None = None,
) -> SentMessage:
    """Add a message to a chat about the video, or to a new one when `chat` is None. `files` are what was attached, as the
    message keeps them, and `run` is the run of an agent it goes with."""
    require_something(text, references or [])
    now = datetime.now(UTC).isoformat(timespec="milliseconds")
    message = Message(
        id=_id(),
        at=now,
        author=author,
        text=text,
        references=references or [],
        files=files or [],
        run=run,
        is_answer=is_answer,
    )
    with _changing(video, workspace) as chats:
        if chat is None:
            found = Chat(id=_id(), title=_title(message), at=now)
        else:
            found = chat_named(chats, chat)
            chats.chats.remove(found)
        found.messages.append(message)
        found.at = now
        chats.chats.insert(0, found)
    return SentMessage(chat=found, message=message)


def require_something(text: str, references: list[Reference]) -> None:
    """Raise for a message that says nothing."""
    if not text.strip() and not references:
        raise VideoProductionError("There is nothing to send. Write a message, or point at something.", "empty-message")


def rename_chat(video: str, chat: str, name: str, only_unnamed: bool = False, workspace: Path | None = None) -> Chat:
    """Give a chat about the video another title, and return the chat. With `only_unnamed` one that was given a title
    keeps it."""
    # It shows on one line.
    title = " ".join(name.split())
    if not title:
        raise VideoProductionError("A chat needs a name. Say what to call it, in a few words.", "no-name")
    with _changing(video, workspace) as chats:
        found = chat_named(chats, chat)
        if not (only_unnamed and found.is_named):
            found.title, found.is_named = title, True
    return found


def delete_chat(video: str, chat: str, workspace: Path | None = None) -> Chats:
    """Delete a chat about the video."""
    with _changing(video, workspace) as chats:
        chats.chats.remove(chat_named(chats, chat))
    return chats


def chat_named(chats: Chats, id: str) -> Chat:
    for chat in chats.chats:
        if chat.id == id:
            return chat
    raise VideoProductionError(f"There is no chat {id!r} about this video. It may have been deleted.", "no-such-chat")


def chats_revision(directory: Path) -> str:
    try:
        return hashlib.sha256(read_atomically(directory / DATA_FOLDER / CHATS).encode("utf-8")).hexdigest()[:16]
    except (OSError, ValueError):
        return ""


@contextlib.contextmanager
def _changing(video: str, workspace: Path | None) -> Generator[Chats]:
    path = data_directory(video_directory(video, workspace)) / CHATS
    with locked(path):
        chats = _read(path)
        yield chats
        with writing(path):
            write_atomically(path, f"{chats.model_dump_json(indent=2)}\n")


def _read(path: Path) -> Chats:
    try:
        return Chats.model_validate_json(read_atomically(path))
    except FileNotFoundError:
        return Chats()
    except (OSError, ValueError) as error:
        # Taking it for empty would have the next change write over what is there.
        raise VideoProductionError(
            f"{path} could not be read: {error}. Fix the file, or move it away to start over.", "bad-feedback"
        ) from None


def _title(message: Message) -> str:
    """A chat's title from its first message: the first line in it, or of the notes at its marks, cut at a word."""
    said = [message.text, *(mark.note for reference in message.references for mark in reference.marks)]
    line = next((line.strip() for text in said for line in text.splitlines() if line.strip()), "")
    if not line:
        return f"About {message.references[0].label}"[:TITLE_LENGTH]
    return line if len(line) <= TITLE_LENGTH else f"{line[:TITLE_LENGTH].rsplit(' ', 1)[0]}..."


def _id() -> str:
    return secrets.token_hex(6)
