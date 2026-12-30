from array import array
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise
import json
import math
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from typing import Any, cast

from conftest import SystemKeys, make_media
import pytest
from typer.testing import CliRunner

from video_production import lib
from video_production.capabilities.app import hotkey, previews
from video_production.capabilities.app.app_server import AppServer
from video_production.capabilities.app.view_tools import VIEW_TOOLS
from video_production.capabilities.recording import recorder_process, recording
from video_production.capabilities.recording.detached import Detached
from video_production.capabilities.recording.landing import Part, Shrinking, land, parts_directory
from video_production.capabilities.recording.levels import level_of
from video_production.capabilities.recording.recorder import RecorderReport
from video_production.cli import app as cli
from video_production.schemas import (
    AppSettings,
    RecordedFile,
    RecordedFiles,
    RecordingDevice,
    RecordingMonitor,
    RecordingPick,
    RecordingProgress,
    RecordingSources,
    RecordingWindow,
    ToolRun,
    VideoProductionError,
)
from video_production.shared import ffmpeg

on_windows = pytest.mark.skipif(sys.platform != "win32", reason="recording only works on Windows")
RECORDED = RecordedFiles(
    files=[
        RecordedFile(path="assets/recordings/demo/monitor-1.mp4", kind="monitor", duration=2),
        RecordedFile(
            path="assets/recordings/demo/game.mp4", kind="window", duration=1, ended_by="The window was closed."
        ),
    ],
    duration=2,
)
# A window that changes four times a second, all of them at the same moment. It is too transparent to be seen, lets clicks through, and is one Windows
# never makes active, so it does not disturb whoever runs the test. It is recorded as if it was not transparent.
WINDOW = """
import ctypes, sys, time
from ctypes import wintypes
user32, gdi32 = ctypes.WinDLL("user32"), ctypes.WinDLL("gdi32")
user32.GetDC.restype = gdi32.GetStockObject.restype = ctypes.c_void_p
APP_WINDOW, NO_ACTIVATE, LAYERED, CLICKS_GO_THROUGH = 0x40000, 0x8000000, 0x80000, 0x20
style = APP_WINDOW | NO_ACTIVATE | LAYERED | CLICKS_GO_THROUGH
window = user32.CreateWindowExW(style, "STATIC", sys.argv[1], 0x80000000, 40, 40, 401, 301, None, None, None, None)
user32.SetLayeredWindowAttributes(window, 0, 1, 2)
user32.ShowWindow(window, 4)
face, message = wintypes.RECT(0, 0, 401, 301), wintypes.MSG()
for _ in range(80):
    turn = int(time.time() * 4)
    while user32.PeekMessageW(ctypes.byref(message), None, 0, 0, 1):
        user32.DispatchMessageW(ctypes.byref(message))
    # Stock brushes: 0 is white, and 4 is black.
    brush = ctypes.c_void_p(gdi32.GetStockObject(0 if turn % 2 else 4))
    user32.FillRect(ctypes.c_void_p(user32.GetDC(window)), ctypes.byref(face), brush)
    time.sleep(max(0, (turn + 1) / 4 - time.time()))
"""


class Made:
    """A recording that only says it is one."""

    def __init__(self, video: str, directory: Path, asked: dict[str, Any]) -> None:
        self.video = video
        self.directory = directory
        self.asked = asked
        self.failure: VideoProductionError | None = None
        self.has_ended = False
        self.was_closed = False

    def progress(self) -> RecordingProgress:
        return RecordingProgress(seconds=1.5, level=0.25, has_ended=self.has_ended)

    def wait(self, seconds: float | None = None) -> bool:
        return True

    def stop(self) -> RecordedFiles:
        self.has_ended = True
        if self.failure:
            raise self.failure
        return RECORDED

    def close(self) -> None:
        self.has_ended = self.was_closed = True


@pytest.fixture
def made(monkeypatch: pytest.MonkeyPatch, city: Path) -> list[Made]:
    """The recordings that were started, none of which records."""
    started: list[Made] = []

    def start(video: str, workspace: Path, **asked: Any) -> Made:
        started.append(Made(video, city, asked))
        return started[-1]

    monkeypatch.setattr(lib, "start_recording", start)
    return started


def call(app: AppServer, tool: str, **arguments: Any) -> dict[str, Any]:
    """What the app's page gets for a call of `tool`."""
    found = next(each for each in VIEW_TOOLS if each.name == tool)
    return found.call(app.showing, arguments).model_dump(mode="json")


def test_the_app_makes_one_recording_at_a_time_and_gives_each_once(
    tmp_path: Path, video: str, city: Path, made: list[Made]
) -> None:
    app = lib.app_server(tmp_path)

    before = call(app, "read_recording")
    started = call(app, "start_recording", video=video, monitors=[1, 2], windows=["11"], name="demo", sound=True)
    with pytest.raises(VideoProductionError) as again:
        call(app, "start_recording", video=video, monitors=[1], sound=True)
    stopped = call(app, "stop_recording")
    with pytest.raises(VideoProductionError) as late:
        call(app, "stop_recording")
    # One that ended by itself waits with the one before it, and does not keep the next from starting.
    call(app, "start_recording", video=video, windows=["11"], sound=False)
    made[-1].has_ended = True
    third = call(app, "start_recording", video=video, monitors=[1], sound=True)
    taken = [call(app, "take_recording", video=video)["recorded"] for _ in range(3)]
    left = call(app, "read_recording")
    made[-1].failure = VideoProductionError("The disk is full.", "recording-not-saved")
    with pytest.raises(VideoProductionError) as unsaved:
        call(app, "stop_recording")
    emptied = call(app, "read_recording")
    quality = {"quality": "smaller", "fps": 30, "size": 1080, "shrink": True, "pointer": False}
    call(app, "start_recording", video=video, monitors=[2], sound=True, microphone="desk", camera="webcam", **quality)
    app.close()

    assert (before["video"], before["waiting"]) == (None, [])
    assert (started["video"], started["waiting"], started["progress"]["level"]) == (video, [], 0.25)
    assert (again.value.reason, late.value.reason) == ("already-recording", "not-recording")
    assert (stopped["video"], stopped["waiting"]) == (None, [str(city)])
    assert (third["video"], third["waiting"]) == (video, [str(city)] * 2)
    assert taken == [RECORDED.model_dump(), RECORDED.model_dump(), None]
    assert (left["video"], left["waiting"]) == (video, [])
    assert (unsaved.value.reason, emptied["video"], emptied["waiting"]) == ("recording-not-saved", None, [])
    assert [(each.asked["name"], each.asked["monitors"], each.asked["windows"]) for each in made] == [
        ("demo", [1, 2], ["11"]),
        (None, [], ["11"]),
        (None, [1], []),
        (None, [2], []),
    ]
    assert [(each.asked["microphone"], each.asked["camera"]) for each in made[-2:]] == [
        (None, None),
        ("desk", "webcam"),
    ]
    assert [(made[at].asked["quality"], made[at].asked["pointer"]) for at in (0, -1)] == [
        ("high", True),
        ("smaller", False),
    ]
    assert made[-1].asked.items() >= quality.items()
    # The app does not wait for one to be made smaller as it closes.
    assert [each.was_closed for each in made] == [False] * 3 + [True]
    assert all(each.has_ended for each in made)


def test_the_hotkey_records_what_was_picked_last_into_the_video_seen_last_and_stops_it(
    tmp_path: Path, video: str, city: Path, made: list[Made], monkeypatch: pytest.MonkeyPatch, system_keys: SystemKeys
) -> None:
    monkeypatch.setattr(hotkey, "HOLD_SECONDS", 0.05)
    keys = AppSettings().record_hotkey
    assert keys is not None
    windows: list[RecordingWindow] = []

    def show(id: str, program: str, is_minimized: bool = False) -> None:
        windows.append(
            RecordingWindow(id=id, title=id, program=program, width=800, height=600, is_minimized=is_minimized),
        )

    monitors = [RecordingMonitor(number=number, width=800, height=600, is_main=number == 1) for number in (1, 2)]
    microphones = [RecordingDevice(id=name, name=name) for name in ("headset", "desk")]
    monkeypatch.setattr(
        lib,
        "list_recording_sources",
        lambda: RecordingSources(windows=windows, monitors=monitors, microphones=microphones),
    )
    app = lib.app_server(tmp_path)
    app.showing.hotkey.start()

    def save(*picks: RecordingPick, record_hotkey: str | None = keys, microphone: str | None = None) -> None:
        settings = AppSettings(
            record_picks=list(picks),
            record_sound=False,
            record_pointer=False,
            record_hotkey=record_hotkey,
            record_microphone=microphone,
            record_quality="highest",
            record_fps=30,
            record_size=720,
            record_shrink=True,
        )
        call(app, "save_app_settings", settings=settings.model_dump(mode="json"))

    def press_twice() -> None:
        """Start one and stop it, or fail to twice."""
        assert [system_keys.press(keys), system_keys.press(keys)] == [True, True]

    def failure() -> tuple[int, str | None, str | None]:
        read = call(app, "read_recording")["hotkey_failure"]
        return read["number"], read["video"], read["reason"]

    def problem(hold: bool = False) -> str | None:
        return call(app, "read_app_hotkey", hold=hold)["problem"]

    save(RecordingPick(monitor=2))
    system_keys.press(keys)
    unseen = failure()
    call(app, "read_changes", video=video)
    save()
    system_keys.press(keys)
    unpicked = failure()
    save(RecordingPick(monitor=2))
    system_keys.press(keys)
    going = call(app, "read_recording")
    system_keys.press(keys)
    stopped = call(app, "read_recording")
    show("11", "game")
    save(RecordingPick(window="11", program="game"))
    press_twice()
    # It was opened again, and another program's window has its id.
    windows.clear()
    show("11", "mail")
    show("12", "game")
    press_twice()
    # Of several, those that are left are recorded, each once, also one that has to be opened for it.
    show("14", "notes", is_minimized=True)
    save(
        RecordingPick(monitor=2),
        RecordingPick(window="12", program="game"),
        RecordingPick(monitor=1),
        RecordingPick(monitor=3),
        RecordingPick(window="7", program="mail"),
        RecordingPick(window="11", program="mail"),
        RecordingPick(window="14", program="notes"),
    )
    press_twice()
    save(microphone="desk")
    press_twice()
    # The default is recorded in place of one that is not connected, and a camera only when there is one.
    save(RecordingPick(monitor=1), microphone="gone")
    press_twice()
    save(RecordingPick(window="11", program="game"))
    show("13", "game")
    press_twice()
    # Neither is a microphone alone recorded in place of what is closed.
    save(RecordingPick(window="11", program="game"), microphone="desk")
    press_twice()
    closed = failure()

    # While the person types other keys, the ones there are do nothing. They come back by themselves.
    problem(hold=True)
    held_off = system_keys.press(keys)
    until = time.monotonic() + 10
    while not system_keys.press(keys):
        assert time.monotonic() < until
        time.sleep(0.01)
    system_keys.others = {"Alt+F7"}
    problems: list[str | None] = []
    for text in ("Ctrl+C", "Alt+F7", "Ctrl+Shift+R", None):
        save(record_hotkey=text)
        problems.append(problem())
    save(record_hotkey="Alt+F7")
    system_keys.others = set()
    problems.append(problem())
    let_go, taken = system_keys.press(keys), system_keys.press("Alt+F7")
    app.close()

    quality = {"quality": "highest", "fps": 30, "size": 720, "shrink": True}
    always = {"sound": False, "pointer": False, "camera": None, **quality}
    assert (unseen, unpicked) == ((1, None, "nothing-picked"), (2, video, "nothing-picked"))
    assert (going["video"], going["hotkey_failure"]["number"]) == (video, 2)
    assert (stopped["video"], stopped["waiting"]) == (None, [str(city)])
    assert [(each.video, each.asked) for each in made] == [
        (video, {"windows": windows, "monitors": monitors, "microphone": microphone, **always})
        for windows, monitors, microphone in (
            ([], [2], None),
            (["11"], [], None),
            (["12"], [], None),
            (["12", "11", "14"], [1, 2], None),
            ([], [], "desk"),
            ([], [1], "headset"),
        )
    ]
    assert closed == (6, video, "pick-gone")
    assert held_off is False
    assert problems == ["not-a-hotkey", "taken", None, None, None]
    assert (let_go, taken, system_keys.press("Alt+F7")) == (False, True, False)


@pytest.mark.hotkey
@pytest.mark.skipif(sys.platform != "win32", reason="Only Windows gives hotkeys")
def test_windows_gives_keys_to_the_first_that_takes_them_and_sends_it_each_press_until_it_lets_go() -> None:
    assert sys.platform == "win32"
    import ctypes

    from video_production.capabilities.app.windows_hotkey import WindowsListening

    # Keys no keyboard has, pressed with no modifiers, so nothing the person is doing is disturbed.
    keys = hotkey.parsed("F24")
    assert keys is not None
    pressed: queue.Queue[str] = queue.Queue()
    first = WindowsListening(keys, lambda: pressed.put("first"))
    second = WindowsListening(keys, lambda: pressed.put("second"))
    for released in (0, 2):
        ctypes.WinDLL("user32").keybd_event(keys.key, 0, released, 0)
    heard = pressed.get(timeout=10)
    second.close()
    first.close()
    third = WindowsListening(keys, lambda: pressed.put("third"))
    third.close()

    assert (heard, pressed.empty()) == ("first", True)
    assert (first.is_refused, second.is_refused, third.is_refused) == (False, True, False)


class On:
    """A camera and a microphone that only says it is one."""

    def __init__(self, id: str) -> None:
        self.id = id
        self.is_on = True
        self.fails = False

    def picture(self) -> bytes | None:
        if self.fails:
            raise VideoProductionError("It is in use.", "camera-unavailable")
        return b"picture"

    def level(self) -> float:
        if self.fails:
            raise VideoProductionError("It was unplugged.", "microphone-unavailable")
        return 0.5

    def close(self) -> None:
        self.is_on = False


def test_a_camera_is_on_while_a_page_looks_at_it_and_goes_to_the_recording(
    tmp_path: Path, video: str, made: list[Made], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(previews, "UNSEEN_SECONDS", 0.1)
    opened: list[On] = []

    def open_camera(camera: str) -> On:
        opened.append(On(camera))
        return opened[-1]

    monkeypatch.setattr(lib, "open_recording_camera", open_camera)
    app = lib.app_server(tmp_path)

    def see(camera: str | None) -> str | None:
        return call(app, "see_recording_camera", camera=camera)["picture"]

    def record(camera: str | None) -> Any:
        """What was recorded as the camera."""
        call(app, "start_recording", video=video, monitors=[1], sound=True, camera=camera)
        while_recording = see("desk")
        call(app, "stop_recording")
        assert while_recording is None
        return made[-1].asked["camera"]

    pictures = [see("desk"), see("desk"), see("door"), see(None)]
    first = [(each.id, each.is_on) for each in opened]
    see("desk")
    recorded = record("desk")
    see("desk")
    other = record("door")
    see("desk")
    without = record(None)
    after = [each.is_on for each in opened[2:]]
    see("desk")
    opened[-1].fails = True
    with pytest.raises(VideoProductionError) as failed:
        see("desk")
    again = see("desk")
    until = time.monotonic() + 10
    while opened[-1].is_on and time.monotonic() < until:
        time.sleep(0.01)
    left = opened[-1].is_on
    see("desk")
    app.close()

    assert pictures == ["data:image/jpeg;base64,cGljdHVyZQ=="] * 3 + [None]
    assert first == [("desk", False), ("door", False)]
    # The one that is on goes to the recording as it is, unless that is with another or none.
    assert (recorded, other, without) == (opened[2], "door", None)
    assert after == [True, False, False]
    assert (failed.value.reason, again, left) == ("camera-unavailable", pictures[0], False)
    assert opened[-1].is_on is False


def test_a_microphone_is_listened_to_while_a_page_shows_how_loud_it_is_and_not_while_recording(
    tmp_path: Path, video: str, made: list[Made], monkeypatch: pytest.MonkeyPatch
) -> None:
    opened: list[On] = []

    def open_microphone(microphone: str) -> On:
        opened.append(On(microphone))
        return opened[-1]

    monkeypatch.setattr(lib, "open_recording_microphone", open_microphone)
    app = lib.app_server(tmp_path)

    def hear(microphone: str | None) -> float | None:
        return call(app, "hear_recording_microphone", microphone=microphone)["level"]

    levels = [hear("desk"), hear("desk"), hear("headset"), hear(None)]
    first = [(each.id, each.is_on) for each in opened]
    hear("desk")
    call(app, "start_recording", video=video, monitors=[1], sound=True, microphone="desk")
    while_recording = hear("desk"), opened[-1].is_on
    call(app, "stop_recording")
    hear("desk")
    opened[-1].fails = True
    with pytest.raises(VideoProductionError) as failed:
        hear("desk")
    unplugged = opened[-1].is_on
    again = hear("desk")
    app.close()

    assert levels == [0.5, 0.5, 0.5, None]
    assert first == [("desk", False), ("headset", False)]
    assert made[-1].asked["microphone"] == "desk"
    assert while_recording == (None, False)
    assert (failed.value.reason, unplugged, again) == ("microphone-unavailable", False, 0.5)
    assert (len(opened), opened[-1].is_on) == (5, False)


@pytest.mark.parametrize(("decibels", "level"), [(0, 1), (3, 1), (-30, 0.5), (-60, 0), (-math.inf, 0)])
def test_a_level_goes_from_the_quietest_that_shows_to_the_loudest_there_is(decibels: float, level: float) -> None:
    assert level_of(decibels) == level


def test_the_command_prints_the_files(tmp_path: Path, video: str, made: list[Made]) -> None:
    what = ["--monitor", "1", "--window", "game", "--monitor", "2", "--name", "demo", "--microphone", "default"]
    made_as = ["--quality", "highest", "--fps", "30", "--size", "1080", "--shrink"]
    arguments = ["record", "--video", video, *what, *made_as, "--workspace", str(tmp_path)]

    done = CliRunner().invoke(cli, arguments)

    assert (done.exit_code, done.stdout.splitlines()) == (0, [each.path for each in RECORDED.files])
    assert "demo/game.mp4 ended early. The window was closed." in done.stderr
    asked = made[0].asked
    assert (asked["monitors"], asked["windows"], asked["name"]) == ([1, 2], ["game"], "demo")
    assert (asked["microphone"], asked["camera"]) == ("default", None)
    assert (asked["quality"], asked["fps"], asked["size"], asked["shrink"]) == ("highest", 30, 1080, True)
    assert json.loads(CliRunner().invoke(cli, [*arguments, "--json"]).stdout) == RECORDED.model_dump()


def test_a_page_is_recorded_by_itself_from_the_tab_its_session_is_on(
    tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    ran: list[list[str]] = []
    said = {
        "session list --json": {"data": {"sessions": ["demo"]}},
        "--session demo tab list --json": {
            "data": {"tabs": [{"active": False, "targetId": "A"}, {"active": True, "targetId": "B"}]}
        },
    }

    def run_tool(_: str, arguments: list[str], **__: object) -> ToolRun:
        ran.append(arguments)
        answer = said.get(" ".join(arguments))
        return ToolRun(exit_code=0, output=json.dumps(answer) if answer else "ws://127.0.0.1:9222/devtools/browser/C\n")

    asked: list[recording.RecorderRequest] = []
    monkeypatch.setenv("VIDEO_PRODUCTION_RUN", "city-tour/one")
    monkeypatch.setattr(lib.tools_module, "run_tool", run_tool)
    monkeypatch.setattr(recording, "_check_can_record", lambda: None)
    monkeypatch.setattr(
        recording, "Recording", lambda video, request, _: asked.append(request) or Made(video, tmp_path, {})
    )
    arguments = ["record", "--video", video, "--workspace", str(tmp_path), "--detach", "--web"]

    done = CliRunner().invoke(cli, [*arguments, "demo", "--no-pointer", "--no-sound"])
    before = len(ran)
    elsewhere = CliRunner().invoke(cli, [*arguments, "other"])
    asked_of_other = ran[before:]
    together = CliRunner().invoke(cli, [*arguments, "demo", "--monitor", "1"])

    assert (done.exit_code, done.stdout) == (0, "")
    [request] = asked
    [source] = request.sources
    assert (source.kind, source.sound, request.pointer, request.run) == ("web", False, False, "city-tour/one")
    assert source.page is not None
    assert (source.page.browser, source.page.tab) == ("ws://127.0.0.1:9222/devtools/browser/C", "B")
    # Asking it anything else would start it.
    assert asked_of_other == [["session", "list", "--json"]]
    reasons = [
        each.exception.reason for each in (elsewhere, together) if isinstance(each.exception, VideoProductionError)
    ]
    assert reasons == ["no-such-page", "bad-arguments"]


def test_a_detached_recording_is_left_to_be_stopped_by_another_command(
    tmp_path: Path, video: str, city: Path, made: list[Made]
) -> None:
    on = ["--video", video, "--workspace", str(tmp_path)]

    started = CliRunner().invoke(cli, ["record", "--monitor", "1", "--detach", *on])
    never = CliRunner().invoke(cli, ["stop-recording", *on])
    recorder = Detached(city)
    recorder.hold()
    with ThreadPoolExecutor() as others:
        # A thread each, since a lock is held by a thread.
        refused = others.submit(Detached(city).hold).exception()
        stopping = others.submit(CliRunner().invoke, cli, ["stop-recording", *on])
        until = time.monotonic() + 10
        while not recorder.is_told_to_stop() and time.monotonic() < until:
            time.sleep(0.01)
        waited = not stopping.done()
        recorder.say(RecorderReport(files=RECORDED).model_dump_json())
        del recorder
        stopped = stopping.result()
    again = CliRunner().invoke(cli, ["stop-recording", *on])
    ended = Detached(city)
    ended.hold()
    del ended

    assert (started.exit_code, started.stdout, made[0].asked["detach"], made[0].has_ended) == (0, "", True, False)
    assert f"stop-recording --video {video}" in started.stderr
    assert isinstance(refused, VideoProductionError)
    assert refused.reason == "already-recording"
    assert waited
    assert (stopped.exit_code, stopped.stdout.splitlines()) == (0, [each.path for each in RECORDED.files])
    assert [each.exit_code for each in (never, again)] == [1, 1]
    # What recorded was ended before it left anything.
    with pytest.raises(VideoProductionError, match="before it saved anything"):
        lib.stop_recording(video, tmp_path)


def test_a_recording_that_an_agent_leaves_going_ends_with_its_run_and_no_other_does(city: Path) -> None:
    recorder = Detached(city)
    recorder.hold("city-tour/one")

    with ThreadPoolExecutor() as others:
        # A thread each, since a lock is held by a thread.
        others.submit(recording.end_recording_for, "city-tour/two", city).result()
        after_another = recorder.is_told_to_stop()
        others.submit(recording.end_recording_for, "city-tour/one", city).result()

    assert (after_another, recorder.is_told_to_stop()) == (False, True)


def test_a_tape_is_played_slowly_enough_to_keep_every_frame_and_says_what_is_wrong_with_it(
    tmp_path: Path, video: str, city: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ran: list[tuple[str, Path]] = []

    def run_tool(tool: str, arguments: list[str], *_: object) -> ToolRun:
        copy = Path(arguments[-1])
        ran.append((copy.read_text(encoding="utf-8"), copy.parent))
        return ToolRun(exit_code=1, output=f"File: {copy}\n  2 | Typ\n\nInvalid command: Typ\n")

    monkeypatch.setattr(lib.tools_module, "run_tool", run_tool)
    monkeypatch.setenv("TMP", "C:/temporary")
    monkeypatch.delenv("TEMP", raising=False)
    monkeypatch.chdir(tmp_path)
    Path("look.tape").write_text("Set PlaybackSpeed 2\nSet Width 640\n", encoding="utf-8")
    Path("demo.tape").write_text('Source "look.tape"\nSet Framerate 30\nTyp\n', encoding="utf-8")
    arguments = ["record-terminal", "demo.tape", "--video", video]

    failed = CliRunner().invoke(cli, arguments)
    missing = CliRunner().invoke(cli, ["record-terminal", "none.tape", "--video", video])
    named = CliRunner().invoke(cli, [*arguments, "--name", "a/b"])

    assert [each.exit_code for each in (failed, missing, named)] == [1, 1, 1]
    assert isinstance(failed.exception, VideoProductionError)
    assert str(failed.exception).endswith("It said:\n  2 | Typ\nInvalid command: Typ")
    [(script, folder)] = ran
    settings, *rest = script.splitlines()
    assert settings.strip() == "Set Framerate 30 Set PlaybackSpeed 1.666666667"
    assert [line for line in rest if line] == ["Set Width 640", "Typ", 'Env TMP "C:/temporary"']
    assert not folder.exists()
    assert not (city / "assets" / "recordings").exists()


def test_a_computer_that_cannot_record_says_so(tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch) -> None:
    with monkeypatch.context() as patched:
        patched.setattr(sys, "platform", "linux")
        with pytest.raises(VideoProductionError, match="only works on Windows") as elsewhere:
            lib.list_recording_sources()
    monkeypatch.setattr(recording, "NEEDED", ("not_there",))
    if sys.platform == "win32":
        with pytest.raises(VideoProductionError, match=r"--python 3\.13"):
            lib.start_recording(video, monitors=[1], workspace=tmp_path)

    assert elsewhere.value.reason == "cannot-record-here"
    for monitors, seconds in ((None, None), ([], None), ([1], 0)):
        with pytest.raises(VideoProductionError) as refused:
            lib.start_recording(video, monitors=monitors, duration_seconds=seconds, workspace=tmp_path)
        assert refused.value.reason == "bad-arguments"
    for wrong in ({"quality": "best"}, {"fps": 24}, {"size": 90}):
        with pytest.raises(VideoProductionError) as unmade:
            lib.start_recording(video, monitors=[1], workspace=tmp_path, **cast(Any, wrong))
        assert unmade.value.reason == "bad-arguments"
    for name in ("", ".mp4", ".flac", "takes/first", "a?", "dot.", "nul"):
        with pytest.raises(VideoProductionError) as unnamed:
            lib.start_recording(video, monitors=[1], name=name, workspace=tmp_path)
        assert unnamed.value.reason == "bad-name"


@on_windows
def test_a_window_is_found_by_its_id_its_name_or_a_part_of_it(
    tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from video_production.capabilities.recording import windows_screen

    shown = [
        windows_screen.Window(11, "Budget - Notepad", "Notepad", 1, 800, 600, False),
        windows_screen.Window(12, "Plan - Notepad", "Notepad", 2, 800, 600, False),
        windows_screen.Window(13, "Inbox", "msedge", 3, 0, 0, True),
    ]
    asked: list[tuple[int | None, str]] = []
    monkeypatch.setattr(windows_screen, "windows", lambda: shown)
    monkeypatch.setattr(windows_screen, "open_behind", lambda _: False)
    monkeypatch.setattr(windows_screen, "screen_of", lambda _: windows_screen.Screen(1, 1920, 1080, True))
    monkeypatch.setattr(
        recording, "Recording", lambda _, request, camera: asked.append((request.sources[0].window, request.name))
    )

    for window, name in (("12", None), ("budget", " My demo.MP4 "), ("PLAN - NOTEPAD", "v1.2")):
        lib.start_recording(video, windows=[window], name=name, workspace=tmp_path)
    reasons: list[str | None] = []
    for window in ("notepad", "Paint", "Inbox"):
        with pytest.raises(VideoProductionError) as refused:
            lib.start_recording(video, windows=[window], workspace=tmp_path)
        reasons.append(refused.value.reason)

    assert asked == [(12, "recording"), (11, "My demo"), (12, "v1.2")]
    assert reasons == ["no-such-window", "no-such-window", "window-minimized"]


@on_windows
def test_each_source_is_recorded_once_and_says_whether_another_has_its_sound(
    tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from video_production.capabilities.recording import windows_screen

    shown = [
        windows_screen.Window(handle, title, program, process, 800, 600, False)
        for handle, title, program, process in (
            (11, "Budget", "Notepad", 1),
            (12, "Plan", "Notepad", 1),
            (13, "Level 1", "My Game", 2),
            (14, "Level 1 - Editor", "Editor", 3),
        )
    ]
    screens = [windows_screen.Screen(number, 1920, 1080, number == 1) for number in (1, 2)]
    # The editor started the game.
    parents = {2: 3}
    asked: list[recording.RecorderRequest] = []
    monkeypatch.setattr(windows_screen, "windows", lambda: shown)
    monkeypatch.setattr(windows_screen, "screens", lambda: screens)
    monkeypatch.setattr(windows_screen, "screen_of", lambda _: screens[0])
    monkeypatch.setattr(windows_screen, "parent_of", parents.get)
    monkeypatch.setattr(recording, "Recording", lambda _, request, camera: asked.append(request))

    lib.start_recording(video, windows=["13", "budget", "my game", "12"], monitors=[2, 1, 2], workspace=tmp_path)
    lib.start_recording(video, windows=["11", "13", "14"], workspace=tmp_path)
    lib.start_recording(video, windows=["13"], monitors=[1], sound=False, workspace=tmp_path)

    both, windows, silent = (
        [(each.label, each.monitor or each.window, each.sound, each.repeats_sound) for each in request.sources]
        for request in asked
    )
    assert both == [
        ("monitor-1", 1, True, False),
        ("monitor-2", 2, False, False),
        ("my-game", 13, True, True),
        ("notepad", 11, True, True),
        ("notepad-2", 12, False, True),
    ]
    assert windows == [("notepad", 11, True, False), ("my-game", 13, True, True), ("editor", 14, True, False)]
    assert [each[2] for each in silent] == [False, False]


@on_windows
def test_a_camera_and_a_microphone_are_found_by_id_name_or_default(
    tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from video_production.capabilities.recording import windows_devices

    microphones = [windows_devices.Device("{1}", "Headset (Wireless)"), windows_devices.Device("{2}", "Desk (USB)")]
    cameras = [windows_devices.Device("usb#1", "HD webcam"), windows_devices.Device("usb#2", "HD webcam")]
    asked: list[recording.RecorderRequest] = []
    monkeypatch.setattr(windows_devices, "microphones", lambda: microphones)
    monkeypatch.setattr(windows_devices, "cameras", lambda: cameras)
    monkeypatch.setattr(recording, "Recording", lambda _, request, camera: asked.append(request))

    for microphone, camera in (("default", "default"), ("desk", "USB#2"), ("{1}", None)):
        lib.start_recording(video, microphone=microphone, camera=camera, workspace=tmp_path)
    reasons: list[str | None] = []
    for microphone, camera in (("cable", None), (None, "hd webcam")):
        with pytest.raises(VideoProductionError) as refused:
            lib.start_recording(video, microphone=microphone, camera=camera, workspace=tmp_path)
        reasons.append(refused.value.reason)
    cameras.clear()
    with pytest.raises(VideoProductionError, match="No camera is connected"):
        lib.start_recording(video, camera="default", workspace=tmp_path)
    # It was unplugged since it was listed.
    with pytest.raises(VideoProductionError, match=r"'Desk \(USB\)'") as unheard:
        lib.open_recording_microphone("desk")

    assert [[(each.kind, each.device, each.sound) for each in request.sources] for request in asked] == [
        [("camera", "usb#1", False), ("microphone", "{1}", True)],
        [("camera", "usb#2", False), ("microphone", "{2}", True)],
        [("microphone", "{1}", True)],
    ]
    assert reasons == ["no-such-microphone", "no-such-camera"]
    assert unheard.value.reason == "microphone-unavailable"


@on_windows
def test_a_tone_is_found_where_it_starts() -> None:
    from video_production.capabilities.recording import sound_delay

    rate, block = sound_delay.RATE, 480
    starts = [0.31, 0.52]
    samples = array("h", bytes(rate * 2))
    for start in starts:
        for frame in range(round(sound_delay.TONE_SECONDS * rate)):
            wave = math.sin(2 * math.pi * sound_delay.TONE_HERTZ * frame / rate)
            samples[round(start * rate) + frame] = round(sound_delay.TONE_LEVEL * 32768 * wave)
    # Each piece has a time of its own, all of which are 2 seconds on from where it is among the samples.
    came = [(round((at / rate + 2) * 1e9), samples[at : at + block].tobytes()) for at in range(0, rate, block)]

    assert sound_delay._tones(came) == pytest.approx([start + 2 for start in starts], abs=0.001)


@pytest.mark.ffmpeg
def test_a_recording_lands_as_one_file_with_its_sound_in_step(tmp_path: Path, city: Path) -> None:
    def written(name: str, *arguments: str) -> tuple[Path, Path]:
        parts = parts_directory(city)
        return parts, make_media(parts / name, list(arguments))

    parts, picture = written("picture.mkv", "-f", "lavfi", "-i", "testsrc=s=320x240:r=60:d=2", "-c:v", "libx264")
    # A second of silence, and then a tone.
    sound = make_media(parts / "sound.mkv", ["-f", "lavfi", "-i", "sine=d=2,adelay=1000:all=1", "-c:a", "pcm_s16le"])

    landed = land(city, parts, [Part("monitor", "monitor-1", picture, sound, sound_starts=0.25)], "demo", fps=60)
    early, second = written("picture.mkv", "-f", "lavfi", "-i", "testsrc=s=320x240:r=60:d=1", "-c:v", "libx264")
    silent = land(city, early, [Part("window", "game", second, ended_by="The window was closed.")], "demo", fps=60)

    [file], [other] = landed.files, silent.files
    assert (file.path, other.path) == ("assets/recordings/demo.mp4", "assets/recordings/demo (2).mp4")
    assert (file.ended_by, other.ended_by) == (None, "The window was closed.")
    assert landed.duration == file.duration == pytest.approx(2, abs=0.02)
    assert [ffmpeg.probe(city / each.path).has_audio for each in (file, other)] == [True, False]
    assert not parts.exists()
    heard = array("h", b"".join(piece.tobytes() for piece in ffmpeg.samples(city / file.path, 1000)))
    assert len(heard) == pytest.approx(2000, abs=20)
    assert next(at for at, sample in enumerate(heard) if abs(sample) > 500) == pytest.approx(750, abs=10)
    lost, broken = parts_directory(city), tmp_path / "broken.mkv"
    lost.mkdir()
    broken.write_text("not a video", encoding="utf-8")
    with pytest.raises(VideoProductionError, match="still in") as failed:
        # Neither is there without the other.
        land(
            city, lost, [Part("monitor", "monitor-1", city / file.path), Part("window", "game", broken)], "demo", fps=60
        )
    assert (failed.value.reason, lost.is_dir()) == ("recording-not-saved", True)
    recordings = city / "assets" / "recordings"
    assert sorted(each.name for each in recordings.iterdir()) == ["demo (2).mp4", "demo.mp4"]


@pytest.mark.ffmpeg
def test_what_was_recorded_together_lands_in_a_folder_of_its_own(city: Path) -> None:
    (city / "assets" / "recordings" / "demo").mkdir(parents=True)
    parts = parts_directory(city)
    pictures = [
        make_media(
            parts / f"{seconds}.mkv",
            ["-f", "lavfi", "-i", f"testsrc=s=320x240:r=60:d={seconds}", "-c:v", "libx264", "-bf", "0"],
        )
        for seconds in (2, 1)
    ]

    # A second of silence, and then a tone.
    voice = make_media(parts / "voice.mkv", ["-f", "lavfi", "-i", "sine=d=1,adelay=1000:all=1", "-c:a", "pcm_f32le"])
    # Leaves 8 samples of the first piece that is kept, fewer than a FLAC can start with.
    starts = (5 * 2048 - 8) / 44100

    made = land(
        city,
        parts,
        [
            Part("monitor", "monitor-1", pictures[0], seconds=1.5),
            Part("window", "game", pictures[1], repeats_sound=True),
            Part("microphone", "microphone", sound=voice, sound_starts=starts, seconds=1.5),
            Part("microphone", "early", sound=voice, sound_starts=-0.5),
        ],
        "demo",
        fps=60,
    )

    assert [(each.path, each.kind, each.repeats_sound) for each in made.files] == [
        ("assets/recordings/demo (2)/monitor-1.mp4", "monitor", False),
        ("assets/recordings/demo (2)/game.mp4", "window", True),
        ("assets/recordings/demo (2)/microphone.flac", "microphone", False),
        ("assets/recordings/demo (2)/early.flac", "microphone", False),
    ]
    assert sorted(each.name for each in (city / "assets" / "recordings").iterdir()) == ["demo", "demo (2)"]
    assert [each.duration for each in made.files] == pytest.approx([1.5, 1, 1.5, 2.5], abs=0.02)
    assert made.duration == made.files[-1].duration
    heard = [first_sound(city / each.path) for each in made.files[2:]]
    assert heard == pytest.approx([1 - starts, 1.5], abs=0.01)


@pytest.mark.ffmpeg
def test_a_recording_is_made_smaller_unless_that_is_stopped_or_makes_it_larger(city: Path) -> None:
    def shrunk(name: str, options: list[str], go_on: Callable[[float], bool]) -> tuple[Path, int]:
        """What is left of a recording that is made smaller, and how large it was."""
        parts = parts_directory(city)
        noise = ["-f", "lavfi", "-i", "testsrc=s=640x480:r=30:d=2,noise=alls=20:allf=t", "-c:v", "libx264", "-bf", "0"]
        picture = make_media(parts / "picture.mkv", [*noise, *options])
        sound = make_media(parts / "sound.mkv", ["-f", "lavfi", "-i", "sine=d=2", "-c:a", "pcm_s16le"])
        whole = Part("monitor", "monitor-1", picture, sound, seconds=2)
        kept = land(city, parts, [whole], f"{name} whole", 30).files[0]
        parts.mkdir()
        make_media(parts / "picture.mkv", [*noise, *options])
        make_media(parts / "sound.mkv", ["-f", "lavfi", "-i", "sine=d=2", "-c:a", "pcm_s16le"])
        made = land(city, parts, [whole], name, 30, Shrinking("high", go_on)).files[0]
        assert made.duration == kept.duration
        return city / made.path, (city / kept.path).stat().st_size

    told: list[float] = []

    def go_on(done: float) -> bool:
        told.append(done)
        return True

    smaller, large = shrunk("smaller", ["-crf", "4"], go_on)
    stopped, before = shrunk("stopped", ["-crf", "4"], lambda _: False)
    small, already = shrunk("already small", ["-crf", "45"], go_on)

    assert smaller.stat().st_size < large / 2
    assert (stopped.stat().st_size, small.stat().st_size) == (before, already)
    assert (told[0], max(told) <= 1, told[1] >= 0) == (0, True, True)
    read = ffmpeg.probe(smaller)
    assert (read.fps, read.has_audio, read.duration) == (30, True, pytest.approx(2, abs=0.03))
    assert not [each for each in smaller.parents[0].iterdir() if each.name.startswith(".")]


@on_windows
def test_an_encoder_is_told_the_quality_in_whichever_way_it_knows() -> None:
    from video_production.capabilities.recording.recorder import ENCODERS

    class Gst:
        """GStreamer with encoders that know only some of the settings."""

        def __init__(self, **known: int) -> None:
            self.ElementFactory = self
            # Each with the least it can be.
            self.known = {name.replace("_", "-"): SimpleNamespace(minimum=least) for name, least in known.items()}

        def make(self, name: str) -> Any:
            return self

        def find_property(self, name: str) -> Any:
            return self.known.get(name)

    windows = ENCODERS[-1]
    both, one = Gst(rc_mode=0, qp=16, qp_i=0, qp_p=0, qp_b=0, gop_size=-1), Gst(rc_mode=0, qp=16)

    assert windows.described(both, "high", 30) == (
        "d3d11download ! mfh264enc rc-mode=qvbr qp=16 qp-i=15 qp-p=15 qp-b=15 gop-size=30"
    )
    assert windows.described(one, "smaller", 60) == "d3d11download ! mfh264enc rc-mode=qvbr qp=21"
    for encoder in ENCODERS:
        assert encoder.steps["highest"] < encoder.steps["high"] < encoder.steps["smaller"]


def first_sound(path: Path) -> float:
    """The second at which the file at `path` is first heard."""
    heard = array("h", b"".join(piece.tobytes() for piece in ffmpeg.samples(path, 1000)))
    return next(at for at, sample in enumerate(heard) if abs(sample) > 500) / 1000


@pytest.fixture
def window() -> Any:
    """Opens windows with a title each, and closes those that are left."""
    opened: list[subprocess.Popen[bytes]] = []

    def open_with(title: str) -> Callable[[], None]:
        no_console = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        process = subprocess.Popen([sys.executable, "-c", WINDOW, title], creationflags=no_console)
        opened.append(process)
        until = time.monotonic() + 10
        while time.monotonic() < until and all(title != each.title for each in lib.list_recording_sources().windows):
            time.sleep(0.05)
        return process.kill

    yield open_with
    for process in opened:
        process.kill()
        process.wait()


def changes(path: Path) -> list[int]:
    """The frames at which the picture of the video at `path` turns from dark to light or back."""
    from imageio_ffmpeg import get_ffmpeg_exe

    small = ["-vf", "scale=1:1:flags=area,format=gray", "-f", "rawvideo", "-"]
    done = subprocess.run([get_ffmpeg_exe(), "-v", "error", "-i", str(path), *small], capture_output=True, check=True)
    return [at for at, (before, after) in enumerate(pairwise(done.stdout), 1) if (before > 127) != (after > 127)]


@on_windows
@pytest.mark.record
def test_a_window_is_recorded_until_it_is_closed(
    tmp_path: Path, city: Path, window: Callable[[str], Callable[[], None]]
) -> None:
    close = window("Recorded by a test")
    shown = next(each for each in lib.list_recording_sources().windows if each.title == "Recorded by a test")
    # As a picker does for several pages at once, which must not leave the window recorded as it was then.
    drawing = [threading.Thread(target=lib.read_recording_picture, args=(shown.id,)) for _ in range(20)]
    for each in drawing:
        each.start()
    for each in drawing:
        each.join()

    going = lib.start_recording(city.name, windows=["recorded by a test"], name="demo", workspace=tmp_path)
    time.sleep(2)
    progress = going.progress()
    close()
    assert going.wait(20)
    recorded = going.stop()

    assert (progress.has_ended, going.progress().has_ended) == (False, True)
    assert progress.seconds == pytest.approx(2, abs=0.7)
    [file] = recorded.files
    assert file.ended_by == "The window was closed."
    [picture] = lib.list_assets(city.name, tmp_path).assets
    assert (picture.path, picture.has_audio) == ("assets/recordings/demo.mp4", True)
    assert file.path == picture.path
    assert shown.width is not None
    assert shown.height is not None
    assert (picture.width, picture.height) == (shown.width // 2 * 2, shown.height // 2 * 2)
    assert picture.fps == pytest.approx(60, abs=0.5)
    assert len(changes(city / file.path)) >= 5
    assert not [each for each in (city / ".agents" / "cache").iterdir() if each.is_dir()]


@on_windows
@pytest.mark.record
def test_a_minimized_window_is_opened_to_record_it_and_is_black_while_it_is_minimized_again(
    tmp_path: Path, city: Path, window: Callable[[str], Callable[[], None]]
) -> None:
    assert sys.platform == "win32"
    import ctypes

    def shown() -> RecordingWindow:
        return next(each for each in lib.list_recording_sources().windows if each.title == "Minimized by a test")

    def minimize() -> None:
        # In the one way that leaves whichever window is in use alone.
        ctypes.WinDLL("user32").ShowWindow(int(shown().id), 7)

    window("Minimized by a test")
    minimize()
    before = shown().is_minimized

    going = lib.start_recording(city.name, ["minimized by a test"], sound=False, workspace=tmp_path)
    after = shown().is_minimized
    time.sleep(1)
    minimize()
    time.sleep(1.5)
    lib.open_recording_window("minimized by a test")
    time.sleep(1)
    [file] = going.stop().files

    assert (before, after) == (True, False)
    turns = changes(city / file.path)
    longest = max(range(1, len(turns)), key=lambda at: turns[at] - turns[at - 1])
    assert turns[longest] - turns[longest - 1] >= 75
    assert min(longest, len(turns) - longest) >= 3


@on_windows
@pytest.mark.record
def test_windows_recorded_together_start_as_one_and_go_on_without_one_that_is_closed(
    tmp_path: Path, city: Path, window: Callable[[str], Callable[[], None]]
) -> None:
    close, _ = window("Closed by a test"), window("Left by a test")

    going = lib.start_recording(city.name, ["closed by a test", "left by a test"], sound=False, workspace=tmp_path)
    time.sleep(1.5)
    close()
    time.sleep(1.5)
    has_ended = going.progress().has_ended
    closed, left = going.stop().files

    assert has_ended is False
    assert (closed.ended_by, left.ended_by) == ("The window was closed.", None)
    assert left.duration - closed.duration == pytest.approx(1.5, abs=0.5)
    before, after = changes(city / closed.path), changes(city / left.path)
    assert 4 <= len(before) < len(after)
    assert before == pytest.approx(after[: len(before)], abs=2)


@on_windows
@pytest.mark.record
def test_a_detached_recording_goes_on_without_what_started_it_until_it_is_stopped_or_its_time_is_up(
    tmp_path: Path, city: Path, window: Callable[[str], Callable[[], None]]
) -> None:
    window("Detached by a test")

    def run(*arguments: str) -> subprocess.CompletedProcess[str]:
        # Its output is read to the end, which only comes when nothing that goes on has it open.
        command = [sys.executable, "-m", "video_production.cli", *arguments, "--video", city.name]
        return subprocess.run([*command, "--workspace", str(tmp_path)], capture_output=True, text=True, timeout=30)

    record = ("record", "--window", "detached by a test", "--no-sound", "--detach")
    started = run(*record, "--name", "demo")
    since = time.monotonic()
    refused = run(*record)
    time.sleep(max(0, since + 3 - time.monotonic()))
    stopped = run("stop-recording", "--json")
    lib.start_recording(
        city.name, ["detached by a test"], sound=False, duration_seconds=1, detach=True, workspace=tmp_path
    ).wait(20)
    [timed] = lib.stop_recording(city.name, tmp_path).files
    closed = lib.start_recording(city.name, ["detached by a test"], sound=False, detach=True, workspace=tmp_path)
    closed.close()

    assert (started.returncode, started.stdout) == (0, ""), started.stderr
    assert (refused.returncode, "being recorded already" in refused.stderr) == (1, True)
    [file] = RecordedFiles.model_validate_json(stopped.stdout).files
    assert (file.path, file.ended_by) == ("assets/recordings/demo.mp4", None)
    assert 3 <= file.duration < 6
    assert len(changes(city / file.path)) >= 10
    assert timed.duration == pytest.approx(1, abs=0.02)
    assert timed.ended_by is not None
    assert "1 seconds" in timed.ended_by
    assert closed.progress().has_ended
    assert not [each for each in (city / ".agents" / "cache").iterdir() if each.is_dir()]


# The recorder, with a camera and a microphone that are made up in place of real ones: a picture that turns from dark to
# light and back four times a second, a tone, and either of them ending after a while.
MADE_UP = """
from video_production.capabilities.recording import camera, recorder
def ending(device):
    return "identity error-after=%d name=source" % (10 if device == "ending" else 1000000)
def pictures(device):
    if device == "missing":
        return real_camera(device)
    made = "videotestsrc is-live=true pattern=blink ! video/x-raw,format=NV12,width=640,height=480,framerate=4/1"
    return made + " ! " + ending(device)
def sound(source):
    made = real_sound(source)
    if not source.is_microphone or source.device == "missing":
        return made
    return "audiotestsrc is-live=true samplesperbuffer=4800 ! " + ending(source.device) + made[made.index(" ! queue"):]
real_camera, real_sound = camera._source, recorder._sound
camera._source, recorder._sound = pictures, sound
recorder.main()
"""


@pytest.fixture
def devices(monkeypatch: pytest.MonkeyPatch) -> None:
    """Cameras and microphones, none of which are real: one that works, one that ends soon, and one that is missing."""
    from video_production.capabilities.recording import windows_devices

    there = [windows_devices.Device(each, each) for each in ("working", "ending", "missing")]
    monkeypatch.setattr(windows_devices, "cameras", lambda: there)
    monkeypatch.setattr(windows_devices, "microphones", lambda: there)
    monkeypatch.setattr(recorder_process, "RECORDER", [sys.executable, "-c", MADE_UP])


@on_windows
@pytest.mark.record
@pytest.mark.usefixtures("devices")
def test_a_camera_and_a_microphone_are_recorded_along_with_a_window_and_end_with_it(
    tmp_path: Path, city: Path, window: Callable[[str], Callable[[], None]]
) -> None:
    close = window("With a camera by a test")

    going = lib.start_recording(
        city.name, ["with a camera"], sound=False, microphone="working", camera="working", workspace=tmp_path
    )
    time.sleep(1.5)
    progress = going.progress()
    close()
    assert going.wait(20)
    files = going.stop().files

    assert [each.kind for each in files] == ["window", "camera", "microphone"]
    assert [each.path for each in files[1:]] == [
        "assets/recordings/recording/camera.mp4",
        "assets/recordings/recording/microphone.flac",
    ]
    assert [each.ended_by for each in files] == ["The window was closed.", None, None]
    assert progress.level is None
    assert progress.microphone_level is not None
    assert progress.microphone_level > 0.5
    # What goes on to the end is exactly as long as the rest.
    assert files[1].duration == pytest.approx(files[2].duration, abs=0.011)
    assert ffmpeg.probe(city / files[1].path).fps == pytest.approx(60, abs=0.5)
    turns = changes(city / files[1].path)
    assert [after - before for before, after in pairwise(turns)] == pytest.approx([15] * (len(turns) - 1), abs=1)
    assert turns[0] <= 16
    assert first_sound(city / files[2].path) == pytest.approx(0, abs=0.01)


@on_windows
@pytest.mark.record
@pytest.mark.usefixtures("devices")
def test_a_camera_or_a_microphone_that_fails_is_named_or_only_ends_its_own_file(tmp_path: Path, city: Path) -> None:
    reasons: list[str | None] = []
    for camera, microphone in (("missing", None), (None, "missing")):
        with pytest.raises(VideoProductionError, match="'missing'") as failed:
            lib.start_recording(city.name, camera=camera, microphone=microphone, workspace=tmp_path)
        reasons.append(failed.value.reason)

    going = lib.start_recording(
        city.name, name="voice", microphone="working", camera="ending", duration_seconds=3, workspace=tmp_path
    )
    assert going.wait(20)
    seen, heard = going.stop().files

    assert reasons == ["camera-unavailable", "microphone-unavailable"]
    assert seen.ended_by == "The camera stopped, as it does when it is unplugged."
    assert (heard.path, heard.ended_by) == ("assets/recordings/voice/microphone.flac", None)
    assert heard.duration == pytest.approx(3, abs=0.02)
    assert seen.duration < heard.duration
    assert not [each for each in (city / ".agents" / "cache").iterdir() if each.is_dir()]


@on_windows
@pytest.mark.record
@pytest.mark.usefixtures("devices")
def test_a_camera_is_seen_before_it_is_recorded_and_goes_off_unless_it_is(tmp_path: Path, city: Path) -> None:
    def shown(camera: lib.RecordingCamera) -> bytes | None:
        until = time.monotonic() + 10
        while camera.picture() is None and time.monotonic() < until:
            time.sleep(0.05)
        return camera.picture()

    unwanted, wanted = lib.open_recording_camera("working"), lib.open_recording_camera("working")
    seen = [shown(each) for each in (unwanted, wanted)]
    unwanted.close()
    with pytest.raises(VideoProductionError):
        unwanted.picture()
    going = lib.start_recording(city.name, camera=wanted, duration_seconds=1.5, workspace=tmp_path)
    # Whoever opened it is done with it, and it is still recorded.
    wanted.close()
    assert going.wait(20)
    [file] = going.stop().files
    missing = lib.open_recording_camera("missing")
    with pytest.raises(VideoProductionError, match="'missing'") as failed:
        shown(missing)

    assert all(each is not None and each.startswith(b"\xff\xd8") for each in seen)
    assert (file.path, file.kind, file.ended_by) == ("assets/recordings/recording.mp4", "camera", None)
    assert file.duration == pytest.approx(1.5, abs=0.02)
    assert len(changes(city / file.path)) >= 5
    assert failed.value.reason == "camera-unavailable"


@on_windows
@pytest.mark.record
@pytest.mark.usefixtures("devices")
def test_a_recording_is_made_at_the_rate_and_size_that_were_asked_for_and_then_smaller(
    tmp_path: Path, city: Path, window: Callable[[str], Callable[[], None]]
) -> None:
    window("Small by a test")

    going = lib.start_recording(
        city.name,
        ["small by a test"],
        sound=False,
        camera="working",
        duration_seconds=2,
        quality="smaller",
        fps=30,
        size=360,
        shrink=True,
        workspace=tmp_path,
    )
    shrunk: set[float] = set()
    while not going.wait(0.02):
        shrunk.add(going.progress().shrunk or 0)
    files = going.stop().files

    shown, camera = (ffmpeg.probe(city / each.path) for each in files)
    # Only what is larger than that gets smaller.
    assert [(each.width, each.height) for each in (shown, camera)] == [(400, 300), (480, 360)]
    assert [each.fps for each in (shown, camera)] == pytest.approx([30, 30], abs=0.5)
    assert [each.duration for each in files] == pytest.approx([2, 2], abs=0.02)
    assert max(shrunk) > 0
    assert going.progress().shrunk is None
    for each in files:
        turns = changes(city / each.path)
        assert [after - before for before, after in pairwise(turns)] == pytest.approx([7.5] * (len(turns) - 1), abs=2)
