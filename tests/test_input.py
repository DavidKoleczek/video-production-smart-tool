from collections.abc import Callable, Generator
import json
from pathlib import Path
import subprocess
import sys
import threading
import time
from types import SimpleNamespace
from typing import Any

import pytest

from video_production import lib
from video_production.schemas import VideoProductionError

on_windows = pytest.mark.skipif(sys.platform != "win32", reason="input is only sent on Windows")
# A window that prints the keys and the mouse it is told of, each with when that was. It is too transparent to be seen,
# lets clicks through, and is one Windows never makes active, so it does not disturb whoever runs the test.
WINDOW = """
import ctypes, sys, time
from ctypes import wintypes
user32 = ctypes.WinDLL("user32")
APP_WINDOW, NO_ACTIVATE, LAYERED, CLICKS_GO_THROUGH = 0x40000, 0x8000000, 0x80000, 0x20
style = APP_WINDOW | NO_ACTIVATE | LAYERED | CLICKS_GO_THROUGH
window = user32.CreateWindowExW(style, "STATIC", sys.argv[1], 0x80000000, 40, 40, 401, 301, None, None, None, None)
user32.SetLayeredWindowAttributes(window, 0, 1, 2)
user32.ShowWindow(window, 4)
message, until = wintypes.MSG(), time.time() + 20
while time.time() < until:
    while user32.PeekMessageW(ctypes.byref(message), None, 0, 0, 1):
        if message.message in (0x100, 0x101) or 0x200 <= message.message <= 0x20A:
            about = message.lParam & 0xFFFFFFFF
            print(time.perf_counter(), message.message, message.wParam, about, flush=True)
        user32.DispatchMessageW(ctypes.byref(message))
    time.sleep(0.002)
"""
W, A = 0x57, 0x41


@pytest.fixture(autouse=True)
def local(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    """Where what one command leaves for the next is kept."""
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "local"))
    return tmp_path / "local"


class Computer:
    """A computer whose mouse and keyboard nobody has used for a while, with a window of 201 by 101 at 100, 50."""

    def __init__(self) -> None:
        self.front = 1
        self.touched = 0
        self.is_used = False
        """Whether somebody uses it all along."""
        self.took: list[tuple[str, int, bool]] = []
        """The scan code of each key, or what was done with the mouse, and whether it went down."""
        self._started = time.monotonic()

    def now(self) -> int:
        return 100_000 + round((time.monotonic() - self._started) * 1000)

    def send(self, _count: int, reference: Any, _size: int) -> int:
        event = reference._obj
        self.touched = self.now()
        if event.kind == 1:
            self.took.append(("key", event.of.key.scan, not event.of.key.flags & 2))
        else:
            self.took.append(("mouse", event.of.mouse.flags, event.of.mouse.flags in (0x2, 0x8, 0x20)))
        return 1

    def last(self, reference: Any) -> int:
        reference._obj.time = self.now() if self.is_used else self.touched
        return 1

    def bring_to_front(self, window: int) -> int:
        self.front = window
        return 1

    def size(self, _window: int, reference: Any) -> int:
        reference._obj.right, reference._obj.bottom = 201, 101
        return 1

    def corner(self, _window: int, reference: Any) -> int:
        reference._obj.x, reference._obj.y = 100, 50
        return 1


@pytest.fixture
def computer(monkeypatch: pytest.MonkeyPatch) -> Computer:
    from video_production.capabilities.recording import input as input_module
    from video_production.capabilities.recording import windows_input
    from video_production.capabilities.recording.windows_screen import Window

    computer = Computer()
    user32 = SimpleNamespace(
        SendInput=computer.send,
        GetLastInputInfo=computer.last,
        GetForegroundWindow=lambda: computer.front,
        SetForegroundWindow=computer.bring_to_front,
        GetClientRect=computer.size,
        ClientToScreen=computer.corner,
        GetCursorPos=lambda _: 1,
        GetSystemMetrics=lambda which: {76: 0, 77: 0, 78: 1920, 79: 1080}[which],
        SetThreadDpiAwarenessContext=lambda _: None,
        VkKeyScanW=lambda key: ord(key.upper()),
        MapVirtualKeyW=lambda code, _: code,
    )
    monkeypatch.setattr(windows_input, "_user32", lambda: user32)
    monkeypatch.setattr(windows_input, "_kernel32", lambda: SimpleNamespace(GetTickCount=computer.now))
    monkeypatch.setattr(windows_input, "is_open", lambda _: True)
    monkeypatch.setattr(windows_input, "MOST_WAIT_SECONDS", 1)
    monkeypatch.setattr(input_module, "opened_window", lambda _: Window(7, "Race", "race", 1, 201, 101, False))
    return computer


@on_windows
def test_a_step_that_is_none_is_refused_before_anything_is_done(computer: Computer) -> None:
    wrong = ("jump", "down", "down:", "tap:nothing", "hold:w", "hold:w:-1", "hold:w:nan", "move:2:0", "click:up", "")
    for step in wrong:
        with pytest.raises(VideoProductionError) as refused:
            lib.send_input("race", ["down:w", step], real=True)
        assert refused.value.reason == "bad-arguments", step
    with pytest.raises(VideoProductionError):
        lib.send_input("race", [], real=True)

    assert computer.took == []


@on_windows
def test_the_real_keyboard_is_used_once_nobody_does_and_nothing_stays_down(computer: Computer) -> None:
    computer.is_used = True
    with pytest.raises(VideoProductionError) as in_use:
        lib.send_input("race", ["tap:w"], real=True, idle_seconds=0.1)
    taken_while_in_use = list(computer.took)
    computer.is_used = False
    sent = lib.send_input("race", ["down:w", "hold:left:0.1", "move:0.5:0.5", "down:mouse-left"], real=True)
    first = computer.took[2:]
    # Nobody has touched anything since, so it goes on right away.
    computer.took.clear()
    lib.send_input("race", ["tap:w"], real=True)

    assert (in_use.value.reason, taken_while_in_use) == ("computer-in-use", [])
    assert sent.still_down == []
    assert first == [
        ("key", W, True),
        ("key", 0x25, True),
        ("key", 0x25, False),
        ("mouse", 0xC001, False),
        ("mouse", 0x2, True),
        ("mouse", 0x4, False),
        ("key", W, False),
    ]
    assert computer.took == [("key", W, True), ("key", W, False)]


@on_windows
@pytest.mark.parametrize("what", ["touched", "covered"])
def test_the_real_keyboard_is_let_go_of_as_soon_as_somebody_wants_it(computer: Computer, what: str) -> None:
    def disturb() -> None:
        if what == "covered":
            computer.front = 2
        else:
            computer.touched = computer.now()

    computer.front = 7
    began = time.monotonic()
    threading.Timer(0.3, disturb).start()
    with pytest.raises(VideoProductionError, match="ended at hold:w:5") as stopped:
        lib.send_input("race", ["hold:w:5", "tap:a"], real=True)

    took = list(computer.took)
    took_seconds = time.monotonic() - began
    computer.front = 7
    # Whoever that was is waited for again, though what was let go of came after.
    lib.send_input("race", ["wait:0"], real=True, idle_seconds=0.6)

    assert stopped.value.reason == "interrupted"
    assert time.monotonic() - began - took_seconds > 0.5
    assert 0.3 <= took_seconds < 2
    assert took == [("key", W, True), ("key", W, False)]


@pytest.fixture
def told() -> Generator[Callable[[], list[tuple[float, int, int, int]]]]:
    """A window named `Played by a test`, and all it was told of once it is closed."""
    no_console = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    command = [sys.executable, "-c", WINDOW, "Played by a test"]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, text=True, creationflags=no_console)
    until = time.monotonic() + 10
    while time.monotonic() < until and all(
        each.title != "Played by a test" for each in lib.list_recording_sources().windows
    ):
        time.sleep(0.05)

    def close() -> list[tuple[float, int, int, int]]:
        time.sleep(0.2)
        process.kill()
        lines = [line.split() for line in process.communicate()[0].splitlines()]
        return [(float(at), int(message), int(first), int(second)) for at, message, first, second in lines]

    yield close
    process.kill()
    process.wait()


@on_windows
@pytest.mark.record
def test_a_window_is_told_of_keys_for_as_long_as_they_are_held_also_from_one_command_to_the_next(
    told: Callable[[], list[tuple[float, int, int, int]]],
) -> None:
    def run(*steps: str) -> list[str]:
        command = [sys.executable, "-m", "video_production.cli", "send-input", "--window", "played by a test", "--json"]
        done = subprocess.run([*command, *steps], capture_output=True, text=True, timeout=30, check=True)
        return json.loads(done.stdout)["still_down"]

    first = run("down:w", "hold:a:0.5", "move:0.25:0.5:0.1", "down:mouse-left", "tap:right")
    second = run("move:1:1", "scroll:-2", "up:mouse-left", "up:w")
    came = told()

    assert (first, second) == (["w", "mouse-left"], [])
    keys = [(message, key) for _, message, key, _ in came if message < 0x200]
    assert keys == [(0x100, W), (0x100, A), (0x101, A), (0x100, 0x27), (0x101, 0x27), (0x101, W)]
    down, up = (next(at for at, message, key, _ in came if (message, key) == (which, A)) for which in (0x100, 0x101))
    assert up - down == pytest.approx(0.5, abs=0.05)
    # With the scan code of the key, whether it is one of the arrows, and whether it was let go of.
    assert [about for _, message, _, about in came if message < 0x200][3:] == [0x14D0001, 0xC14D0001, 0xC0110001]
    pressed, released = ([each[2:] for each in came if each[1] == which] for which in (0x201, 0x202))
    assert (pressed, released) == ([(1, 150 << 16 | 100)], [(0, 300 << 16 | 400)])
    # The mouse goes on from where it was, with its button held.
    moves = [each[2:] for each in came if each[1] == 0x200]
    assert len(moves) > 5
    assert moves[-1] == (1, 300 << 16 | 400)
    [turned] = [first for _, message, first, _ in came if message == 0x20A]
    assert turned == (-240 & 0xFFFF) << 16 | 1
