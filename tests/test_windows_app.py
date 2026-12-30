"""What the app and the Windows app that started it have to do with each other, with a stand-in for the Windows app."""

from collections.abc import Callable, Iterator
import json
import os
from pathlib import Path
import queue
import socket
import subprocess
import sys
import threading
import time
from typing import Any

import pytest

from video_production import lib
from video_production.capabilities.app import windows_app
from video_production.capabilities.app.app_server import AppServer
from video_production.capabilities.app.view_tools import VIEW_TOOLS
from video_production.schemas import (
    ExportedVideo,
    HotkeyFailure,
    RecordedFiles,
    RecordingProgress,
    VideoProductionError,
)

TIMEOUT_SECONDS = 10
TOKEN = "0f1e2d3c4b5a"
STATE = {"version": "0.5.0", "update": None, "updating": False, "start_at_sign_in": False, "skill": None}
SKILL = {"agents": ["Claude Code", "Codex"], "mode": "copy"}
AGENTS = {
    "home": "C:\\Users\\me",
    "shared": "C:\\Users\\me\\.agents\\skills",
    "agents": [
        {
            "id": "claude-code",
            "name": "Claude Code",
            "folder": "C:\\Users\\me\\.claude\\skills",
            "shares": False,
            "detected": True,
        },
    ],
    "installed": [],
}
# Each tool only the Windows app can answer, with what it is sent, what the Windows app is asked, and what it answers.
ASKED: list[tuple[str, dict[str, Any], dict[str, Any], dict[str, Any]]] = [
    (
        "change_windows_app",
        {"start_at_sign_in": True},
        {"do": "set", "start_at_sign_in": True},
        {**STATE, "start_at_sign_in": True},
    ),
    # A setting that is not given is not sent, so the Windows app leaves it as it is.
    ("change_windows_app", {}, {"do": "set"}, STATE),
    ("check_for_update", {}, {"do": "check_for_update"}, {**STATE, "update": "0.6.0"}),
    ("install_update", {}, {"do": "install_update"}, {**STATE, "update": "0.6.0", "updating": True}),
    (
        "install_agent_provider",
        {"agent_provider": "claude"},
        {"do": "install_agent_provider", "agent_provider": "claude"},
        STATE,
    ),
    (
        "install_skill",
        {"agents": ["claude-code"], "mode": "copy"},
        {"do": "install_skill", "agents": ["claude-code"], "mode": "copy"},
        {**STATE, "skill": SKILL},
    ),
    ("remove_skill", {}, {"do": "remove_skill"}, STATE),
    ("list_skill_agents", {}, {"do": "list_agents"}, AGENTS),
]


class StandIn:
    """Listens as the Windows app does, keeps what it was asked, and answers with `answer`."""

    def __init__(self) -> None:
        self.asked: list[dict[str, Any]] = []
        self.answer: Any = {"ok": True, "state": STATE}
        self._listener = socket.create_server(("127.0.0.1", 0))
        self.port = int(self._listener.getsockname()[1])
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        while True:
            try:
                connection, _ = self._listener.accept()
            except OSError:
                return
            with connection, connection.makefile("rwb") as lines:
                self.asked.append(json.loads(lines.readline()))
                answer = self.answer if isinstance(self.answer, str) else json.dumps(self.answer)
                lines.write(answer.encode() + b"\n")

    def close(self) -> None:
        self._listener.close()


@pytest.fixture
def stand_in(monkeypatch: pytest.MonkeyPatch) -> Iterator[StandIn]:
    """A stand-in for the Windows app, told to the next app server made, as the Windows app tells the one it starts."""
    app = StandIn()
    monkeypatch.setenv(windows_app.PORT_VARIABLE, str(app.port))
    monkeypatch.setenv(windows_app.TOKEN_VARIABLE, TOKEN)
    yield app
    app.close()


def call(app: AppServer, tool: str, **arguments: Any) -> dict[str, Any]:
    """What the app's page gets for a call of `tool`."""
    found = next(each for each in VIEW_TOOLS if each.name == tool)
    return found.call(app.showing, arguments).model_dump(mode="json")


def refused(app: AppServer, tool: str, **arguments: Any) -> tuple[str, str | None]:
    with pytest.raises(VideoProductionError) as failure:
        call(app, tool, **arguments)
    return str(failure.value), failure.value.reason


def test_the_app_reads_and_changes_the_windows_app_that_started_it_with_its_token(stand_in: StandIn) -> None:
    app = lib.app_server()
    left = {windows_app.PORT_VARIABLE, windows_app.TOKEN_VARIABLE} & set(os.environ)
    # One started any other way, as by an agent, or told half of where it listens.
    os.environ[windows_app.PORT_VARIABLE] = str(stand_in.port)
    alone = lib.app_server()

    read = call(app, "read_windows_app")
    nothing = call(alone, "read_windows_app")
    answers, refusals = [], []
    for tool, arguments, _, answer in ASKED:
        stand_in.answer = {"ok": True, "agents": answer} if answer is AGENTS else {"ok": True, "state": answer}
        answers.append(call(app, tool, **arguments))
        refusals.append(refused(alone, tool, **arguments))

    # Nothing the server starts inherits what reaches the Windows app.
    assert left == set()
    assert (read, nothing) == ({"windows_app": STATE}, {"windows_app": None})
    assert answers == [answer for *_, answer in ASKED]
    assert all("is not what started this server" in message for message, _ in refusals)
    assert {reason for _, reason in refusals} == {"no-windows-app"}
    assert stand_in.asked == [{"token": TOKEN, "do": "state"}, *({"token": TOKEN, **asked} for _, _, asked, _ in ASKED)]


def test_what_keeps_the_windows_app_from_answering_is_said(stand_in: StandIn) -> None:
    app = lib.app_server()
    stand_in.answer = {"ok": False, "error": "Stop the recording first."}
    refusal = refused(app, "install_update")
    unread = []
    for answer in ("", "not json", "[]", '{"ok": true}', '{"ok": true, "state": {"version": 1}}'):
        stand_in.answer = answer
        unread += [refused(app, "read_windows_app"), refused(app, "list_skill_agents")]
    stand_in.close()
    gone, _ = refused(app, "check_for_update")

    assert refusal == ("Stop the recording first.", None)
    assert unread == [(windows_app.UNREADABLE, None)] * len(unread)
    assert "did not answer" in gone


class Made:
    """A recording that only says it is one, and takes until `close` to be made smaller once it is stopped."""

    video = "city-tour"

    def __init__(self, directory: Path, shrinks: bool = False) -> None:
        self.directory = directory
        self.stopping = threading.Event()
        self._ended = threading.Event()
        self._shrinks = shrinks

    def progress(self) -> RecordingProgress:
        return RecordingProgress(seconds=1, level=0, has_ended=self._ended.is_set())

    def stop(self) -> RecordedFiles:
        self.stopping.set()
        if not self._shrinks:
            self._ended.set()
        self._ended.wait(TIMEOUT_SECONDS)
        return RecordedFiles(files=[], duration=1)

    def close(self) -> None:
        self._ended.set()


@pytest.fixture
def following(stand_in: StandIn, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Callable[..., Any]]:
    """Has an app wait on the Windows app, and returns what writes to it, what it was told, and what waits."""
    reading, writing = os.pipe()
    monkeypatch.setattr(windows_app, "take_commands", lambda: os.fdopen(reading, "rb"))
    monkeypatch.setattr(windows_app, "FOLLOW_SECONDS", 0.01)
    commands = os.fdopen(writing, "wb", buffering=0)

    def follow() -> tuple[AppServer, Any, Callable[[], dict[str, bool]], threading.Thread]:
        app = lib.app_server(tmp_path)
        told: queue.Queue[str] = queue.Queue()
        waiting = threading.Thread(target=app.wait, args=(told.put,), daemon=True)
        waiting.start()
        return app, commands, lambda: json.loads(told.get(timeout=TIMEOUT_SECONDS)), waiting

    yield follow
    commands.close()


def test_the_windows_app_is_told_of_a_recording_and_stops_it(following: Callable[..., Any], tmp_path: Path) -> None:
    app, commands, told, waiting = following()
    slow = Made(tmp_path, shrinks=True)
    app.showing.recordings = [slow]
    began = told()
    # Twice, as by a person who sees that it still goes on.
    commands.write(b"stop-recording\nstop-recording\n")
    assert slow.stopping.wait(TIMEOUT_SECONDS)
    # It is still heard while the files are made smaller, which it does not wait for.
    commands.close()
    waiting.join(TIMEOUT_SECONDS)
    left = waiting.is_alive()
    app.close()

    assert (began, left) == ({"recording": True, "exporting": False}, False)
    assert slow.progress().has_ended
    assert app.showing.hotkey_failure is None


def test_why_a_recording_was_not_stopped_from_outside_shows_in_the_app(tmp_path: Path) -> None:
    app = lib.app_server(tmp_path)
    made = Made(tmp_path)

    def fail() -> RecordedFiles:
        raise VideoProductionError("The disk is full.", "recording-not-saved")

    made.stop = fail
    app.showing.recordings = [made]
    app.showing.stop_from_outside()

    expected = HotkeyFailure(number=1, video=None, message="The disk is full.", reason="recording-not-saved")
    assert app.showing.hotkey_failure == expected


def test_the_windows_app_is_told_of_an_export(
    following: Callable[..., Any], video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    done = threading.Event()

    def export(video: str, on_progress: Callable[[float], None], **asked: Any) -> ExportedVideo:
        on_progress(0)
        done.wait(TIMEOUT_SECONDS)
        raise VideoProductionError("The disk is full.", "export-failed")

    monkeypatch.setattr(lib, "export_video", export)
    app, _, told, _ = following()
    call(app, "start_export", video=video)
    began = told()
    done.set()
    ended = told()
    app.close()

    assert began == {"recording": False, "exporting": True}
    assert ended == {"recording": False, "exporting": False}


def test_the_app_closes_without_waiting_for_a_press_of_the_hotkey_to_make_files_smaller(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = lib.app_server(tmp_path)
    slow = Made(tmp_path, shrinks=True)
    app.showing.recordings = [slow]
    app.showing.hotkey.start()
    pressing = threading.Thread(target=app.showing.press_hotkey, daemon=True)
    listening = app.showing.hotkey._listening
    assert listening is not None
    # As the thread of the real one, which ends once what a press started has.
    close = listening.close
    monkeypatch.setattr(listening, "close", lambda: (pressing.join(TIMEOUT_SECONDS), close()))
    pressing.start()
    assert slow.stopping.wait(TIMEOUT_SECONDS)
    began = time.monotonic()
    app.close()

    assert not pressing.is_alive()
    assert time.monotonic() - began < TIMEOUT_SECONDS / 2


@pytest.mark.serve
@pytest.mark.usefixtures("stand_in")
def test_the_app_ends_by_itself_once_the_windows_app_closes_its_stdin(tmp_path: Path) -> None:
    command = [sys.executable, "-m", "video_production.cli", "app", "--workspace", str(tmp_path)]
    process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    assert process.stdout is not None
    assert process.stdin is not None
    with process:
        url = process.stdout.readline()
        with pytest.raises(subprocess.TimeoutExpired):
            process.wait(0.5)
        process.stdin.close()
        code = process.wait(TIMEOUT_SECONDS)

    assert (url.startswith("http://127.0.0.1:"), code) == (True, 0)
