from base64 import b64encode
from collections.abc import Generator
import contextlib
from itertools import pairwise
import json
from pathlib import Path
import sys
from typing import Any

from conftest import add_clip, change, make_media
from PIL import Image
import pytest

from video_production import lib
from video_production.capabilities.tools import tools
from video_production.capabilities.viewing import marks, moments, sheets, viewing
from video_production.schemas import (
    Asset,
    GeneratedContent,
    Mark,
    Reference,
    VideoDocument,
    VideoPictures,
    VideoProductionError,
    ViewedFrame,
    ViewPicture,
    WebPage,
)

FPS = 10


def span(clip: str, start: float, end: float) -> moments.Span:
    return moments.Span(clip, round(start * FPS), round(end * FPS))


def sampled(spans: list[moments.Span], first: int = 0, most: int = 24) -> list[int]:
    return moments.sampled(spans, first, max(each.end for each in spans), FPS, most)


def test_a_sample_has_each_clip_once_and_more_of_long_ones() -> None:
    # The title is in the middle of the first shot, so one frame shows both.
    shots = [span("one", 0, 2), span("title", 0.5, 1.5), span("two", 2, 3)]
    long = sampled([span("long", 0, 10)])

    assert sampled(shots) == [10, 25]
    assert long[0] <= 15
    assert max(after - before for before, after in pairwise(long)) <= moments.SPARSE_SECONDS * FPS


def test_a_flash_does_not_hide_the_shot_under_it_in_a_sample() -> None:
    shot, flash = span("shot", 0, 2), span("flash", 0.9, 1.2)
    frames = sampled([shot, flash])

    assert any(not flash.start <= frame < flash.end for frame in frames)
    # There is room for it as well.
    assert any(flash.start <= frame < flash.end for frame in frames)
    assert not any(flash.start <= frame < flash.end for frame in sampled([shot, flash], most=1))


def test_a_sample_of_many_clips_is_spread_over_all_of_them() -> None:
    frames = sampled([span(f"shot-{index}", index, index + 1) for index in range(60)])

    assert len(frames) == 24
    assert frames[0] < 50
    assert frames[-1] > 550


def test_frames_beside_cuts_and_spread_over_a_clip() -> None:
    spans = [span("one", 0, 1), span("two", 1, 2)]

    assert moments.beside_cuts(spans, 0, 20) == [9, 10]
    assert moments.spread(0, 20, 5) == [0, 5, 10, 14, 19]
    assert moments.spread(3, 4) == [3]


def test_frames_are_as_large_as_fits_on_one_sheet() -> None:
    one, many, tall = (
        sheets.layout_for(count, *size) for count, size in ((1, (1920, 1080)), (24, (1920, 1080)), (4, (1080, 1920)))
    )
    sized = sheets.layout_for(24, 1920, 1080, size=720)

    assert one == (1920, 1080, 1, 1)
    assert (many.columns, many.rows) == (4, 6)
    assert (tall.columns, tall.rows) == (2, 2)
    assert tall.height < 1000
    assert (sized.width, sized.height, sized.columns, sized.rows) == (1280, 720, 1, 2)


class Page:
    """The page that draws, with a small gray picture for every frame it is asked for."""

    asked: dict[str, Any]
    wrong: tuple[dict[str, str], ...] = ()

    def __init__(self, *arguments: object) -> None: ...

    def close(self) -> None: ...

    def ask(self, function: str, asked: dict[str, Any], *more: object) -> None:
        assert function == "drawFrames"
        Page.asked = asked
        picture = Path(asked["folder"]) / "drawn.png"
        Image.new("RGB", (asked["width"], asked["height"]), "gray").save(picture)
        data = b64encode(picture.read_bytes()).decode()
        self._says: list[dict[str, Any]] = [{"kind": "frame", "data": data} for _ in asked["frames"]]
        self._says.append({"kind": "done", "wrong": [*Page.wrong]})

    def said(self, seconds: float) -> dict[str, Any]:
        return self._says.pop(0)


@pytest.fixture
def page(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> type[Page]:
    """What the page is asked for, with no browser opened."""

    @contextlib.contextmanager
    def hidden_page(*arguments: object) -> Generator[WebPage]:
        yield WebPage(browser="", tab="")

    to_draw = viewing.to_draw
    monkeypatch.setattr(tools, "hidden_page", hidden_page)
    monkeypatch.setattr(viewing, "to_draw", lambda *each: to_draw(*each) | {"folder": str(tmp_path)})
    monkeypatch.setattr(viewing, "DrawingPage", Page)
    monkeypatch.setattr(Page, "wrong", ())
    return Page


@pytest.fixture
def cut(tmp_path: Path, video: str, city: Path, probed: list[str]) -> str:
    """The video with two shots of two seconds."""
    (city / "assets").mkdir(exist_ok=True)
    (city / "assets/city.mp4").write_bytes(b"footage")

    def edit(document: VideoDocument) -> None:
        add_clip(document, "one", 0, 2)
        add_clip(document, "two", 2, 2)

    change(video, tmp_path, edit)
    return video


def test_what_is_drawn_goes_by_what_is_asked_for(tmp_path: Path, cut: str, page: type[Page]) -> None:
    def drawn(**asked: Any) -> list[int]:
        lib.view_video(cut, workspace=tmp_path, **asked)
        return page.asked["frames"]

    assert drawn(at=[3.5, 0.5, 4]) == [15, 105, 119]
    assert drawn(start=1, end=2, fps=3) == [30, 40, 50]
    assert drawn(clip="two")[0::7] == [60, 119]
    assert drawn(cuts=True) == [59, 60]


def test_a_look_has_what_is_in_each_frame_and_what_is_wrong(
    tmp_path: Path, city: Path, cut: str, page: type[Page]
) -> None:
    page.wrong = ({"id": "two", "message": "It is broken."},)

    sheet = lib.view_video(cut, at=[0.5, 2.5], workspace=tmp_path)
    alone = lib.view_video(cut, at=[0.5, 2.5], separate=True, size=100, workspace=tmp_path)

    [picture] = sheet.pictures
    assert [(frame.time, frame.shows) for frame in picture.frames] == [(0.5, ["one"]), (2.5, ["two"])]
    assert picture.file.is_relative_to(city / ".agents/cache")
    assert [(problem.where, problem.message) for problem in sheet.problems] == [("two", "It is broken.")]
    # Nothing but the sheet is left of it.
    assert list(picture.file.parent.iterdir()) == [picture.file]
    with Image.open(alone.pictures[1].file) as second:
        assert second.size == (178, 100)


def test_what_cannot_be_looked_at_is_refused(tmp_path: Path, video: str, page: type[Page], request: Any) -> None:
    def refused(**asked: Any) -> str | None:
        with pytest.raises(VideoProductionError) as failure:
            lib.view_video(video, workspace=tmp_path, **asked)
        return failure.value.reason

    empty = refused()
    request.getfixturevalue("cut")
    wrong = [
        {"at": [9]},
        {"start": 5},
        {"clip": "none"},
        {"fps": 0},
        {"fps": 30},
        {"size": 1},
        {"start": 1, "end": 1.5, "cuts": True},
    ]

    assert empty == "empty-video"
    assert [refused(**each) for each in wrong] == ["bad-arguments"] * len(wrong)


def test_marks_are_drawn_on_the_frames_they_are_on(tmp_path: Path) -> None:
    asked: list[tuple[str, list[float]]] = []

    def view(sequence: str, at: list[float]) -> VideoPictures:
        asked.append((sequence, at))
        pictures = []
        # Each frame once, in the order they are in the video.
        for time in sorted({round(each * FPS) / FPS for each in at}):
            file = tmp_path / f"{sequence}-{time}.png"
            Image.new("RGB", (1280, 720), "black").save(file)
            pictures.append(ViewPicture(file=file, frames=[ViewedFrame(time=time, shows=[])]))
        return VideoPictures(pictures=pictures)

    def marked(sequence: str, start: float, *shapes: Any) -> Reference:
        drawn = [Mark(shape=shape, points=[(0.5, 0.5), (0.9, 0.9)]) for shape in shapes]
        return Reference(kind="moment", sequence=sequence, start=start, label="", marks=drawn)

    late, early, nested = marked("main", 2.04, "box", "circle"), marked("main", 1, "arrow"), marked("rain", 0, "sketch")
    unmarked = Reference(kind="clip", id="city", sequence="main", label="City")
    files = marks.draw_marks([late, unmarked, early, nested], FPS, view, tmp_path)

    assert asked == [("main", [2.04, 1]), ("rain", [0])]
    assert [file.name for file in files] == ["marked-1.jpg", "marked-2.jpg", "marked-3.jpg"]
    for file in files:
        with Image.open(file) as picture:
            red, green, blue = picture.convert("RGB").crop((1152, 648, 1153, 649)).tobytes()
            assert picture.size == (1280, 720)
            assert red > 150 > max(green, blue)


def test_a_note_has_its_number_in_the_corner_of_a_frame_with_nothing_drawn_on_it(tmp_path: Path) -> None:
    file = tmp_path / "frame.png"
    Image.new("RGB", (1920, 1080), "black").save(file)
    pictures = VideoPictures(pictures=[ViewPicture(file=file, frames=[ViewedFrame(time=1, shows=[])])])
    notes = [Mark(shape="note", note="Slower"), Mark(shape="note", note="Louder")]
    frame = Reference(kind="moment", sequence="main", start=1, label="", marks=notes)

    [drawn] = marks.draw_marks([frame], FPS, lambda sequence, at: pictures, tmp_path)

    with Image.open(drawn) as picture:
        first, second, past = (picture.convert("L").crop((x, 34, x + 1, 35)).tobytes()[0] for x in (6, 46, 200))
    assert min(first, second) > 80 > past


def test_a_version_is_drawn_with_the_components_it_had(
    tmp_path: Path, city: Path, video: str, page: type[Page]
) -> None:
    folder = city / "components/scene"
    folder.mkdir(parents=True)
    manifest = {"format": 1, "kind": "generator", "title": "Scene"}
    (folder / "component.json").write_text(json.dumps(manifest), encoding="utf-8")
    (folder / "index.js").write_text("export default { render() {} }", encoding="utf-8")

    def edit(document: VideoDocument) -> None:
        add_clip(document, "scene", 0, 1).content = GeneratedContent(type="generated", component="local/scene")

    change(video, tmp_path, edit)
    version = lib.save_version(video, workspace=tmp_path).versions[-1].id
    (folder / "index.js").write_text("export default { render() { changed } }", encoding="utf-8")
    change(video, tmp_path, lambda document: document.sequences["main"].clips.clear())

    seen = lib.view_video(video, at=[0], version=version, workspace=tmp_path)

    own = city / ".agents/cache" / page.asked["own"].partition("/cache/")[2]
    assert seen.pictures[0].frames[0].shows == ["scene"]
    assert (own / "scene/index.js").read_text(encoding="utf-8") == "export default { render() {} }"
    assert seen.problems == []


def test_pictures_of_long_ago_are_gone(
    tmp_path: Path, cut: str, page: type[Page], monkeypatch: pytest.MonkeyPatch
) -> None:
    first = lib.view_video(cut, workspace=tmp_path).pictures[0].file
    lib.view_video(cut, workspace=tmp_path)
    is_kept = first.is_file()
    monkeypatch.setattr(viewing, "KEPT_SECONDS", -1)
    lib.view_video(cut, workspace=tmp_path)

    assert is_kept
    assert not first.exists()


def test_frames_of_files_are_spread_over_them(tmp_path: Path) -> None:
    pictures = tmp_path / "frame.png"
    Image.new("RGBA", (64, 36), (255, 0, 0, 128)).save(pictures)
    asked: list[tuple[str, float]] = []

    def read_frame(path: str, moment: float, height: int) -> Path:
        asked.append((path, moment))
        return pictures

    def file(path: str, **has: Any) -> Asset:
        what: dict[str, Any] = {"width": 640, "height": 360, "kind": "video", **has}
        return Asset(path=path, size_bytes=1, modified="", **what)

    (tmp_path / ".agents").mkdir()
    footage, still = file("assets/a.mp4", duration=4.0), file("assets/b.png", kind="image")
    seen = viewing.view_assets(tmp_path, [footage, still], read_frame)
    short = viewing.view_assets(tmp_path, [footage], read_frame, start=1, end=2)
    with pytest.raises(VideoProductionError) as failure:
        viewing.view_assets(tmp_path, [file("assets/c.wav", kind="audio", width=None)], read_frame)

    assert [frame.time for frame in seen.pictures[0].frames] == [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75, None]
    assert [frame.time for frame in short.pictures[0].frames] == [1.25, 1.75]
    assert failure.value.reason == "no-picture"
    assert pictures.is_file()


BROKEN = 'export default { render({ t }) { if (t > 0.5) throw new Error("It is broken."); } };'


@pytest.mark.export
@pytest.mark.skipif(sys.platform != "win32", reason="The hidden browser runs on Windows")
def test_frames_are_drawn_as_they_are_at_their_moments(tmp_path: Path) -> None:
    video = lib.create_video("City tour", 640, 360, 30, workspace=tmp_path).id
    folder = tmp_path / ".video-production" / video
    # Black for a second, and then white.
    steps = "nullsrc=s=640x360:r=30:d=2,geq=lum='16+219*gte(T,1)':cb=128:cr=128"
    make_media(folder / "assets/city.mp4", ["-f", "lavfi", "-i", steps, "-pix_fmt", "yuv420p"])
    (folder / "components/broken").mkdir(parents=True)
    (folder / "components/broken/index.js").write_text(BROKEN, encoding="utf-8")
    manifest = {"format": 1, "kind": "generator", "title": "Broken"}
    (folder / "components/broken/component.json").write_text(json.dumps(manifest), encoding="utf-8")

    def edit(document: VideoDocument) -> None:
        add_clip(document, "city", 0, 2)
        add_clip(document, "broken", 1, 1, "overlay").content = GeneratedContent(
            type="generated", component="local/broken"
        )

    change(video, tmp_path, edit)

    seen = lib.view_video(video, at=[1.2, 0.2, 0.8, 1.8], separate=True, workspace=tmp_path)

    def light(file: Path) -> object:
        with Image.open(file) as picture:
            assert picture.size == (640, 360)
            return picture.convert("L").getpixel((320, 180))

    # The last has what is said of the broken component in it.
    assert [light(picture.file) for picture in seen.pictures[:3]] == [
        pytest.approx(0, abs=4),
        pytest.approx(0, abs=4),
        pytest.approx(255, abs=4),
    ]
    assert [problem.where for problem in seen.problems] == ["broken"]
    assert "It is broken." in seen.problems[0].message
