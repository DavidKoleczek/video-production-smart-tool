"""What the app remembers: the person's settings, the same in every workspace, and of each video where they left it and
the message they are writing about it."""

import contextlib
from pathlib import Path

from pydantic import BaseModel

from video_production.schemas import AppSettings, Draft, Drafts, Reference, VideoProductionError, VideoViewState
from video_production.shared.config import config_directory
from video_production.shared.files import locked, read_atomically, write_atomically
from video_production.shared.store import DATA_FOLDER, data_directory

SETTINGS = "app-settings.json"
VIEW = "view.json"
DRAFT = "draft.json"


def settings_path() -> Path:
    """Where the app's settings are kept: in the platform's per-user config location."""
    return config_directory() / SETTINGS


def read_app_settings(path: Path) -> AppSettings:
    """The settings kept at `path`; the defaults when there are none yet, or they cannot be read."""
    return _read(path, AppSettings)


def save_app_settings(settings: AppSettings, path: Path) -> AppSettings:
    """Keep `settings` at `path`, replacing what was there; the last of several apps to save wins."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        write_atomically(path, settings.model_dump_json(indent=2))
    except OSError as error:
        raise VideoProductionError(
            f"Could not save the app's settings to {path}: {error}. Check that the folder can be written."
        ) from None
    return settings


def read_view(directory: Path) -> VideoViewState:
    """Where the person left the video in `directory`; its start when they never had it open, or it cannot be read."""
    return _read(directory / DATA_FOLDER / VIEW, VideoViewState)


def save_view(view: VideoViewState, directory: Path) -> VideoViewState:
    """Keep where the person is in the video in `directory`."""
    return _save(view, directory, VIEW, "where you are in the video")


def last_viewed(directories: list[Path]) -> Path | None:
    """The one of the videos in `directories` the person had open last, going by when where they were in it was kept;
    None when they had none of them open."""
    kept: list[tuple[float, Path]] = []
    for directory in directories:
        # One never opened has nothing kept, and neither does one deleted meanwhile.
        with contextlib.suppress(OSError):
            kept.append(((directory / DATA_FOLDER / VIEW).stat().st_mtime, directory))
    return max(kept, default=(0, None))[1]


def read_drafts(directory: Path) -> Drafts:
    """The messages the person is writing about the video in `directory`; empty when there are none, or they cannot be
    read."""
    return _read(directory / DATA_FOLDER / DRAFT, Drafts)


def save_draft(draft: Draft, chat: str | None, directory: Path) -> None:
    """Keep the message the person is writing in a chat about the video in `directory`, or in one not started yet when
    None. An empty one is not kept."""
    with locked(data_directory(directory) / DRAFT):
        drafts = read_drafts(directory)
        if chat is None:
            drafts = Drafts(**dict(draft), chats=drafts.chats, marked=drafts.marked)
        elif draft == Draft():
            drafts.chats.pop(chat, None)
        else:
            drafts.chats[chat] = draft
        _save(drafts, directory, DRAFT, "the message you are writing")


def save_marked(frames: list[Reference], directory: Path) -> None:
    """Keep the frames the person marked in the video in `directory` and has not sent, in place of those before."""
    with locked(data_directory(directory) / DRAFT):
        drafts = read_drafts(directory)
        drafts.marked = frames
        _save(drafts, directory, DRAFT, "your marks")


def _save[Model: BaseModel](kept: Model, directory: Path, name: str, what: str) -> Model:
    try:
        write_atomically(data_directory(directory) / name, kept.model_dump_json(indent=2))
    except OSError as error:
        raise VideoProductionError(
            f"Could not save {what} to {directory}: {error}. Check that the folder can be written."
        ) from None
    return kept


def _read[Model: BaseModel](path: Path, model: type[Model]) -> Model:
    try:
        # Read as another app replaces it, or the app would get the defaults and then save them over what was kept.
        return model.model_validate_json(read_atomically(path))
    except (OSError, ValueError):
        return model()
