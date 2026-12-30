from array import array
import io
import json
from pathlib import Path
import shutil
from typing import Any
import wave

from conftest import add_clip, change, make_media, with_plan
from PIL import Image
import pytest

from video_production import lib
from video_production.schemas import AppliedEffect, GeneratedContent, Key, Keys, VideoProductionError


def write(path: Path, text: str = "hello") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


def test_files_are_listed_with_what_they_hold_and_read_once(tmp_path: Path, video: str, probed: list[str]) -> None:
    assets = tmp_path / ".video-production" / video / "assets"
    for name in ("b.mp4", "A.png", "shots/c.MOV", "data.csv", ".hidden.mp4", "Thumbs.db"):
        write(assets / name)
    (assets / "empty").mkdir()

    listing = lib.list_assets(video, tmp_path)

    assert [(asset.path, asset.kind) for asset in listing.assets] == [
        ("assets/A.png", "image"),
        ("assets/b.mp4", "video"),
        ("assets/data.csv", "other"),
        ("assets/shots/c.MOV", "video"),
    ]
    assert listing.folders == ["assets/empty", "assets/shots"]
    assert (listing.assets[1].duration, listing.assets[1].width, listing.assets[1].has_audio) == (4, 640, True)
    assert sorted(probed) == ["A.png", "b.mp4", "c.MOV"]
    assert lib.list_assets(video, tmp_path) == listing
    assert len(probed) == 3
    write(assets / "b.mp4", "something else")
    lib.list_assets(video, tmp_path)
    assert probed[3:] == ["b.mp4"]


def test_files_and_folders_come_in_under_free_names(tmp_path: Path, video: str) -> None:
    source = tmp_path / "from"
    for name in ("notes.txt", "day/one.txt", "day/raw/two.txt", "day/.git/config"):
        write(source / name)

    first = lib.import_assets(video, [source / "notes.txt", source / "day", tmp_path / "gone.txt"], workspace=tmp_path)
    second = lib.import_assets(video, [source / "notes.txt", source / "day"], workspace=tmp_path)
    third = lib.import_assets(video, [source / "notes.txt"], folder="kept/here", workspace=tmp_path)

    assert first.assets == ["assets/notes.txt", "assets/day/one.txt", "assets/day/raw/two.txt"]
    assert [refusal.reason for refusal in first.refused] == ["no-such-file"]
    assert second.assets == ["assets/notes (2).txt", "assets/day (2)/one.txt", "assets/day (2)/raw/two.txt"]
    assert third.assets == ["assets/kept/here/notes.txt"]
    assert (source / "notes.txt").is_file()
    folder = tmp_path / ".video-production" / video
    inside = lib.import_assets(video, [folder / "assets" / "notes.txt"], workspace=tmp_path)
    assert inside.assets == ["assets/notes.txt"]
    assert len(lib.list_assets(video, tmp_path).assets) == 7


def test_what_names_a_file_follows_it_when_it_or_its_folder_moves(tmp_path: Path, video: str) -> None:
    assets = tmp_path / ".video-production" / video / "assets"
    write(assets / "city.mp4")
    write(assets / "city.mp4.txt")

    def use(document) -> None:
        add_clip(document, "city", 0, 2)
        card = add_clip(document, "card", 2, 2)
        card.content = GeneratedContent(
            type="generated",
            component="local/card",
            params={"picture": "assets/city.mp4", "text": "assets/city.mp4.txt", "all": ["assets/city.mp4"]},
        )
        keys = Keys(keys=[Key(t=0, v="assets/city.mp4")])
        card.effects = [AppliedEffect(id="grade", component="local/grade", params={"table": keys})]
        with_plan(
            document,
            {
                "id": "intro",
                "title": "assets/city.mp4",
                "assets": [{"id": "clip", "asset": "assets/city.mp4", "description": "assets/city.mp4"}],
            },
            {"id": "outro"},
        )

    change(video, tmp_path, use)

    now = lib.move_asset(video, "city.mp4", "assets/shots/skyline", workspace=tmp_path)
    lib.move_asset(video, "assets/shots", "assets/footage", workspace=tmp_path)

    path = "assets/footage/skyline.mp4"
    assert now == "assets/shots/skyline.mp4"
    assert (assets / "footage" / "skyline.mp4").is_file()
    data = json.loads((assets.parent / "video.json").read_text(encoding="utf-8"))
    clips = data["sequences"]["main"]["clips"]
    assert clips["city"]["content"]["asset"] == path
    assert clips["card"]["content"]["params"] == {"picture": path, "text": "assets/city.mp4.txt", "all": [path]}
    assert clips["card"]["effects"][0]["params"]["table"] == {"$keys": [{"t": 0, "v": path}]}
    # What is written in a plan is words, whatever they are; only linked asset paths follow.
    assert data["meta"]["plan"]["sections"][0] == {
        "id": "intro",
        "title": "assets/city.mp4",
        "assets": [{"id": "clip", "asset": path, "description": "assets/city.mp4"}],
    }


def test_a_file_that_only_the_plan_shows_can_move_to_the_references(tmp_path: Path, video: str) -> None:
    write(tmp_path / ".video-production" / video / "assets" / "old.mp4")
    change(
        video,
        tmp_path,
        lambda document: with_plan(document, {"id": "intro", "assets": [{"id": "old", "asset": "assets/old.mp4"}]}),
    )
    lib.save_version(video, workspace=tmp_path)

    moved = lib.move_asset(video, "assets/old.mp4", ".references/", workspace=tmp_path)

    assert moved == ".references/old.mp4" == lib.read_plan(video, tmp_path).plan.sections[0].assets[0].asset
    assert lib.check_video(video, tmp_path) == []
    # Files that are only organized are not worth a version.
    assert lib.list_versions(video, tmp_path).unsaved_parts == []


@pytest.mark.parametrize(
    "plan",
    ["none", {"sections": "none"}, {"sections": ["none", {"assets": "none"}, {"assets": ["none", {"asset": 1}]}]}],
)
def test_a_file_moves_whatever_shape_the_plan_has(plan: Any, tmp_path: Path, video: str) -> None:
    write(tmp_path / ".video-production" / video / "assets" / "old.mp4")
    change(video, tmp_path, lambda document: document.meta.update(plan=plan))

    assert lib.move_asset(video, "assets/old.mp4", "assets/new.mp4", workspace=tmp_path) == "assets/new.mp4"
    assert lib.read_video(video, tmp_path).document.meta["plan"] == plan


def test_a_name_that_is_taken_is_refused_or_numbered(tmp_path: Path, video: str) -> None:
    assets = tmp_path / ".video-production" / video / "assets"
    write(assets / "a.txt")
    write(assets / "b.txt", "other")

    with pytest.raises(VideoProductionError) as taken:
        lib.move_asset(video, "assets/a.txt", "assets/b.txt", workspace=tmp_path)
    assert taken.value.reason == "already-exists"
    assert lib.move_asset(video, "assets/a.txt", "assets/b.txt", True, tmp_path) == "assets/b (2).txt"
    assert lib.move_asset(video, "assets/b.txt", "assets/B.txt", workspace=tmp_path) == "assets/B.txt"
    assert (assets / "B.txt").read_text(encoding="utf-8") == "other"


def test_a_copy_leaves_the_clips_on_the_file_it_was_made_from(tmp_path: Path, video: str) -> None:
    assets = tmp_path / ".video-production" / video / "assets"
    write(assets / "shots" / "city.mp4")
    write(assets / "shots" / ".arriving")
    (assets / "shots" / "raw").mkdir()
    lib.move_asset(video, "assets/shots/city.mp4", "assets/city.mp4", workspace=tmp_path)
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))
    document = (assets.parent / "video.json").read_bytes()

    beside = lib.copy_asset(video, "city.mp4", "assets/city", numbered=True, workspace=tmp_path)
    inside = lib.copy_asset(video, "city.mp4", "shots/", workspace=tmp_path)
    folder = lib.copy_asset(video, "shots", "assets/b-roll/shots", workspace=tmp_path)

    assert (beside, inside, folder) == ("assets/city (2).mp4", "assets/shots/city.mp4", "assets/b-roll/shots")
    listing = lib.list_assets(video, tmp_path)
    assert [asset.path for asset in listing.assets] == [
        "assets/b-roll/shots/city.mp4",
        "assets/city (2).mp4",
        "assets/city.mp4",
        "assets/shots/city.mp4",
    ]
    assert "assets/b-roll/shots/raw" in listing.folders
    assert (assets / "city (2).mp4").stat().st_mtime_ns == (assets / "city.mp4").stat().st_mtime_ns
    assert not (assets / "b-roll" / "shots" / ".arriving").exists()
    assert (assets.parent / "video.json").read_bytes() == document


def test_a_copy_that_cannot_be_made_leaves_nothing(tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch) -> None:
    assets = tmp_path / ".video-production" / video / "assets"
    write(assets / "shots" / "a.txt")

    def reason(path: str, to: str) -> str | None:
        with pytest.raises(VideoProductionError) as refused:
            lib.copy_asset(video, path, to, workspace=tmp_path)
        return refused.value.reason

    def full(source: Path, target: Path) -> None:
        target.write_text("h", encoding="utf-8")
        raise OSError("No space left on device")

    assert reason("shots/a.txt", "shots/a.txt") == "already-exists"
    assert reason("shots", "shots/inside") == "bad-path"
    assert reason("gone.txt", "b.txt") == "no-such-asset"
    monkeypatch.setattr(shutil, "copy2", full)
    assert reason("shots/a.txt", "b.txt") == "not-written"
    assert [path.name for path in assets.rglob("*")] == ["shots", "a.txt"]


@pytest.mark.parametrize("path", ["../video.json", "/city.mp4", "C:/city.mp4", "assets/.hidden", "assets/a?.txt", ""])
def test_a_path_outside_the_assets_is_refused(tmp_path: Path, video: str, path: str) -> None:
    write(tmp_path / ".video-production" / video / "assets" / "a.txt")

    with pytest.raises(VideoProductionError) as refused:
        lib.move_asset(video, "a.txt", path, workspace=tmp_path)
    assert refused.value.reason == "bad-path"
    with pytest.raises(VideoProductionError):
        lib.create_asset_folder(video, path, tmp_path)
    with pytest.raises(VideoProductionError):
        lib.delete_asset(video, path, tmp_path)


def test_a_deleted_file_goes_to_the_trash_and_its_clip_is_a_problem(tmp_path: Path, video: str, trashed: Path) -> None:
    write(tmp_path / ".video-production" / video / "assets" / "city.mp4")
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))
    assert lib.check_video(video, tmp_path) == []

    lib.delete_asset(video, "assets/city.mp4", tmp_path)

    assert (trashed / "city.mp4").is_file()
    assert [problem.where for problem in lib.check_video(video, tmp_path)] == [
        "sequences.main.clips.city.content.asset"
    ]


@pytest.fixture
def footage(tmp_path: Path, video: str) -> Path:
    """The video's assets, with a second of footage with a tone, and files made from it."""
    assets = tmp_path / ".video-production" / video / "assets"
    picture = ["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=1"]
    sound = ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"]
    plain = make_media(assets / "plain.mp4", [*picture, *sound, "-pix_fmt", "yuv420p"])
    make_media(assets / "upright.mp4", ["-display_rotation", "90", "-i", str(plain), "-c", "copy"])
    make_media(assets / "ntsc.mov", ["-i", str(plain), "-r", "30000/1001", "-an"])
    make_media(assets / "sound.mp4", ["-i", str(plain), "-vn"])
    make_media(assets / "still.png", ["-i", str(plain), "-frames:v", "1"])
    return assets


@pytest.mark.ffmpeg
def test_a_file_outside_the_assets_is_looked_at_by_its_whole_path(tmp_path: Path, video: str) -> None:
    style = tmp_path / "style.png"
    Image.new("RGB", (64, 36), "red").save(style)

    [picture] = lib.view_assets(video, [str(style)], workspace=tmp_path).pictures
    with pytest.raises(VideoProductionError) as refused:
        lib.read_thumbnail(video, str(style), workspace=tmp_path)

    assert picture.frames[0].shows == [style.as_posix()]
    assert refused.value.reason in ("bad-path", "no-such-asset")


@pytest.mark.ffmpeg
def test_media_is_read_as_it_is_shown(tmp_path: Path, video: str, footage: Path) -> None:
    (footage / "broken.mp4").write_text("not a video", encoding="utf-8")
    # A pipe cannot be gone back to, so the length is never written in it, as when a browser records.
    unsaid = footage / "unsaid.webm"
    make_media(unsaid, ["-i", str(footage / "plain.mp4"), "-an", "-c:v", "libvpx", "-live", "1"])

    found = {asset.path.removeprefix("assets/"): asset for asset in lib.list_assets(video, tmp_path).assets}

    def facts(name: str) -> tuple:
        asset = found[name]
        return asset.kind, asset.width, asset.height, asset.fps, asset.duration, asset.has_audio

    assert facts("plain.mp4") == ("video", 640, 360, 30, 1, True)
    assert facts("upright.mp4") == ("video", 360, 640, 30, 1, True)
    assert facts("ntsc.mov")[:4] == ("video", 640, 360, 29.97)
    assert facts("sound.mp4") == ("audio", None, None, None, 1, True)
    assert facts("still.png") == ("image", 640, 360, None, None, False)
    assert facts("unsaid.webm") == ("video", 640, 360, 30, 1, False)
    assert facts("broken.mp4") == ("video", None, None, None, None, False)


@pytest.mark.ffmpeg
def test_filmstrips_thumbnails_and_peaks_are_made_once_until_the_file_changes(
    tmp_path: Path, video: str, footage: Path
) -> None:
    cache = footage.parent / ".agents" / "cache"

    strip = lib.read_filmstrip(video, "assets/plain.mp4", tmp_path)
    made = (cache / strip.file).stat().st_mtime_ns
    peaks = lib.read_peaks(video, "assets/plain.mp4", tmp_path)
    thumbnail = lib.read_thumbnail(video, "assets/upright.mp4", at=99, height=100, workspace=tmp_path)

    assert (strip.count, strip.interval, strip.tile_width, strip.tile_height) == (2, 0.5, 128, 72)
    assert lib.read_filmstrip(video, "assets/plain.mp4", tmp_path) == strip
    assert (cache / strip.file).stat().st_mtime_ns == made
    assert peaks.rate == 100
    assert 98 <= len(peaks.peaks) <= 104
    assert 0.1 < max(peaks.peaks) < 0.2
    lib.import_assets(video, [cache / strip.file, thumbnail], workspace=tmp_path)
    sizes = {asset.path: (asset.width, asset.height) for asset in lib.list_assets(video, tmp_path).assets}
    assert sizes[f"assets/{strip.file}"] == (256, 72)
    assert sizes[f"assets/{thumbnail.name}"] == (56, 100)

    make_media(footage / "plain.mp4", ["-f", "lavfi", "-i", "testsrc2=size=320x320:rate=10:duration=3"])
    again = lib.read_filmstrip(video, "assets/plain.mp4", tmp_path)

    assert (again.count, again.tile_width) == (6, 72)
    assert not (cache / strip.file).exists()
    with pytest.raises(VideoProductionError) as silent:
        lib.read_peaks(video, "assets/plain.mp4", tmp_path)
    assert silent.value.reason == "no-sound"


@pytest.mark.ffmpeg
def test_a_piece_of_sound_is_exactly_as_long_and_where_it_was_asked_for(
    tmp_path: Path, video: str, footage: Path
) -> None:
    # Silent for its first half, and as loud as can be after.
    step = "aevalsrc='gt(t,0.5)':sample_rate=48000:duration=1"
    make_media(footage / "step.wav", ["-f", "lavfi", "-i", step])

    with wave.open(io.BytesIO(lib.read_sound(video, "assets/step.wav", 0.4, 0.2, tmp_path))) as piece:
        assert (piece.getframerate(), piece.getnchannels(), piece.getnframes()) == (48000, 1, 9600)
        samples = array("h", piece.readframes(9600))
    assert max(samples[:4790]) == 0
    assert min(samples[4810:]) > 32000
    with pytest.raises(VideoProductionError) as silent:
        lib.read_sound(video, "assets/still.png", 0, 1, tmp_path)
    assert silent.value.reason == "no-sound"


@pytest.mark.ffmpeg
def test_sound_that_starts_after_the_picture_stays_where_it_is(tmp_path: Path, video: str, footage: Path) -> None:
    picture = ["-f", "lavfi", "-i", "testsrc2=size=64x64:rate=30:duration=2"]
    tone = ["-itsoffset", "1", "-f", "lavfi", "-i", "sine=sample_rate=48000:duration=1"]
    make_media(footage / "late.mp4", [*picture, *tone])

    peaks = lib.read_peaks(video, "assets/late.mp4", tmp_path).peaks
    with wave.open(io.BytesIO(lib.read_sound(video, "assets/late.mp4", 0.5, 1, tmp_path))) as piece:
        samples = array("h", piece.readframes(48000))

    assert max(peaks[:95]) == 0
    assert min(peaks[105:195]) > 0.1
    assert len(samples) == 48000
    assert max(samples[:22000]) == 0
    assert max(samples[26000:]) > 3000


@pytest.mark.ffmpeg
def test_a_thumbnail_keeps_what_can_be_seen_through(tmp_path: Path, video: str, footage: Path) -> None:
    half = "color=red:size=64x64:rate=1:duration=1,format=rgba,geq=r=255:g=0:b=0:a='if(lt(X,32),0,255)'"
    palette = "split[a][b];[a]palettegen[p];[b][p]paletteuse"
    make_media(footage / "badge.png", ["-f", "lavfi", "-i", f"{half},{palette}", "-frames:v", "1"])

    thumbnail = lib.read_thumbnail(video, "assets/badge.png", height=32, workspace=tmp_path)

    pixels = make_media(tmp_path / "badge.raw", ["-i", str(thumbnail), "-f", "rawvideo", "-pix_fmt", "rgba"])
    row = pixels.read_bytes()[: 32 * 4]
    assert (row[3], row[-1]) == (0, 255)
