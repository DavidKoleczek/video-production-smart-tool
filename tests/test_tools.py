from array import array
from collections.abc import Generator
import hashlib
from itertools import batched, pairwise
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

import pytest
from typer.testing import CliRunner

from video_production import lib
from video_production.capabilities.tools import cua_driver, tools
from video_production.capabilities.tools.downloads import Download, install
from video_production.cli import app
from video_production.schemas import ToolName, ToolRun, VideoProductionError
from video_production.shared import ffmpeg

runner = CliRunner()
# Once its button is clicked, all of it turns from black to white and back four times a second, with a tone while it is
# white.
PAGE = """<!doctype html><title>Page of a test</title><body style="margin: 0; background: black">
<button style="position: absolute; left: 500px; top: 280px; width: 100px; height: 40px">Go</button><script>
document.querySelector("button").onclick = () => {
  const audio = new AudioContext(), loud = new GainNode(audio, { gain: 0 });
  const tone = new OscillatorNode(audio, { frequency: 1000 });
  tone.connect(loud).connect(audio.destination);
  tone.start();
  let isWhite = false;
  setInterval(() => {
    isWhite = !isWhite;
    document.body.style.background = isWhite ? "white" : "black";
    loud.gain.value = isWhite ? 0.5 : 0;
  }, 250);
};
</script>"""


@pytest.fixture
def local(monkeypatch: pytest.MonkeyPatch) -> Generator[Path]:
    """Where the tools are put, empty, and gone afterwards, since they are large."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        monkeypatch.setenv("LOCALAPPDATA", folder)
        yield Path(folder)


def packed(folder: Path, kind: str) -> Download:
    """A download of an archive with a program and a guide, each in a folder of its own."""
    for name in ("bin/program.exe", "docs/guide.md"):
        file = folder / "release" / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(name, encoding="utf-8")
    archive = Path(shutil.make_archive(str(folder / f"release-{kind}"), kind, folder, "release"))
    return Download(archive.as_uri(), "sha256", hashlib.sha256(archive.read_bytes()).digest())


def test_a_tool_is_put_together_from_what_is_kept_of_its_downloads(tmp_path: Path) -> None:
    program = packed(tmp_path, "zip")._replace(folder="release/bin")
    guide = packed(tmp_path, "gztar")._replace(folder="release/docs", to="guides")
    folder = tmp_path / "tools" / "1.0"

    install((program, guide), folder, lambda staged: (staged / "settings.json").touch())

    files = {file.relative_to(folder).as_posix() for file in folder.rglob("*") if file.is_file()}
    assert files == {"program.exe", "guides/guide.md", "settings.json"}
    assert list(folder.parent.iterdir()) == [folder]


def test_only_a_hidden_page_whose_process_is_gone_is_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    ran: list[list[str]] = []

    def run_tool(tool: ToolName, arguments: list[str], **more: object) -> ToolRun:
        ran.append(arguments)
        there = ["page-1-aaaa", f"page-{os.getpid()}-bbbb", "page-tour", "tour"]
        return ToolRun(exit_code=0, output=json.dumps({"data": {"sessions": there}}))

    monkeypatch.setattr(tools, "run_tool", run_tool)
    monkeypatch.setattr(tools, "runs_here", lambda: True)
    monkeypatch.setattr(tools, "alive", lambda pid: pid == os.getpid())
    monkeypatch.setattr(tools.AgentBrowser, "is_installed", lambda self: True)

    tools.close_abandoned_pages()

    assert ran == [["session", "list", "--json"], ["--session", "page-1-aaaa", "close"]]


def test_nothing_is_installed_from_a_download_that_is_not_the_one_chosen(tmp_path: Path) -> None:
    folder = tmp_path / "tools" / "1.0"

    with pytest.raises(VideoProductionError, match="is not the file it was") as failure:
        install((packed(tmp_path, "zip")._replace(digest=b"other"),), folder, lambda staged: None)

    assert failure.value.reason == "not-downloaded"
    assert list(folder.parent.iterdir()) == []


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [
        ("agent-browser", ["open", "http://localhost", "--profile", "Default"]),
        ("agent-browser", ["--headed", "open", "http://localhost"]),
        ("cua-driver", ["skills", "install"]),
        ("cua-driver", ["autostart", "enable"]),
        ("vhs", ["publish", "demo.gif"]),
        ("vhs", ["demo.tape", "--publish"]),
    ],
)
def test_a_tool_is_not_run_with_what_reaches_beyond_the_recording(
    local: Path, tool: ToolName, arguments: list[str]
) -> None:
    with pytest.raises(VideoProductionError) as failure:
        lib.run_tool(tool, arguments)

    assert failure.value.reason == "refused"
    assert list(local.iterdir()) == []


def test_the_command_hands_on_everything_after_the_tool_s_name(monkeypatch: pytest.MonkeyPatch) -> None:
    ran: list[tuple[str, list[str]]] = []

    def run_tool(tool: ToolName, arguments: list[str], **_: object) -> ToolRun:
        ran.append((tool, arguments))
        return ToolRun(exit_code=3)

    monkeypatch.setattr(lib, "run_tool", run_tool)
    arguments = ["--session", "demo", "open", "--help", "-h", "--", "--json"]

    result = runner.invoke(app, ["agent-browser", *arguments])

    assert (result.exit_code, ran) == (3, [("agent-browser", arguments)])


def test_a_computer_the_tools_do_not_run_on_has_nothing_to_set_up(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tools, "runs_here", lambda: False)

    assert runner.invoke(app, ["setup"]).stdout.startswith("There is nothing to set up")
    with pytest.raises(VideoProductionError) as failure:
        lib.run_tool("vhs", ["demo.tape"])
    assert failure.value.reason == "cannot-run-here"


@pytest.mark.tools
@pytest.mark.skipif(sys.platform != "win32", reason="The tools run on Windows")
def test_each_tool_is_downloaded_once_and_runs(local: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(cua_driver, "PIPE", f"{cua_driver.PIPE}-test")
    downloaded: list[ToolName] = []

    installed = lib.setup_tools(on_download=downloaded.append)
    assert lib.setup_tools(on_download=downloaded.append) == installed
    assert downloaded == [each.name for each in installed] == list(tools.TOOLS)

    def output(tool: ToolName, *arguments: str) -> str:
        run = lib.run_tool(tool, list(arguments), capture=True)
        assert run.exit_code == 0, run.output
        return run.output or ""

    page = "data:text/html,<h1>Hello</h1>"
    assert "# agent-browser core" in output("agent-browser", "skills", "get", "core")
    # Neither has an ffmpeg to find but the one that comes with this tool.
    system = Path(os.environ["SYSTEMROOT"], "System32")
    monkeypatch.setenv("PATH", os.pathsep.join((str(system), str(system / "WindowsPowerShell" / "v1.0"))))
    output("agent-browser", "--session", "test", "open", page)
    try:
        output("agent-browser", "--session", "test", "record", "start", str(tmp_path / "page.mp4"))
        output("agent-browser", "--session", "test", "wait", "300")
        output("agent-browser", "--session", "test", "record", "stop")
        assert (tmp_path / "page.mp4").stat().st_size > 0
        assert output("agent-browser", "--session", "test", "get", "text", "h1").strip() == "Hello"
    finally:
        output("agent-browser", "--session", "test", "close")

    assert Path(output("cua-driver", "skills", "path").strip(), "SKILL.md").is_file()
    try:
        assert json.loads(output("cua-driver", "call", "get_screen_size", "{}"))["width"] > 0
    finally:
        output("cua-driver", "stop")

    video = lib.create_video(title="City tour", workspace=tmp_path).id
    # Only what a tape sources sets how fast it plays, and it has an output of its own.
    (tmp_path / "look.tape").write_text(
        "Set PlaybackSpeed 2\nSet Margin 20\nSet MarginFill '#1050d0'\n", encoding="utf-8"
    )
    tape = tmp_path / "hello.tape"
    size = "Set Shell powershell\nSet Width 640\nSet Height 360\n"
    tape.write_text(f'{size}Source look.tape\nOutput no.gif\nType "hello"\nSleep 2s\n', encoding="utf-8-sig")
    monkeypatch.chdir(tmp_path)

    [file] = lib.record_terminal(video, tape, workspace=tmp_path).files

    recorded = tmp_path / ".video-production" / video / file.path
    found = ffmpeg.probe(recorded)
    assert (file.path, file.kind) == ("assets/recordings/hello.mp4", "terminal")
    assert (found.width, found.height, found.fps) == (640, 360, 60)
    # VHS captures a few percent fewer frames than it is set to.
    assert file.duration == pytest.approx(2.25 / 2, rel=0.15)
    assert not (tmp_path / "no.gif").exists()
    for wrong, why in (
        ("Set Shell fish\nType 'a'", "could not find shell fish"),
        ("Typ 'a'", "Invalid command"),
    ):
        tape.write_text(wrong, encoding="utf-8")
        with pytest.raises(VideoProductionError, match=why) as failure:
            lib.record_terminal(video, tape, workspace=tmp_path)
        assert failure.value.reason == "tape-failed"


@pytest.mark.tools
@pytest.mark.skipif(sys.platform != "win32", reason="The tools run on Windows")
@pytest.mark.usefixtures("local")
def test_a_page_is_recorded_twice_as_large_with_its_sound_and_a_pointer_and_left_as_it_was(tmp_path: Path) -> None:
    video = lib.create_video(title="City tour", workspace=tmp_path).id
    page = tmp_path / "page.html"
    page.write_text(PAGE, encoding="utf-8")

    def browser(*arguments: str) -> str:
        run = lib.run_tool("agent-browser", ["--session", "test", *arguments], capture=True)
        assert run.exit_code == 0, run.output
        return (run.output or "").strip()

    browser("open", page.as_uri())
    try:
        browser("set", "viewport", "640", "360")
        going = lib.start_recording(video, web="test", workspace=tmp_path)
        browser("click", "button")
        time.sleep(1.5)
        [whole] = going.stop().files
        left = "document.title + document.querySelectorAll('video-production-pointer').length + innerWidth"
        assert browser("eval", left) == '"Page of a test0640"'
        assert browser("tab", "list").count("[t") == 1
        going = lib.start_recording(video, web="test", size=360, fps=30, sound=False, pointer=False, workspace=tmp_path)
        time.sleep(1)
    finally:
        browser("close")
    assert going.wait(20)
    [closed] = going.stop().files

    folder = tmp_path / ".video-production" / video
    found, small = (ffmpeg.probe(folder / each.path) for each in (whole, closed))
    assert (whole.kind, whole.ended_by, closed.ended_by) == ("web", None, "The page was closed.")
    assert (found.width, found.height, found.has_audio) == (1280, 720, True)
    assert (small.width, small.height, small.has_audio) == (640, 360, False)
    assert (found.fps, small.fps) == (pytest.approx(60, abs=3), pytest.approx(30, abs=2))
    # Beside the button, over which the pointer is.
    picture = brightness(folder / whole.path, 60, "crop=100:100:100:100")
    sound = array("h", b"".join(each.tobytes() for each in ffmpeg.samples(folder / whole.path, 6000)))
    heard = [max(map(abs, each)) > 1000 for each in batched(sound, 100, strict=False)]
    turned = [at for at, (before, after) in enumerate(pairwise(picture), 1) if before < 128 <= after]
    sounded = [at for at, (before, after) in enumerate(pairwise(heard), 1) if after and not before]
    assert len(turned) >= 2
    # In sixtieths of a second. Sound is noticed to be late from about a tenth of a second on.
    assert all(min(abs(at - other) for other in sounded) <= 5 for at in turned)
    pointed, unpointed = (
        brightness(folder / each.path, 1, "crop=iw*20/640:ih*20/360:iw*552/640:ih*302/360")[-1]
        for each in (whole, closed)
    )
    assert pointed != pytest.approx(unpointed, abs=2)


def brightness(path: Path, fps: int, area: str) -> bytes:
    """How bright `area` of each picture of the video at `path` is, `fps` times a second."""
    from imageio_ffmpeg import get_ffmpeg_exe

    small = ["-vf", f"fps={fps},{area},scale=1:1:flags=area,format=gray", "-f", "rawvideo", "-"]
    done = subprocess.run([get_ffmpeg_exe(), "-v", "error", "-i", str(path), *small], capture_output=True, check=True)
    return done.stdout
