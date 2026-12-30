from datetime import UTC, datetime, timedelta
from pathlib import Path
import shutil

from conftest import add_clip, change
import pytest

from video_production import lib
from video_production.capabilities.assets import assets as assets_module
from video_production.capabilities.versions import comparing
from video_production.schemas import MediaContent, Reference, VideoProductionError


def write(path: Path, text: str = "hello") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


@pytest.fixture
def films(tmp_path: Path) -> Path:
    """A folder of the person's own, outside the video."""
    folder = tmp_path / "films"
    for name in ("alley.txt", "night/rain.txt", ".hidden.txt", "node_modules/a.txt"):
        write(folder / name)
    return folder


def reason(call, *arguments, **named) -> str | None:
    with pytest.raises(VideoProductionError) as refused:
        call(*arguments, **named)
    return refused.value.reason


def contents(folder: Path) -> dict[str, str]:
    return {
        path.relative_to(folder).as_posix(): path.read_text(encoding="utf-8")
        for path in folder.rglob("*")
        if path.is_file()
    }


def test_references_are_apart_from_the_assets(tmp_path: Path, video: str, city: Path, probed: list[str]) -> None:
    source = tmp_path / "from"
    write(source / "mood.png")
    write(source / "opening" / "titles.mp4")
    before = lib.read_changes(video, tmp_path)

    added = lib.add_references(video, [source / "mood.png", source / "opening", tmp_path / "gone"], workspace=tmp_path)
    again = lib.add_references(video, [source / "mood.png"], workspace=tmp_path)
    listing = lib.list_references(video, tmp_path)
    after = lib.read_changes(video, tmp_path)

    assert added.assets == [".references/mood.png", ".references/opening/titles.mp4"]
    assert [refusal.reason for refusal in added.refused] == ["no-such-file"]
    assert again.assets == [".references/mood (2).png"]
    assert [(each.path, each.kind) for each in listing.assets] == [
        (".references/mood (2).png", "image"),
        (".references/mood.png", "image"),
        (".references/opening/titles.mp4", "video"),
    ]
    assert (listing.folders, listing.linked) == ([".references/opening"], [])
    assert listing.where(".references/mood.png") == city / ".references" / "mood.png"
    assert lib.list_assets(video, tmp_path).assets == []
    assert (before.assets, before.references == after.references) == (after.assets, False)


def test_a_video_without_a_folder_for_references_gets_one_with_the_first(
    tmp_path: Path, video: str, city: Path
) -> None:
    shutil.rmtree(city / ".references")

    assert lib.list_references(video, tmp_path).assets == []
    added = lib.add_references(video, [write(tmp_path / "a.txt")], workspace=tmp_path)

    assert added.assets == [".references/a.txt"]


def test_a_linked_folder_is_listed_from_where_it_is(tmp_path: Path, video: str, city: Path, films: Path) -> None:
    write(city / ".references" / "films" / "own.txt")

    linked = lib.add_references(video, [films, films, films / "alley.txt"], link=True, workspace=tmp_path)
    listing = lib.list_references(video, tmp_path)

    assert linked.assets == [".references/films (2)", ".references/films (2)"]
    assert [refusal.reason for refusal in linked.refused] == ["no-such-folder"]
    assert [each.path for each in listing.assets] == [
        ".references/films (2)/alley.txt",
        ".references/films (2)/night/rain.txt",
        ".references/films/own.txt",
    ]
    assert listing.folders == [".references/films", ".references/films (2)", ".references/films (2)/night"]
    assert listing.where(".references/films (2)/night/rain.txt") == films / "night" / "rain.txt"
    assert listing.where(".references/films/own.txt") == city / ".references" / "films" / "own.txt"
    assert not (city / ".references" / "films (2)").exists()
    copied = lib.duplicate_video(video, workspace=tmp_path)
    assert len(lib.list_references(copied.id, tmp_path).assets) == 3


def test_a_linked_folder_says_when_it_is_gone_or_not_all_there(
    tmp_path: Path, video: str, films: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(assets_module, "MOST_LINKED_FILES", 1)
    lib.add_references(video, [films], link=True, workspace=tmp_path)
    cut = lib.list_references(video, tmp_path)
    films.rename(tmp_path / "moved")
    gone = lib.list_references(video, tmp_path)

    assert ([each.path for each in cut.assets], cut.linked[0].is_cut) == ([".references/films/alley.txt"], True)
    assert not cut.linked[0].is_missing
    assert (gone.assets, gone.linked[0].is_missing, gone.folders) == ([], True, [".references/films"])


def test_nothing_in_a_linked_folder_is_changed(tmp_path: Path, video: str, films: Path, trashed: Path) -> None:
    lib.add_references(video, [films], link=True, workspace=tmp_path)
    write(tmp_path / ".video-production" / video / "assets" / "a.txt")
    before = contents(films)
    inside = ".references/films/alley.txt"

    assert reason(lib.move_asset, video, inside, "assets/b.txt", workspace=tmp_path) == "is-linked"
    assert reason(lib.move_asset, video, "a.txt", ".references/FILMS/", workspace=tmp_path) == "is-linked"
    assert reason(lib.copy_asset, video, "a.txt", ".references/films/b.txt", workspace=tmp_path) == "is-linked"
    assert reason(lib.delete_asset, video, inside, tmp_path) == "is-linked"
    assert reason(lib.create_asset_folder, video, ".references/films/new", tmp_path) == "is-linked"
    folder = ".references/films/night"
    assert reason(lib.import_assets, video, [films / "alley.txt"], folder, tmp_path) == "is-linked"
    assert reason(lib.move_asset, video, ".references/films", "assets/films", workspace=tmp_path) == "is-linked"
    assert reason(lib.move_asset, video, ".references/films", ".references/new/", workspace=tmp_path) == "is-linked"
    assert reason(lib.delete_asset, video, ".references", tmp_path) == "no-such-asset"

    named = lib.move_asset(video, ".references/films", ".references/Noir", workspace=tmp_path)
    copied = lib.copy_asset(video, ".references/Noir/night/rain.txt", "assets/", workspace=tmp_path)
    lib.delete_asset(video, ".references/noir", tmp_path)

    assert (named, copied) == (".references/Noir", "assets/rain.txt")
    assert lib.list_references(video, tmp_path).linked == []
    assert contents(films) == before
    assert list(trashed.iterdir()) == []


def test_files_go_between_the_assets_and_the_references(tmp_path: Path, video: str, city: Path) -> None:
    for name in ("city.mp4", "mood.txt"):
        write(city / "assets" / name)
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))

    moved = lib.move_asset(video, "mood.txt", ".references", workspace=tmp_path)
    # The clip would then play what is not part of the video.
    refused = reason(lib.move_asset, video, "city.mp4", ".references/", workspace=tmp_path)
    copied = lib.copy_asset(video, "city.mp4", ".references/", workspace=tmp_path)
    back = lib.move_asset(video, moved, "assets/", workspace=tmp_path)
    brought = lib.import_assets(video, [city / ".references" / "city.mp4"], workspace=tmp_path)

    assert (moved, refused, copied, back) == (
        ".references/mood.txt",
        "is-used",
        ".references/city.mp4",
        "assets/mood.txt",
    )
    assert brought.assets == ["assets/city (2).mp4"]
    assert lib.check_video(video, tmp_path) == []


def test_a_file_is_found_whatever_the_case_of_its_path(tmp_path: Path, video: str, city: Path) -> None:
    write(city / "assets" / "a.txt")
    write(city / ".references" / "b.txt")

    assert lib.move_asset(video, "Assets/A.txt", "ASSETS/c", workspace=tmp_path) == "assets/c.txt"
    assert lib.move_asset(video, ".References/B.txt", ".REFERENCES/d", workspace=tmp_path) == ".references/d.txt"


def test_a_clip_that_plays_a_reference_is_a_problem(tmp_path: Path, video: str, city: Path) -> None:
    write(city / ".references" / "opening.mp4")

    def play(document) -> None:
        clip = add_clip(document, "opening", 0, 2)
        clip.content = MediaContent(type="media", asset=".references/opening.mp4")

    change(video, tmp_path, play)

    [problem] = lib.check_video(video, tmp_path)
    assert problem.where == "sequences.main.clips.opening.content.asset"
    assert "import-assets" in problem.message


def test_an_agent_is_told_of_references(tmp_path: Path, video: str, city: Path, films: Path) -> None:
    before = datetime.now(UTC) - timedelta(seconds=5)
    write(city / ".references" / "mood.txt")
    lib.add_references(video, [films], link=True, workspace=tmp_path)
    pointed = [
        Reference(kind="asset", id=path, label=path.rpartition("/")[2])
        for path in (".references/mood.txt", ".references/films/night/rain.txt")
    ]

    chat = lib.send_message(video, "Like these", references=pointed, workspace=tmp_path).chats[0]
    prompt = lib.read_prompt(video, chat.id, chat.messages[0].id, tmp_path).text

    assert f"The reference {city / '.references' / 'mood.txt'}, which is not part of the video." in prompt
    assert f"The reference {films / 'night' / 'rain.txt'}, which is not part of the video." in prompt
    assert f"list-references --video {video}" in lib.preview_prompt(video, "Like these", workspace=tmp_path).text
    assert comparing.changes_since(video, "v1", before, tmp_path) == [
        "The reference .references/mood.txt is new.",
        f"The folder {films} is new among the references.",
    ]
    assert comparing.changes_since(video, "v1", datetime.now(UTC) + timedelta(seconds=5), tmp_path) == []
