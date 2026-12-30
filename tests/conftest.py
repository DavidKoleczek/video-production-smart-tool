from collections.abc import Callable
from pathlib import Path
import shutil
import subprocess
import sys
from types import SimpleNamespace
from typing import Any

import imageio_ffmpeg
import pytest

from video_production import lib
from video_production.capabilities.app import hotkey
from video_production.schemas import Author, Clip, MediaContent, VideoDocument
from video_production.shared import ffmpeg, trash


@pytest.fixture(autouse=True)
def config_directory(monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The per-user config location every test sees, so none reads or writes the app settings of whoever runs it."""
    config = tmp_path_factory.mktemp("config")
    monkeypatch.setenv("APPDATA", str(config))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(config))
    if sys.platform == "darwin":
        monkeypatch.setenv("HOME", str(config))
    return config


@pytest.fixture(autouse=True)
def trashed(monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The trash every test sees, a folder with what was deleted in it, so none fills that of whoever runs it."""
    folder = tmp_path_factory.mktemp("trash")

    def send(path: Path) -> None:
        shutil.move(path, folder / path.name)

    monkeypatch.setattr(trash, "send", send)
    return folder


class SystemKeys:
    """The system's hotkeys, each given to the first that asks: an app, or one of the `others` running."""

    def __init__(self) -> None:
        self.others: set[str] = set()
        self._taken: dict[hotkey.Keys, Callable[[], None]] = {}

    def listen(self, keys: hotkey.Keys, press: Callable[[], None]) -> SimpleNamespace:
        is_refused = keys in self._taken or keys in {hotkey.parsed(each) for each in self.others}
        if not is_refused:
            self._taken[keys] = press

        def close() -> None:
            if not is_refused:
                del self._taken[keys]

        return SimpleNamespace(is_refused=is_refused, close=close)

    def press(self, text: str) -> bool:
        """Press the keys `text` names, and return whether an app had them."""
        keys = hotkey.parsed(text)
        pressed = self._taken.get(keys) if keys else None
        if pressed is not None:
            pressed()
        return pressed is not None


@pytest.fixture(autouse=True)
def system_keys(monkeypatch: pytest.MonkeyPatch) -> SystemKeys:
    """The hotkeys every test sees, so none takes any from whoever runs it."""
    system = SystemKeys()
    monkeypatch.setattr(hotkey, "is_supported", lambda: True)
    monkeypatch.setattr(hotkey, "listen", system.listen)
    return system


@pytest.fixture
def video(tmp_path: Path) -> str:
    """The id of a blank video in the workspace `tmp_path`."""
    return lib.create_video(title="City tour", workspace=tmp_path).id


@pytest.fixture
def probed(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The names of the files that were read, in order, each found to be 4 seconds of footage, so no ffmpeg starts."""
    read: list[str] = []

    def probe(path: Path, still: bool = False) -> ffmpeg.Probe:
        read.append(path.name)
        return ffmpeg.Probe(duration=None if still else 4, width=640, height=360, has_audio=not still)

    monkeypatch.setattr(ffmpeg, "probe", probe)
    return read


@pytest.fixture
def city(tmp_path: Path, video: str) -> Path:
    """The folder of the blank video."""
    return tmp_path / ".video-production" / video


def add_clip(document: VideoDocument, id: str, start: float, duration: float, track: str = "video-1") -> Clip:
    """Put a clip of assets/city.mp4 in the document's main sequence."""
    clip = Clip(
        track=track, start=start, duration=duration, content=MediaContent(type="media", asset="assets/city.mp4")
    )
    document.sequences["main"].clips[id] = clip
    return clip


def with_plan(document: VideoDocument, *sections: dict[str, Any], **other: Any) -> None:
    """Give the document a plan with these sections, as someone writes it in the file."""
    plan: dict[str, Any] = {"sections": list(sections), **other}
    document.meta["plan"] = plan


def plan_by_person(video: str, workspace: Path, *sections: dict[str, Any], **other: Any) -> None:
    """Change the plan of the video to `with_plan` as a person does in the app."""
    read = lib.read_video(video, workspace).document
    edited = read.model_copy(deep=True)
    with_plan(edited, *sections, **other)
    lib.save_video(video, edited, read, workspace, Author(kind="person"))


def change(video: str, workspace: Path, edit: Callable[[VideoDocument], object]) -> VideoDocument:
    """Have `edit` change the video's document, and save it."""
    document = lib.read_video(video, workspace).document
    edit(document)
    return lib.save_video(video, document, workspace=workspace).document


def make_media(path: Path, arguments: list[str]) -> Path:
    """Have ffmpeg make the file at `path` from `arguments`, its inputs and how to write them."""
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", *arguments, str(path)],
        stdin=subprocess.DEVNULL,
        check=True,
    )
    return path
