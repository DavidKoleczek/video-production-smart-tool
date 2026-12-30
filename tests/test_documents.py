import json
from pathlib import Path
import shutil
import subprocess

from conftest import add_clip, change
import pytest

from video_production import lib
from video_production.schemas import Track, VideoDocument, VideoProductionError
from video_production.shared.documents import document_text, frame_at, parse_document


def document_of(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def test_a_blank_video_has_its_tracks_in_order_and_a_file_without_defaults(tmp_path: Path) -> None:
    created = lib.create_video(title="City Tour!", width=1080, height=1920, fps=23.976, workspace=tmp_path)

    found = lib.read_video(created.id, tmp_path)
    assert (created.id, created.title, created.clips, created.duration) == ("city-tour", "City Tour!", 0, 0)
    assert found.directory == tmp_path / ".video-production" / "city-tour"
    assert [(track.id, track.kind) for track in found.document.sequences["main"].tracks] == [
        ("video-1", "visual"),
        ("overlay", "visual"),
        ("voice", "audio"),
        ("music", "audio"),
        ("effects", "audio"),
    ]
    assert found.problems == []
    data = document_of(found.directory / "video.json")
    assert data["canvas"] == {"width": 1080, "height": 1920}
    assert set(data) == {"format", "title", "canvas", "fps", "sequences"}
    assert set(data["sequences"]["main"]) == {"tracks"}


def test_a_video_has_any_rate_from_1_to_240(tmp_path: Path) -> None:
    rates = [1, 12, 12.5, 23.976, 59.94, 120, 240]

    made = [lib.create_video(title="Any rate", fps=rate, workspace=tmp_path) for rate in rates]

    assert [video.fps for video in made] == rates
    for rate in (0, 0.5, 240.5, float("nan")):
        with pytest.raises(VideoProductionError, match="cannot be the fps of a video") as refused:
            lib.create_video(title="Any rate", fps=rate, workspace=tmp_path)
        assert refused.value.reason == "bad-size"


def test_an_id_is_made_from_the_title_and_numbered_when_it_is_taken(tmp_path: Path) -> None:
    titles = ["Caf\u00e9 au lait", "cafe: AU lait", "\u6771\u4eac", "Components", "CON"]

    ids = [lib.create_video(title=title, workspace=tmp_path).id for title in titles]

    # The workspace's shared components have a folder of that name, and Windows has no folder named con.
    assert ids == ["cafe-au-lait", "cafe-au-lait-2", "video", "components-2", "con-2"]


def test_git_keeps_what_someone_else_needs_to_go_on_with_a_video(tmp_path: Path, video: str, city: Path) -> None:
    git = shutil.which("git")
    if git is None:
        pytest.skip("There is no git here")
    root = city.parent
    kept = {"assets/recordings/city.mp4", "components/title/index.js", "video.json"}
    left_out = {
        ".agents/cache/probes.json",
        ".agents/chats.json",
        ".agents/runs/1/prompt.md",
        ".agents/versions/index.lock",
        ".agents/view.json",
        ".references/films/alley.mp4",
        ".video.json.a1.tmp",
        "exports/City tour.mp4",
    }
    for path in [
        *(city / each for each in kept | left_out),
        root / ".agents/attachments.json",
        root / "components/a.js",
    ]:
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists():
            path.write_text("a", encoding="utf-8")

    subprocess.run([git, "init", "-q", str(tmp_path)], check=True)
    listed = subprocess.run(
        [git, "-C", str(root), "ls-files", "--others", "--exclude-standard"], capture_output=True, text=True, check=True
    ).stdout.splitlines()

    versions = f"{video}/.agents/versions/"
    assert f"{versions}index.json" in listed
    assert any(each.startswith(f"{versions}objects/") for each in listed)
    others = {each for each in listed if not each.startswith(versions)}
    assert others == {".gitignore", "components/a.js", *(f"{video}/{each}" for each in kept)}
    assert not (city / ".agents/.gitignore").exists()


def test_the_gitignore_of_a_workspace_is_the_persons_once_it_is_there(tmp_path: Path, video: str, city: Path) -> None:
    gitignore = city.parent / ".gitignore"
    gitignore.write_text("assets/old/\n", encoding="utf-8")

    lib.create_video(title="Second", workspace=tmp_path)
    changed = gitignore.read_text(encoding="utf-8")
    gitignore.unlink()
    lib.create_video(title="Third", workspace=tmp_path)

    assert changed == "assets/old/\n"
    assert gitignore.is_file()


def test_the_video_changed_last_is_listed_first_and_a_broken_one_says_why(tmp_path: Path) -> None:
    for title in ("First", "Second", "Third"):
        lib.create_video(title=title, workspace=tmp_path)
    root = tmp_path / ".video-production"
    (root / "second" / "video.json").write_text('{"format": 1,', encoding="utf-8")
    (root / "not-a-video").mkdir()

    videos = {video.id: video for video in lib.list_videos(tmp_path).videos}
    change("first", tmp_path, lambda document: add_clip(document, "city", 1, 2.5))

    assert set(videos) == {"first", "second", "third"}
    assert "Invalid JSON" in (videos["second"].problem or "")
    listed = lib.list_videos(tmp_path).videos[0]
    assert (listed.id, listed.duration, listed.clips) == ("first", 3.5, 1)


def test_a_missing_video_and_workspace_are_named(tmp_path: Path, video: str) -> None:
    with pytest.raises(VideoProductionError, match="city-tour") as missing:
        lib.read_video("nope", tmp_path)
    with pytest.raises(VideoProductionError) as nowhere:
        lib.list_videos(tmp_path / "nowhere")

    assert missing.value.reason == "no-such-video"
    assert nowhere.value.reason == "no-such-workspace"
    assert lib.read_video("City-Tour", tmp_path / ".video-production").id == video


def test_a_duplicate_has_the_files_and_none_of_the_history(tmp_path: Path, video: str) -> None:
    folder = tmp_path / ".video-production" / video
    (folder / "assets" / "notes.txt").write_text("hello", encoding="utf-8")
    lib.save_version(video, "Second", workspace=tmp_path)
    lib.send_message(video, "Hello", workspace=tmp_path)

    copy = lib.duplicate_video(video, workspace=tmp_path)

    assert (copy.id, copy.title) == ("city-tour-copy", "City tour copy")
    assert (folder.parent / copy.id / "assets" / "notes.txt").read_text(encoding="utf-8") == "hello"
    assert [version.label for version in lib.list_versions(copy.id, tmp_path).versions] == ["Created"]
    assert lib.read_chats(copy.id, tmp_path).chats == []


def test_a_deleted_video_goes_to_the_trash(tmp_path: Path, video: str, trashed: Path) -> None:
    lib.delete_video(video, tmp_path)

    assert (trashed / video / "video.json").is_file()
    assert lib.list_videos(tmp_path).videos == []


@pytest.mark.parametrize(
    ("time", "fps", "frame"), [(2.5 / 30, 30, 3), (0.5 / 30, 30, 1), (1.001, 29.97, 30), (1, 23.976, 24), (0, 60, 0)]
)
def test_a_moment_is_the_frame_it_is_nearest_to_with_halves_up(time: float, fps: float, frame: int) -> None:
    assert frame_at(time, fps) == frame


def test_a_document_is_written_with_what_fits_on_a_line_on_one(tmp_path: Path, video: str) -> None:
    document = change(video, tmp_path, lambda document: add_clip(document, "city", 1.0, 2.0))

    text = document_text(document)

    assert '"start": 1, "duration": 2,' in text
    assert '{"id": "video-1", "kind": "visual", "name": "Video"},' in text
    assert parse_document(text, "it") == document


def test_a_broken_document_names_the_file_and_each_place_that_is_not_right(tmp_path: Path, video: str) -> None:
    path = tmp_path / ".video-production" / video / "video.json"
    data = document_of(path)
    data["sequences"]["main"]["clips"] = {
        "city": {
            "track": "video-1",
            "start": 0,
            "durration": 2,
            "content": {"type": "media", "asset": "C:/city.mp4"},
            "layout": {"x": {"$keys": [{"t": 0}]}, "y": "left"},
        }
    }
    path.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(VideoProductionError) as failure:
        lib.read_video(video, tmp_path)

    message = str(failure.value)
    assert failure.value.reason == "bad-document"
    assert str(path) in message
    clip = "sequences.main.clips.city"
    assert f"- {clip}.durration: Extra inputs are not permitted" in message
    assert f"- {clip}.duration: Field required" in message
    assert f"- {clip}.content.asset: " in message
    assert f"- {clip}.layout.x.$keys.0.v: Field required" in message
    assert f"- {clip}.layout.y: " in message


def test_a_document_saved_by_an_editor_with_a_byte_order_mark_is_read(tmp_path: Path, video: str) -> None:
    path = tmp_path / ".video-production" / video / "video.json"
    path.write_text(path.read_text(encoding="utf-8"), encoding="utf-8-sig")

    assert lib.read_video(video, tmp_path).document.title == "City tour"


def test_a_document_that_cannot_be_written_is_named(
    tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(path: Path, content: str) -> None:
        raise PermissionError("it is open")

    monkeypatch.setattr("video_production.shared.documents.write_atomically", refuse)

    with pytest.raises(VideoProductionError, match="it is open") as failure:
        change(video, tmp_path, lambda document: setattr(document, "title", "Other"))

    assert failure.value.reason == "not-written"
    assert "video.json" in str(failure.value)


def two_edits(workspace: Path, video: str) -> tuple[VideoDocument, VideoDocument, VideoDocument]:
    """A document with two clips and a copy of it for each of two to edit."""
    base = change(video, workspace, lambda document: (add_clip(document, "a", 0, 2), add_clip(document, "b", 2, 2)))
    return base, base.model_copy(deep=True), base.model_copy(deep=True)


def test_two_who_change_different_things_both_keep_their_work(tmp_path: Path, video: str) -> None:
    base, person, agent = two_edits(tmp_path, video)
    person.sequences["main"].clips["a"].start = 0.5
    del person.sequences["main"].clips["b"]
    person.sequences["main"].tracks.insert(1, Track(id="video-2", kind="visual"))
    agent.sequences["main"].clips["a"].note = "The skyline"
    agent.sequences["main"].tracks[0].name = "Pictures"
    add_clip(agent, "c", 4, 1)
    agent.sequences["main"].tracks.append(Track(id="wind", kind="audio"))
    lib.save_video(video, agent, base, tmp_path)

    saved = lib.save_video(video, person, base, tmp_path)

    main = saved.document.sequences["main"]
    assert saved.conflicts == []
    assert (main.clips["a"].start, main.clips["a"].note, set(main.clips)) == (0.5, "The skyline", {"a", "c"})
    ids = [track.id for track in main.tracks]
    assert ids == ["video-1", "video-2", "overlay", "voice", "music", "effects", "wind"]
    assert main.tracks[0].name == "Pictures"
    on_disk = lib.read_video(video, tmp_path)
    assert (on_disk.document, on_disk.revision) == (saved.document, saved.revision)


def test_what_both_changed_is_what_is_saved_now_and_is_named(tmp_path: Path, video: str) -> None:
    base, person, agent = two_edits(tmp_path, video)
    person.sequences["main"].clips["a"].start = 0.5
    agent.sequences["main"].clips["a"].start = 0.75
    agent.sequences["main"].clips["b"].enabled = False
    lib.save_video(video, agent, base, tmp_path)

    saved = lib.save_video(video, person, base, tmp_path)

    assert saved.conflicts == ["sequences.main.clips.a.start"]
    assert saved.document.sequences["main"].clips["a"].start == 0.5
    assert not saved.document.sequences["main"].clips["b"].enabled


def test_content_of_two_kinds_is_never_mixed(tmp_path: Path, video: str) -> None:
    base, person, agent = two_edits(tmp_path, video)
    clip = person.sequences["main"].clips["a"].model_dump()
    clip["content"] = {"type": "sequence", "sequence": "main"}
    person = VideoDocument.model_validate(
        {
            **person.model_dump(),
            "sequences": {"main": {**person.sequences["main"].model_dump(), "clips": {"a": clip}}},
        }
    )
    agent.sequences["main"].clips["a"].content = (
        agent.sequences["main"].clips["a"].content.model_copy(update={"speed": 2.0})
    )
    lib.save_video(video, agent, base, tmp_path)

    saved = lib.save_video(video, person, base, tmp_path)

    assert saved.conflicts == ["sequences.main.clips.a.content"]
    assert saved.document.sequences["main"].clips["a"].content.type == "sequence"


def test_an_edit_of_the_file_itself_is_kept_and_a_broken_one_is_left_alone(tmp_path: Path, video: str) -> None:
    base, person, _ = two_edits(tmp_path, video)
    path = tmp_path / ".video-production" / video / "video.json"
    data = document_of(path)
    data["title"] = "City tour, shorter"
    path.write_text(json.dumps(data, indent=4), encoding="utf-8")
    person.sequences["main"].clips["a"].start = 0.5

    saved = lib.save_video(video, person, base, tmp_path)

    assert (saved.document.title, saved.document.sequences["main"].clips["a"].start) == ("City tour, shorter", 0.5)
    path.write_text("{", encoding="utf-8")
    with pytest.raises(VideoProductionError, match="Invalid JSON"):
        lib.save_video(video, person, base, tmp_path)
    assert path.read_text(encoding="utf-8") == "{"


def test_what_does_not_hold_together_is_named_with_its_place(tmp_path: Path, video: str) -> None:
    data = lib.read_video(video, tmp_path).document.model_dump(by_alias=True)
    main = data["sequences"]["main"]
    city = {"type": "media", "asset": "assets/city.mp4"}
    main["tracks"][2]["into"] = "overlay"
    main["tracks"][3]["duck"] = {"under": ["narrator"]}
    main["tracks"][3]["into"], main["tracks"][4]["into"] = "effects", "music"
    main["clips"] = {
        "a": {"track": "video-1", "start": 0, "duration": 2, "content": city},
        # Ends 1 frame after the next one starts, and the one after that is inside it.
        "b": {"track": "video-1", "start": 2, "duration": 2 + 1 / 30, "content": {"type": "sequence", "sequence": "b"}},
        "c": {"track": "video-1", "start": 4, "duration": 1, "content": {"type": "sequence", "sequence": "main"}},
        "d": {"track": "nowhere", "start": 0, "duration": 1, "content": {"type": "sequence", "sequence": "gone"}},
        "e": {
            "track": "overlay",
            "start": 0,
            "duration": 1,
            "content": {"type": "generated", "component": "local/nope"},
        },
        "f": {
            "track": "overlay",
            "start": 2,
            "duration": 1,
            "content": {"type": "generated", "component": "local/card", "params": {"text": "Hi", "txet": "Hi"}},
            "effects": [{"id": "blur", "component": "local/card"}],
        },
    }
    main["transitions"] = {
        "gap": {"left": "e", "right": "f", "duration": 1, "component": "local/wipe"},
        "gone": {"right": "z", "duration": 1, "component": "local/wipe"},
        "none": {"duration": 1, "component": "local/wipe"},
    }
    data["sequences"]["b"] = {"clips": {}, "tracks": []}
    components = tmp_path / ".video-production" / video / "components"
    text = {"id": "text", "label": "Text", "type": "text", "default": ""}
    for id, kind, params in (("card", "generator", [text]), ("wipe", "transition", [])):
        (components / id).mkdir(parents=True)
        manifest = {"format": 1, "kind": kind, "title": id, "params": params}
        (components / id / "component.json").write_text(json.dumps(manifest), encoding="utf-8")
        (components / id / "index.js").write_text("export default {}", encoding="utf-8")

    saved = lib.save_video(video, VideoDocument.model_validate(data), workspace=tmp_path)

    found = {problem.where: problem.message for problem in saved.problems}
    at = "sequences.main"
    assert found.keys() == {
        f"{at}.tracks.voice.into",
        f"{at}.tracks.music.into",
        f"{at}.tracks.effects.into",
        f"{at}.tracks.music.duck.under",
        f"{at}.clips.a.content.asset",
        f"{at}.clips.c.start",
        f"{at}.clips.c.content.sequence",
        f"{at}.clips.d.track",
        f"{at}.clips.d.content.sequence",
        f"{at}.clips.e.content.component",
        f"{at}.clips.f.content.params.txet",
        f"{at}.clips.f.effects.blur.component",
        f"{at}.transitions.gap",
        f"{at}.transitions.gone.right",
        f"{at}.transitions.none",
    }
    assert "The audio tracks are: voice, music, effects." in found[f"{at}.tracks.voice.into"]
    assert "round without end" in found[f"{at}.tracks.music.into"]
    assert "overlaps 'b' by 1 frame on" in found[f"{at}.clips.c.start"]
    assert "play itself without end" in found[f"{at}.clips.c.content.sequence"]
    assert "The params are: text." in found[f"{at}.clips.f.content.params.txet"]
    assert lib.check_video(video, tmp_path) == saved.problems


def test_a_missing_main_sequence_is_a_problem_and_not_a_failure(tmp_path: Path, video: str) -> None:
    changed = change(video, tmp_path, lambda document: setattr(document, "main", "gone"))

    assert changed.main == "gone"
    assert [problem.where for problem in lib.check_video(video, tmp_path)] == ["main"]
    assert lib.list_videos(tmp_path).videos[0].duration == 0
