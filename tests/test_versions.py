from collections.abc import Callable
from datetime import UTC, datetime, timedelta
import os
from pathlib import Path
from typing import Any

from conftest import add_clip, change, plan_by_person, with_plan
import pytest
from typer.testing import CliRunner

from video_production import lib
from video_production.capabilities.versions import comparing
from video_production.cli import app
from video_production.schemas import Author, VideoDocument, VideoPart, VideoProductionError


def titled(video: str, workspace: Path, title: str) -> None:
    change(video, workspace, lambda document: setattr(document, "title", title))


def title_of(video: str, workspace: Path) -> str:
    return lib.read_video(video, workspace).document.title


def clips_of(video: str, workspace: Path) -> set[str]:
    return set(lib.read_video(video, workspace).document.sequences["main"].clips)


def test_a_version_keeps_the_video_and_says_what_is_in_none(tmp_path: Path, video: str) -> None:
    before = lib.list_versions(video, tmp_path)
    change(video, tmp_path, lambda document: add_clip(document, "city", 1, 2.5))
    changed = lib.list_versions(video, tmp_path)
    after = lib.save_version(video, "First cut", Author(kind="person", name="Ada"), tmp_path)

    assert [(version.id, version.label, version.fork) for version in before.versions] == [("v1", "Created", "main")]
    assert [(fork.id, fork.name, fork.head) for fork in before.forks] == [("main", "Main", "v1")]
    assert (before.unsaved, changed.unsaved, after.unsaved) == (False, True, False)
    newest = after.versions[-1]
    assert (newest.number, newest.parent, newest.duration, newest.author.name) == (2, "v1", 3.5, "Ada")
    assert not newest.automatic
    assert lib.read_version(video, "v1", tmp_path).document.sequences["main"].clips == {}
    assert set(lib.read_version(video, "v2", tmp_path).document.sequences["main"].clips) == {"city"}


def test_a_file_that_only_looks_different_is_no_change(tmp_path: Path, video: str) -> None:
    path = tmp_path / ".video-production" / video / "video.json"
    path.write_text(lib.read_video(video, tmp_path).document.model_dump_json(by_alias=True), encoding="utf-8")

    assert not lib.list_versions(video, tmp_path).unsaved


def test_going_back_keeps_unsaved_work_and_puts_the_components_back(tmp_path: Path, video: str) -> None:
    components = tmp_path / ".video-production" / video / "components"
    (components / "card").mkdir(parents=True)
    (components / "card" / "index.js").write_bytes(b"one\r\n")
    titled(video, tmp_path, "One")
    lib.save_version(video, "One", workspace=tmp_path)
    (components / "card" / "index.js").write_bytes(b"two")
    (components / "wipe").mkdir()
    (components / "wipe" / "index.js").write_bytes(b"wipe")
    titled(video, tmp_path, "Two")

    history = lib.restore_version(video, "v2", workspace=tmp_path)

    assert [(version.label, version.automatic) for version in history.versions[2:]] == [
        ("Before going back to version 2", True),
        ("Went back to version 2, One", False),
    ]
    assert history.versions[-1].files == history.versions[1].files
    assert title_of(video, tmp_path) == "One"
    assert (components / "card" / "index.js").read_bytes() == b"one\r\n"
    assert not (components / "wipe").exists()

    lib.restore_version(video, "v3", workspace=tmp_path)

    assert title_of(video, tmp_path) == "Two"
    assert (components / "wipe" / "index.js").read_bytes() == b"wipe"
    again = lib.restore_version(video, "v3", workspace=tmp_path)
    assert len(again.versions) == 5


def test_forks_go_their_own_ways(tmp_path: Path, video: str) -> None:
    titled(video, tmp_path, "Long")
    forked = lib.fork_version(video, "Shorter", workspace=tmp_path)
    titled(video, tmp_path, "Short")

    back = lib.switch_fork(video, "main", workspace=tmp_path)

    assert (forked.current, back.current) == ("shorter", "main")
    assert [(version.label, version.fork) for version in back.versions] == [
        ("Created", "main"),
        ("Before trying Shorter", "main"),
        ("Before switching to Main", "shorter"),
    ]
    assert title_of(video, tmp_path) == "Long"
    assert not back.unsaved
    lib.switch_fork(video, "shorter", workspace=tmp_path)
    assert title_of(video, tmp_path) == "Short"

    from_start = lib.fork_version(video, "Shorter", "v1", workspace=tmp_path)

    assert title_of(video, tmp_path) == "City tour"
    assert [(fork.id, fork.head) for fork in from_start.forks] == [
        ("main", "v2"),
        ("shorter", "v3"),
        ("shorter-2", "v1"),
    ]
    renamed = lib.rename_fork(video, "shorter-2", " Another  try ", tmp_path)
    assert renamed.forks[-1].name == "Another try"


def test_a_broken_document_can_be_gone_back_from_and_is_kept(tmp_path: Path, video: str) -> None:
    path = tmp_path / ".video-production" / video / "video.json"
    path.write_text("{ broken", encoding="utf-8")

    history = lib.restore_version(video, "v1", workspace=tmp_path)

    assert title_of(video, tmp_path) == "City tour"
    assert [version.id for version in history.versions] == ["v1", "v2", "v3"]
    with pytest.raises(VideoProductionError) as failure:
        lib.read_version(video, "v2", tmp_path)
    assert failure.value.reason == "bad-document"


def test_a_video_made_outside_the_tool_gets_its_first_version_when_one_is_saved(tmp_path: Path) -> None:
    folder = tmp_path / ".video-production" / "By hand"
    folder.mkdir(parents=True)
    (folder / "video.json").write_text('{"format": 1, "title": "T", "sequences": {"main": {}}}', encoding="utf-8")

    before = lib.list_versions("By hand", tmp_path)
    after = lib.fork_version("By hand", "Other", workspace=tmp_path)

    assert (before.versions, before.current, before.unsaved) == ([], None, True)
    assert [fork.name for fork in after.forks] == ["Main", "Other"]


def test_a_version_and_a_fork_that_are_not_there_are_named(tmp_path: Path, video: str) -> None:
    with pytest.raises(VideoProductionError, match="v1") as version:
        lib.restore_version(video, "v9", workspace=tmp_path)
    with pytest.raises(VideoProductionError, match="main") as fork:
        lib.switch_fork(video, "nope", workspace=tmp_path)

    assert (version.value.reason, fork.value.reason) == ("no-such-version", "no-such-fork")
    assert len(lib.list_versions(video, tmp_path).versions) == 1


def test_changes_show_in_the_part_that_changed(tmp_path: Path, video: str) -> None:
    folder = tmp_path / ".video-production" / video
    seen = lib.read_changes(video, tmp_path)

    def changed() -> set[str]:
        nonlocal seen
        before, seen = seen, lib.read_changes(video, tmp_path)
        return {part for part, value in seen.model_dump().items() if value != getattr(before, part)}

    assert changed() == set()
    (folder / "assets" / "new.txt").write_text("hello", encoding="utf-8")
    assert changed() == {"assets"}
    (folder / "components" / "card").mkdir(parents=True)
    (folder / "components" / "card" / "index.js").write_text("one", encoding="utf-8")
    # The video's own components are part of a version, so it has a change that is in none.
    assert changed() == {"components", "versions"}
    lib.save_version(video, workspace=tmp_path)
    assert changed() == {"versions"}
    lib.send_message(video, "Hello", workspace=tmp_path)
    assert changed() == {"chats"}
    (folder / "video.json").write_text("{", encoding="utf-8")
    assert changed() == {"document", "versions"}


def test_versions_that_name_files_outside_the_video_are_refused(tmp_path: Path, video: str) -> None:
    index = tmp_path / ".video-production" / video / ".agents" / "versions" / "index.json"
    index.write_text(
        index.read_text(encoding="utf-8").replace('"video.json"', '"../../outside.json"'), encoding="utf-8"
    )

    with pytest.raises(VideoProductionError, match="could not be read"):
        lib.restore_version(video, "v1", Author(kind="person"), tmp_path)


def test_discarding_changes_returns_to_the_newest_version_without_adding_one(tmp_path: Path, video: str) -> None:
    components = tmp_path / ".video-production" / video / "components"
    (components / "card").mkdir(parents=True)
    (components / "card" / "index.js").write_bytes(b"one")
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))
    lib.save_version(video, "Saved", workspace=tmp_path)

    change(video, tmp_path, lambda document: add_clip(document, "messy", 2, 2))
    (components / "card" / "index.js").write_bytes(b"two")
    (components / "extra").mkdir()
    (components / "extra" / "index.js").write_bytes(b"extra")
    unsaved = lib.list_versions(video, tmp_path)
    assert (unsaved.unsaved, unsaved.unsaved_parts) == (True, ["timeline", "components"])

    discarded = lib.discard_changes(video, tmp_path)

    assert not discarded.unsaved
    assert [version.id for version in discarded.versions] == ["v1", "v2"]
    assert clips_of(video, tmp_path) == {"city"}
    assert (components / "card" / "index.js").read_bytes() == b"one"
    assert not (components / "extra").exists()

    # Discarding again when clean is a no-op, and a broken document can also be discarded back to head.
    assert lib.discard_changes(video, tmp_path) == discarded
    (tmp_path / ".video-production" / video / "video.json").write_text("{ broken", encoding="utf-8")
    assert not lib.discard_changes(video, tmp_path).unsaved
    assert clips_of(video, tmp_path) == {"city"}


def test_discarding_changes_leaves_the_title_and_the_plan(tmp_path: Path, video: str) -> None:
    change(video, tmp_path, lambda document: with_plan(document, {"id": "intro"}))
    lib.save_version(video, "Planned", workspace=tmp_path)
    titled(video, tmp_path, "My tour")
    plan_by_person(video, tmp_path, {"id": "intro"}, {"id": "harbor"})
    document = lib.read_video(video, tmp_path).document
    add_clip(document, "messy", 0, 2)
    lib.save_video(video, document, workspace=tmp_path, author=Author(kind="person"))

    discarded = lib.discard_changes(video, tmp_path)

    assert (clips_of(video, tmp_path), title_of(video, tmp_path)) == (set(), "My tour")
    assert (discarded.unsaved, discarded.unsaved_parts, len(discarded.versions)) == (True, ["plan"], 2)
    # It is there still, so an agent is still to be told of it.
    assert lib.read_plan(video, tmp_path).unseen == ["The section `harbor` of the plan was added."]


def test_discarding_changes_without_any_version_is_refused(tmp_path: Path) -> None:
    folder = tmp_path / ".video-production" / "by-hand"
    folder.mkdir(parents=True)
    (folder / "video.json").write_text('{"format": 1, "title": "T", "sequences": {"main": {}}}', encoding="utf-8")

    with pytest.raises(VideoProductionError) as failure:
        lib.discard_changes("by-hand", tmp_path)
    assert failure.value.reason == "no-versions"


def test_a_version_is_only_worth_saving_for_the_timeline_components_and_what_the_plan_says(
    tmp_path: Path, video: str
) -> None:
    def saved(edit: Callable[[VideoDocument], object], label: str = "") -> tuple[list[VideoPart], bool]:
        """The parts that `edit` changed, and whether a version was saved for them."""
        before = len(lib.list_versions(video, tmp_path).versions)
        change(video, tmp_path, edit)
        parts = lib.list_versions(video, tmp_path).unsaved_parts
        after = lib.save_version(video, label, workspace=tmp_path, if_changed=True)
        return parts, len(after.versions) > before

    def said(text: str, section: dict[str, Any] | None = None, **other: Any) -> Callable[[VideoDocument], object]:
        written = {"id": "intro", "summary": text, "assets": [{"id": "clip", "description": "Shot"}], **(section or {})}
        return lambda document: with_plan(document, written, **other)

    nothing = ([], False)
    assert saved(lambda document: None) == nothing
    assert saved(lambda document: setattr(document, "title", "Skyline")) == nothing
    assert saved(said("The harbor")) == (["plan"], True)
    take = {"collapsed": True, "assets": [{"id": "clip", "asset": "assets/take.mp4", "description": "Shot"}]}
    assert saved(said("The harbor", take)) == nothing
    assert saved(said("The harbor", wpm=120)) == nothing
    assert saved(said("The city")) == (["plan"], True)
    assert saved(lambda document: add_clip(document, "city", 0, 2)) == (["timeline"], True)
    assert saved(lambda document: setattr(document, "fps", 60)) == (["timeline"], True)
    # One that is asked for is saved for anything.
    titled(video, tmp_path, "Harbor")
    named = lib.save_version(video, "Named", workspace=tmp_path)
    assert (named.versions[-1].label, named.unsaved) == ("Named", False)


def test_a_document_or_plan_that_cannot_be_read_is_worth_a_version(tmp_path: Path, video: str) -> None:
    change(video, tmp_path, lambda document: document.meta.update(plan={"sections": "none"}))
    unplanned = lib.save_version(video, workspace=tmp_path, if_changed=True)
    (tmp_path / ".video-production" / video / "video.json").write_text("{ broken", encoding="utf-8")
    broken = lib.save_version(video, workspace=tmp_path, if_changed=True)

    assert (len(unplanned.versions), len(broken.versions)) == (2, 3)


def test_the_command_says_why_it_saved_no_version(tmp_path: Path, video: str) -> None:
    def said() -> str:
        arguments = ["save-version", "--video", video, "--if-changed", "--workspace", str(tmp_path)]
        return CliRunner().invoke(app, arguments).stdout

    unchanged = said()
    titled(video, tmp_path, "Skyline")
    renamed = said()

    assert unchanged.startswith("Nothing changed since v1")
    assert renamed.startswith("Saved no version")
    assert "Leave out --if-changed" in renamed


def test_crossing_between_person_and_agent_edits_snapshots_the_prior_side(tmp_path: Path, video: str) -> None:
    person = Author(kind="person")
    agent = Author(kind="agent")

    # Another title is not worth a version, whoever gives it.
    doc = lib.read_video(video, tmp_path).document
    for author in (person, agent, person):
        doc.title = f"By {author.kind}"
        lib.save_video(video, doc, workspace=tmp_path, author=author)
    assert [version.id for version in lib.list_versions(video, tmp_path).versions] == ["v1"]

    # Person makes two edits in the app: no automatic snapshots between their own edits.
    add_clip(doc, "city", 0, 2)
    doc.title = "Person edit 1"
    lib.save_video(video, doc, workspace=tmp_path, author=person)
    doc.title = "Person edit 2"
    lib.save_video(video, doc, workspace=tmp_path, author=person)
    assert [version.id for version in lib.list_versions(video, tmp_path).versions] == ["v1"]

    # Agent writes over uncommitted person edits: person's work is snapshotted first.
    add_clip(doc, "more", 2, 2)
    doc.title = "Agent edit 1"
    lib.save_video(video, doc, workspace=tmp_path, author=agent)
    doc.title = "Agent edit 2"
    lib.save_video(video, doc, workspace=tmp_path, author=agent)
    after_agent = lib.list_versions(video, tmp_path)
    assert [(v.id, v.label, v.author.kind, v.automatic) for v in after_agent.versions] == [
        ("v1", "Created", "agent", False),
        ("v2", "Before agent changes", "person", True),
    ]
    assert lib.read_version(video, "v2", tmp_path).document.title == "Person edit 2"
    assert after_agent.unsaved

    # Person edits on top of uncommitted agent edits: agent's work is snapshotted first.
    doc.title = "Person edit 3"
    lib.save_video(video, doc, workspace=tmp_path, author=person)
    after_person = lib.list_versions(video, tmp_path)
    assert [(v.id, v.label, v.author.kind, v.automatic) for v in after_person.versions] == [
        ("v1", "Created", "agent", False),
        ("v2", "Before agent changes", "person", True),
        ("v3", "Agent changes", "agent", True),
    ]
    assert lib.read_version(video, "v3", tmp_path).document.title == "Agent edit 2"
    assert title_of(video, tmp_path) == "Person edit 3"

    # Direct file edit outside the app followed by a person edit also snapshots the external state.
    lib.save_version(video, "Saved person edit", person, tmp_path)
    path = tmp_path / ".video-production" / video / "video.json"
    del doc.sequences["main"].clips["more"]
    doc.title = "Direct disk edit"
    path.write_text(doc.model_dump_json(by_alias=True), encoding="utf-8")
    external = lib.read_video(video, tmp_path).document
    external.title = "Person edit 4"
    lib.save_video(video, external, workspace=tmp_path, author=person)
    latest = lib.list_versions(video, tmp_path)
    assert latest.versions[-1].label == "Agent changes"
    assert latest.versions[-1].automatic
    assert lib.read_version(video, latest.versions[-1].id, tmp_path).document.title == "Direct disk edit"


def test_what_changed_since_a_version_is_said_in_words(tmp_path: Path, video: str) -> None:
    directory = tmp_path / ".video-production" / video

    def before(document: VideoDocument) -> None:
        add_clip(document, "one", 0, 1)
        add_clip(document, "two", 1, 1)

    def after(document: VideoDocument) -> None:
        clips = document.sequences["main"].clips
        del clips["one"]
        clips["two"].start = 0
        add_clip(document, "three", 1, 1)
        with_plan(document, {"id": "intro", "title": "Harbor"}, {"id": "ending"})

    change(video, tmp_path, before)
    lib.save_version(video, workspace=tmp_path)
    then = datetime.now(UTC) + timedelta(seconds=5)

    def changes() -> list[str]:
        return comparing.changes_since(video, "v2", then, tmp_path)

    same = (changes(), comparing.is_redrawn(video, "v2", tmp_path))
    change(video, tmp_path, lambda document: with_plan(document, {"id": "intro"}))
    planned = (changes(), comparing.is_redrawn(video, "v2", tmp_path))
    change(video, tmp_path, after)
    (directory / "components/compass").mkdir(parents=True)
    (directory / "components/compass/index.js").write_text("export {}", encoding="utf-8")
    (directory / "assets").mkdir(exist_ok=True)
    for name, came in (("old.mp4", -10), ("new.mp4", 10)):
        path = directory / "assets" / name
        path.write_bytes(b"footage")
        moment = (then + timedelta(seconds=came)).timestamp()
        os.utime(path, times=(moment, moment))

    assert same == ([], False)
    # Only what is drawn or heard makes the video another one.
    assert planned == (["The video has a plan now, in `meta.plan`."], False)
    assert changes() == [
        "The video has a plan now, in `meta.plan`.",
        "The clip `one` was removed.",
        "The clip `two` was changed: start.",
        "The clip `three` was added.",
        "The component `local/compass` was added.",
        "The file assets/new.mp4 is new.",
    ]
    assert comparing.is_redrawn(video, "v2", tmp_path)


def test_a_long_list_of_changes_is_cut_short(tmp_path: Path, video: str) -> None:
    def many(document: VideoDocument) -> None:
        for index in range(comparing.MOST_CHANGES + 2):
            add_clip(document, f"clip-{index}", index, 1)

    change(video, tmp_path, many)

    changes = comparing.changes_since(video, "v1", datetime.now(UTC), tmp_path)

    assert len(changes) == comparing.MOST_CHANGES + 1
    assert changes[-1] == "And 2 more. It was at version v1 then."
