from array import array
from collections.abc import Callable, Generator
import contextlib
from fractions import Fraction
from itertools import pairwise
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from typing import Any

from conftest import add_clip, change, make_media
import imageio_ffmpeg
import pytest

from video_production import lib
from video_production.capabilities.app import folders
from video_production.capabilities.app.app_server import AppServer
from video_production.capabilities.app.view_tools import VIEW_TOOLS
from video_production.capabilities.exporting import exporting
from video_production.capabilities.tools import tools
from video_production.schemas import ExportedVideo, GeneratedContent, VideoDocument, VideoProductionError, WebPage
from video_production.shared import ffmpeg

# A canvas in the lower right, in a place of its own that is turned by no transform, with half of it see-through.
CANVAS = """
export default {
  setup({ root }) {
    const canvas = document.createElement("canvas");
    canvas.width = 20;
    canvas.height = 10;
    canvas.style.cssText = "position: absolute; left: 400px; top: 200px; width: 200px; height: 100px";
    root.append(canvas);
    return canvas.getContext("2d");
  },
  render({ t, fps }, context) {
    const isOdd = Math.round(t * fps) % 2 === 1;
    context.clearRect(0, 0, 20, 10);
    context.fillStyle = isOdd ? "#ffffff" : "#000000";
    context.fillRect(0, 0, 10, 10);
  },
};
"""
# The same in WebGL and in a page of its own.
SCENE = """<!doctype html><body style="margin: 0">
<canvas width="8" height="8" style="margin: 200px 0 0 40px; width: 200px"></canvas><script>
const gl = document.querySelector("canvas").getContext("webgl");
window.render = ({ t, fps }) => {
  const light = Math.round(t * fps) % 2;
  gl.clearColor(light, light, light, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
};
</script>"""
BROKEN = 'export default { render({ t }) { if (t > 0.1) throw new Error("It is broken."); } };'
RATE = 6000


def refused(video: str, workspace: Path, **asked: Any) -> str | None:
    with pytest.raises(VideoProductionError) as failure:
        lib.export_video(video, workspace=workspace, **asked)
    return failure.value.reason


def test_what_cannot_be_exported_is_refused_before_a_browser_is_opened(
    tmp_path: Path, video: str, city: Path, probed: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tools, "run_tool", lambda *arguments, **more: pytest.fail("A browser was opened."))

    empty = refused(video, tmp_path)
    change(video, tmp_path, lambda document: add_clip(document, "city", 1, 2))
    missing = refused(video, tmp_path)
    (city / "assets").mkdir(exist_ok=True)
    (city / "assets" / "city.mp4").write_bytes(b"footage")
    wrong = [
        refused(video, tmp_path, **asked)
        for asked in ({"start": 3}, {"start": 2, "end": 1}, {"start": -1}, {"size": 4}, {"fps": 0}, {"quality": "best"})
    ]
    named = [refused(video, tmp_path, name=name) for name in ("a/b", "tour?", ".mp4", "")]

    assert (empty, missing) == ("empty-video", "video-has-problems")
    assert wrong == ["bad-arguments"] * 6
    assert named == ["bad-name"] * 4
    assert not (city / "exports").exists()


@pytest.fixture
def drawn(monkeypatch: pytest.MonkeyPatch) -> list[bytes]:
    """What the next exports have in their files, with nothing drawn and no browser opened."""
    waiting: list[bytes] = []

    @contextlib.contextmanager
    def hidden_page(*arguments: object) -> Generator[WebPage]:
        yield WebPage(browser="", tab="")

    class Drawing:
        picture, sound, sound_rate, matrix = Path(), None, 0, 1

        def __init__(self, *arguments: object) -> None: ...

        def draw(self, *arguments: object) -> None: ...

    monkeypatch.setattr(tools, "hidden_page", hidden_page)
    monkeypatch.setattr(exporting, "_Drawing", Drawing)
    monkeypatch.setattr(ffmpeg, "write_export", lambda picture, sound, output, *how: output.write_bytes(waiting.pop(0)))
    return waiting


def test_an_export_takes_the_place_of_the_last_one_of_its_name(
    tmp_path: Path, video: str, city: Path, probed: list[str], drawn: list[bytes], monkeypatch: pytest.MonkeyPatch
) -> None:
    (city / "assets").mkdir(exist_ok=True)
    (city / "assets" / "city.mp4").write_bytes(b"footage")
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 1))
    drawn += [b"first", b"second", b"named", b"beside", b"meanwhile"]

    def export(**asked: Any) -> str:
        return lib.export_video(video, workspace=tmp_path, **asked).file.name

    before = lib.list_exports(video, tmp_path)
    names = [export(), export(), export(name="Rough cut.mp4"), export(replace=False)]
    if sys.platform == "win32":
        exports = city / "exports"
        with (exports / "City tour.mp4").open("rb"):
            held = refused(video, tmp_path)
        opened: list[Any] = []
        # As by someone who watches the last one while the next is made.
        names.append(export(on_progress=lambda done: opened or opened.append((exports / "City tour.mp4").open("rb"))))
        opened[0].close()
        assert (held, names.pop()) == ("in-use", "City tour (3).mp4")
        assert (exports / "City tour (3).mp4").read_bytes() == b"meanwhile"

    after = lib.list_exports(video, tmp_path)
    assert (before.name, before.files) == ("City tour", [])
    assert names == ["City tour.mp4", "City tour.mp4", "Rough cut.mp4", "City tour (2).mp4"]
    assert {*names} <= {*after.files}
    assert (city / "exports" / "City tour.mp4").read_bytes() == b"second"
    assert not list((city / ".agents" / "cache").glob("export-*"))


def call(app: AppServer, tool: str, **arguments: Any) -> dict[str, Any]:
    """What the app's page gets for a call of `tool`."""
    found = next(each for each in VIEW_TOOLS if each.name == tool)
    return found.call(app.showing, arguments).model_dump(mode="json")


def test_the_app_exports_one_video_at_a_time_while_it_goes_on(
    tmp_path: Path, video: str, city: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    file = city / "exports" / "City tour.mp4"
    file.parent.mkdir()
    file.write_bytes(b"exported")
    go_on, ended, asked = threading.Event(), [], []
    ends: list[Exception | None] = [None, VideoProductionError("Its title is broken."), OSError("The disk is gone.")]

    def export_video(video: str, on_progress: Callable[[float], None], **more: Any) -> ExportedVideo:
        asked.append(more)
        if more["size"] == 4:
            raise VideoProductionError("That is too small.", "bad-arguments")
        try:
            on_progress(0)
            on_progress(0.5)
            while not go_on.wait(0.01):
                on_progress(0.5)
        finally:
            ended.append(video)
        go_on.clear()
        end = ends.pop(0)
        if end is not None:
            raise end
        return ExportedVideo(file=file, duration=1, width=640, height=360, fps=30)

    shown: list[Path] = []
    monkeypatch.setattr(lib, "export_video", export_video)
    monkeypatch.setattr(folders, "show_in_file_manager", shown.append)
    app = lib.app_server(tmp_path)

    def finish() -> dict[str, Any]:
        assert app.showing.export is not None
        go_on.set()
        app.showing.export._thread.join(5)
        return call(app, "read_export")

    before = call(app, "read_export")
    with pytest.raises(VideoProductionError) as impossible:
        call(app, "start_export", video=video, size=4)
    started = call(app, "start_export", video=video, name="City tour", replace=False, start=0.5, end=1)
    with pytest.raises(VideoProductionError) as again:
        call(app, "start_export", video=video)
    finished = finish()
    call(app, "show_export")
    call(app, "show_exports", video=video)
    failures = []
    for _ in range(2):
        call(app, "start_export", video=video)
        failures.append(finish()["problem"])
    call(app, "start_export", video=video)
    cancelled = call(app, "end_export")
    with pytest.raises(VideoProductionError) as nothing:
        call(app, "show_export")
    call(app, "start_export", video=video)
    app.close()

    assert before == cancelled == {"video": None, "done": 0, "exported": None, "problem": None}
    assert (impossible.value.reason, again.value.reason) == ("bad-arguments", "already-exporting")
    assert (started["video"], started["exported"]) == (video, None)
    assert (finished["exported"]["file"], finished["problem"]) == (str(file), None)
    assert shown == [file, file.parent]
    assert failures == ["Its title is broken.", "The video could not be exported. The disk is gone."]
    assert nothing.value.reason == "no-such-file"
    # Those that were cancelled, also as the app closed, ended there as well.
    assert ended == [video] * 5
    assert asked[1] == {
        "name": "City tour",
        "replace": False,
        "size": None,
        "quality": "high",
        "start": 0.5,
        "end": 1,
        "workspace": tmp_path,
    }


def component(folder: Path, id: str, code: str, **manifest: str) -> str:
    (folder / id).mkdir(parents=True)
    entry = manifest.get("entry", "index.js")
    (folder / id / entry).write_text(code, encoding="utf-8")
    said = {"format": 1, "kind": "generator", "title": id, **manifest}
    (folder / id / "component.json").write_text(json.dumps(said), encoding="utf-8")
    return f"local/{id}"


def read_back(path: Path, area: str) -> list[int]:
    """How bright `area` of each picture of a video is, from 0 to 255."""
    how = ["-vf", f"{area},scale=1:1:flags=area:out_range=pc,format=gray", "-f", "rawvideo", "-"]
    command = [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path), *how]
    return list(subprocess.run(command, capture_output=True, check=True).stdout)


def heard(path: Path) -> tuple[list[float], Callable[[float, float], int]]:
    """When the sound of a file begins and ends, in seconds, and what counts how often it swings between two moments."""
    samples = array("h", b"".join(each.tobytes() for each in ffmpeg.samples(path, RATE)))
    loud = [at / RATE for at, sample in enumerate(samples) if abs(sample) > 1000]

    def swings(start: float, end: float) -> int:
        part = samples[int(start * RATE) : int(end * RATE)]
        return sum(before < 0 <= after for before, after in pairwise(part))

    return [loud[0], loud[-1]], swings


@pytest.mark.export
@pytest.mark.skipif(sys.platform != "win32", reason="The hidden browser runs on Windows")
def test_every_frame_and_sound_of_a_video_is_in_the_file_where_the_document_has_it(tmp_path: Path) -> None:
    video = lib.create_video("City tour", 640, 360, 30, workspace=tmp_path).id
    folder = tmp_path / ".video-production" / video
    # Each frame has a brightness of its own, 12 apart, and frames that stand alone are far between, as in most footage.
    steps = "nullsrc=s=640x360:r=30:d=2,geq=lum='16+12*mod(N,18)':cb=128:cr=128"
    tagged = ["-c:v", "libx264", "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
    make_media(folder / "assets/city.mp4", ["-f", "lavfi", "-i", steps, *tagged, "-pix_fmt", "yuv420p"])
    make_media(folder / "assets/tone.wav", ["-f", "lavfi", "-i", "sine=f=500:r=48000:d=2", "-ac", "2"])
    # Black, and then white, for a fifth of a second each.
    make_media(
        folder / "assets/blink.gif", ["-f", "lavfi", "-i", "nullsrc=s=64x36:r=5:d=0.4,geq=lum='255*N':cb=128:cr=128"]
    )
    drawn = component(folder / "components", "drawn", CANVAS)
    scene = component(folder / "components", "scene", SCENE, runtime="page", entry="index.html")

    def edit(document: VideoDocument) -> None:
        tracks = document.sequences["main"].tracks
        tracks[2:2] = [tracks[1].model_copy(update={"id": each}) for each in ("scenes", "blinks")]
        city = add_clip(document, "city", 0, 1)
        city.content = city.content.model_copy(update={"source_in": 0.5})
        for id, track, ref in (("drawn", "overlay", drawn), ("scene", "scenes", scene)):
            add_clip(document, id, 0, 1, track).content = GeneratedContent(type="generated", component=ref)
        blink = add_clip(document, "blink", 0, 1, "blinks")
        blink.content = blink.content.model_copy(update={"asset": "assets/blink.gif"})
        blink.layout = blink.layout.model_copy(update={"scale": 0.1, "x": 0.9, "y": 0.1})
        # At half its speed, a quarter of a second of it lasts for half of one.
        tone = add_clip(document, "tone", 0.25, 0.5, "voice")
        tone.content = tone.content.model_copy(update={"asset": "assets/tone.wav", "speed": 0.5})

    change(video, tmp_path, edit)
    done: list[float] = []

    whole = lib.export_video(video, on_progress=done.append, workspace=tmp_path)
    part = lib.export_video(
        video, replace=False, size=720, fps=60, start=0.5, end=0.9, quality="smaller", workspace=tmp_path
    )

    found, other = ffmpeg.probe(whole.file), ffmpeg.probe(part.file)
    assert [each.file.relative_to(folder).as_posix() for each in (whole, part)] == [
        "exports/City tour.mp4",
        "exports/City tour (2).mp4",
    ]
    assert (whole.width, whole.height, whole.fps, whole.duration) == (640, 360, 30, 1)
    assert (found.width, found.height, found.fps, found.has_audio) == (640, 360, 30, True)
    assert (other.width, other.height, other.fps, part.duration) == (1280, 720, 60, 0.4)
    assert (done[0], done[-1], sorted({*done})) == (0, 1, [each / 30 for each in range(31)])
    assert done == sorted(done)

    def footage(frame: int) -> float:
        # As it is in the file, 16 to 235, for all of 0 to 255.
        return 12 * ((15 + frame) % 18) * 255 / 219

    sides = "crop=iw*{}:ih*{}:iw*{}:ih*{}"
    # Between the canvas, the scene, and the GIF.
    clear = sides.format(0.1, 0.1, 0.45, 0.1)
    assert read_back(whole.file, clear) == [pytest.approx(footage(each), abs=3) for each in range(30)]
    # Of 60 frames a second, two in turn show the same one of the footage.
    assert read_back(part.file, clear) == [pytest.approx(footage(15 + each // 2), abs=4) for each in range(24)]
    # The left half of the canvas is drawn in, and what is under it shows through the other.
    drawn_in = read_back(whole.file, sides.format(0.1, 0.2, 0.64, 0.6))
    assert drawn_in == [pytest.approx(255 * (each % 2), abs=3) for each in range(30)]
    through = read_back(whole.file, sides.format(0.1, 0.2, 0.81, 0.6))
    assert through == [pytest.approx(footage(each), abs=3) for each in range(30)]
    in_scene = read_back(whole.file, sides.format(0.2, 0.3, 0.1, 0.6))
    assert in_scene == [pytest.approx(255 * (each % 2), abs=3) for each in range(30)]
    blinks = read_back(whole.file, sides.format(0.05, 0.05, 0.875, 0.075))
    assert blinks == [pytest.approx(255 * (each // 6 % 2), abs=6) for each in range(30)]

    [starts, ends], swings = heard(whole.file)
    assert (starts, ends) == (pytest.approx(0.25, abs=0.02), pytest.approx(0.75, abs=0.02))
    # As high as it was, though slower.
    assert swings(0.35, 0.65) == pytest.approx(150, abs=3)


@pytest.mark.export
@pytest.mark.skipif(sys.platform != "win32", reason="The hidden browser runs on Windows")
def test_sound_that_starts_after_its_picture_is_exported_where_it_is(tmp_path: Path) -> None:
    video = lib.create_video("City tour", 640, 360, 30, workspace=tmp_path).id
    picture = ["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=1"]
    tone = ["-itsoffset", "0.5", "-f", "lavfi", "-i", "sine=f=500:r=48000:d=0.3"]
    make_media(tmp_path / ".video-production" / video / "assets/city.mp4", [*picture, *tone])
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 1))

    [starts, ends], _ = heard(lib.export_video(video, workspace=tmp_path).file)

    assert (starts, ends) == (pytest.approx(0.5, abs=0.03), pytest.approx(0.8, abs=0.03))


@pytest.mark.export
@pytest.mark.skipif(sys.platform != "win32", reason="The hidden browser runs on Windows")
def test_a_component_that_breaks_ends_the_export_and_leaves_nothing(tmp_path: Path) -> None:
    video = lib.create_video("City tour", 640, 360, 30, workspace=tmp_path).id
    folder = tmp_path / ".video-production" / video
    broken = GeneratedContent(type="generated", component=component(folder / "components", "broken", BROKEN))
    change(video, tmp_path, lambda document: setattr(add_clip(document, "title", 0, 1), "content", broken))

    def stop(done: float) -> None:
        if done > 0:
            raise KeyboardInterrupt

    with pytest.raises(VideoProductionError, match=r"title: It is broken\.") as failure:
        lib.export_video(video, workspace=tmp_path)
    with pytest.raises(KeyboardInterrupt):
        lib.export_video(video, end=0.1, on_progress=stop, workspace=tmp_path)

    assert failure.value.reason == "video-has-problems"
    assert not (folder / "exports").exists()
    assert not list((folder / ".agents" / "cache").glob("export-*"))


def test_long_exports_split_on_keyframe_boundaries_and_short_ones_stay_single(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(os, "cpu_count", lambda: 8)
    assert exporting._shard_ranges(0, 270, Fraction(30, 1)) == [(0, 270)]
    assert exporting._shard_ranges(0, 600, Fraction(60, 1)) == [(0, 300), (300, 600)]
    assert exporting._shard_ranges(15, 345, Fraction(30, 1)) == [(15, 165), (165, 345)]
    assert exporting._shard_ranges(0, 750, Fraction(60000, 1001)) == [(0, 360), (360, 750)]
    monkeypatch.setattr(os, "cpu_count", lambda: 2)
    assert exporting._shard_ranges(0, 600, Fraction(60, 1)) == [(0, 600)]


def test_parallel_export_combines_shards_in_order_and_stops_all_on_failure_or_cancel(
    tmp_path: Path, video: str, city: Path, probed: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    (city / "assets").mkdir(exist_ok=True)
    (city / "assets" / "city.mp4").write_bytes(b"footage")
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 12))
    monkeypatch.setattr(os, "cpu_count", lambda: 8)

    @contextlib.contextmanager
    def hidden_page(*arguments: object) -> Generator[WebPage]:
        yield WebPage(browser="", tab="")

    seen_asked: list[dict[str, Any]] = []
    combined_seen: list[tuple[bytes, bytes | None, int]] = []
    cancelled_shards: list[int] = []
    mode = {"kind": "ok"}
    # Only a shard that is drawing can be stopped, so neither gets anywhere before both are.
    both_drawing = threading.Barrier(2, timeout=10)

    class FakeDrawing:
        def __init__(self, page: WebPage, written: Path, frames: int, on_progress: Callable[[float], None]) -> None:
            self.picture = written / "picture.h264"
            self.sound: Path | None = None
            self.sound_rate = 0
            self.matrix = 1
            self._written = written
            self._frames = frames
            self._on_progress = on_progress
            self._stopped = threading.Event()
            self._index = -1

        def cancel(self) -> None:
            self._stopped.set()
            cancelled_shards.append(self._index)

        def draw(self, asked: dict[str, Any], document: VideoDocument, width: int) -> None:
            self._index = 0 if asked["from"] == 0 else 1
            seen_asked.append({"from": asked["from"], "to": asked["to"], "sound": asked.get("sound")})
            both_drawing.wait()
            if mode["kind"] == "fail" and self._index == 1:
                time.sleep(0.05)
                raise VideoProductionError("broken frame", "video-has-problems")
            if mode["kind"] in ("fail", "cancel"):
                for step in range(1, 20):
                    if self._stopped.wait(0.02):
                        return
                    self._on_progress(step / 20)
                return
            # Finish shard 1 before shard 0 to verify concatenation preserves timeline order, not finish order.
            if self._index == 0:
                time.sleep(0.05)
                self.sound = self._written / "sound.f32"
                self.sound.write_bytes(b"audio-all")
                self.sound_rate = 48000
            self._on_progress(0.5)
            self.picture.write_bytes(f"part-{self._index}".encode())
            self._on_progress(1.0)

    def write_export(
        picture: Path, sound: Path | None, output: Path, rate: Fraction, sound_rate: int, matrix: int
    ) -> None:
        combined_seen.append((picture.read_bytes(), None if sound is None else sound.read_bytes(), sound_rate))
        output.write_bytes(b"mp4")

    monkeypatch.setattr(tools, "hidden_page", hidden_page)
    monkeypatch.setattr(exporting, "_Drawing", FakeDrawing)
    monkeypatch.setattr(ffmpeg, "write_export", write_export)

    progress: list[float] = []
    exported = lib.export_video(video, on_progress=progress.append, workspace=tmp_path)
    assert exported.file.read_bytes() == b"mp4"
    assert sorted(seen_asked, key=lambda item: item["from"]) == [
        {"from": 0, "to": 180, "sound": {"from": 0, "to": 360}},
        {"from": 180, "to": 360, "sound": None},
    ]
    assert combined_seen == [(b"part-0part-1", b"audio-all", 48000)]
    assert (progress[0], progress[-1]) == (0, 1)
    assert progress == sorted(progress)

    mode["kind"] = "fail"
    cancelled_shards.clear()
    with pytest.raises(VideoProductionError, match="broken frame") as failure:
        lib.export_video(video, name="Fail", workspace=tmp_path)
    assert failure.value.reason == "video-has-problems"
    assert 0 in cancelled_shards
    assert not (city / "exports" / "Fail.mp4").exists()

    mode["kind"] = "cancel"
    cancelled_shards.clear()

    def stop(done: float) -> None:
        if done > 0:
            raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        lib.export_video(video, name="Stopped", on_progress=stop, workspace=tmp_path)
    assert set(cancelled_shards) >= {0, 1}
    assert not (city / "exports" / "Stopped.mp4").exists()
    assert not list((city / ".agents" / "cache").glob("export-*"))


@pytest.mark.export
@pytest.mark.skipif(sys.platform != "win32", reason="The hidden browser runs on Windows")
def test_sharded_export_matches_single_worker_frame_for_frame(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    video = lib.create_video("Sharded", 640, 360, 30, workspace=tmp_path).id
    folder = tmp_path / ".video-production" / video
    steps = "nullsrc=s=640x360:r=30:d=3,geq=lum='16+12*mod(N,18)':cb=128:cr=128"
    tagged = ["-c:v", "libx264", "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
    make_media(folder / "assets/city.mp4", ["-f", "lavfi", "-i", steps, *tagged, "-pix_fmt", "yuv420p"])
    make_media(folder / "assets/tone.wav", ["-f", "lavfi", "-i", "sine=f=500:r=48000:d=3", "-ac", "2"])
    drawn = component(folder / "components", "drawn", CANVAS)

    def edit(document: VideoDocument) -> None:
        add_clip(document, "city", 0, 2.5)
        add_clip(document, "drawn", 0, 2.5, "overlay").content = GeneratedContent(type="generated", component=drawn)
        tone = add_clip(document, "tone", 0.5, 1.5, "voice")
        tone.content = tone.content.model_copy(update={"asset": "assets/tone.wav"})

    change(video, tmp_path, edit)

    monkeypatch.setattr(exporting, "PARALLEL_WORKERS", 1)
    single = lib.export_video(video, name="Single", workspace=tmp_path)

    monkeypatch.setattr(exporting, "PARALLEL_WORKERS", 2)
    monkeypatch.setattr(exporting, "PARALLEL_MIN_SECONDS", 2.0)
    progress: list[float] = []
    sharded = lib.export_video(video, name="Sharded", on_progress=progress.append, workspace=tmp_path)

    found_single, found_sharded = ffmpeg.probe(single.file), ffmpeg.probe(sharded.file)
    assert (found_sharded.width, found_sharded.height, found_sharded.fps, found_sharded.has_audio) == (
        found_single.width,
        found_single.height,
        found_single.fps,
        True,
    )
    assert (progress[0], progress[-1]) == (0, 1)
    assert progress == sorted(progress)

    sides = "crop=iw*{}:ih*{}:iw*{}:ih*{}"
    for area in (sides.format(0.1, 0.1, 0.45, 0.1), sides.format(0.1, 0.2, 0.64, 0.6)):
        expected = read_back(single.file, area)
        actual = read_back(sharded.file, area)
        assert len(actual) == len(expected) == 75
        assert actual == [pytest.approx(value, abs=2) for value in expected]

    [starts, ends], swings = heard(sharded.file)
    assert (starts, ends) == (pytest.approx(0.5, abs=0.02), pytest.approx(2.0, abs=0.02))
    assert swings(0.6, 1.4) == pytest.approx(400, abs=4)
