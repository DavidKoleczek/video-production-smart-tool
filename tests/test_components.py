import json
from pathlib import Path

import pytest

from video_production import lib
from video_production.capabilities.components import components
from video_production.schemas import VideoProductionError

# Before a test puts another in its place.
OWN_LIBRARY = components.LIBRARY


def write_component(folder: Path, **manifest: object) -> Path:
    folder.mkdir(parents=True)
    data = {"format": 1, "kind": "generator", "title": folder.name.capitalize(), **manifest}
    (folder / "component.json").write_text(json.dumps(data), encoding="utf-8")
    (folder / "index.js").write_text("export default {};", encoding="utf-8")
    return folder


@pytest.fixture(autouse=True)
def library(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The components that come with the tool, in place of its own."""
    folder = tmp_path / "library"
    write_component(folder / "title", params=[{"id": "text", "label": "Text", "type": "text", "default": "Title"}])
    monkeypatch.setattr(components, "LIBRARY", folder)
    return folder


def test_a_video_has_the_components_of_all_three_places(tmp_path: Path, video: str) -> None:
    root = tmp_path / ".video-production"
    write_component(root / "components" / "logo")
    write_component(root / video / "components" / "wipe", kind="transition")

    of_video = lib.list_components(video, tmp_path).components
    of_all = lib.list_components(workspace=tmp_path).components

    assert [(each.ref, each.kind) for each in of_video] == [
        ("builtin/title", "generator"),
        ("shared/logo", "generator"),
        ("local/wipe", "transition"),
    ]
    assert [each.ref for each in of_all] == ["builtin/title", "shared/logo"]
    assert of_video[0].params[0].default == "Title"
    assert all(each.problem is None for each in of_video)


def test_one_that_cannot_be_used_is_listed_with_why(tmp_path: Path, video: str) -> None:
    local = tmp_path / ".video-production" / video / "components"
    write_component(local / "misspelled", kind="effect", descripton="Blurs")
    (write_component(local / "unfinished") / "index.js").unlink()
    write_component(local / "HeatHaze")
    (local / "empty").mkdir()
    (local / "garbled").mkdir()
    (local / "garbled" / "component.json").write_text("{", encoding="utf-8")

    found = {each.ref: each for each in lib.list_components(video, tmp_path).components}

    assert found["local/misspelled"].kind == "effect"
    problems = {ref: each.problem or "" for ref, each in found.items()}
    assert "descripton: Extra inputs are not permitted" in problems["local/misspelled"]
    assert "Its entry index.js is not in" in problems["local/unfinished"]
    assert "lowercase words joined by dashes, such as heathaze" in problems["local/heathaze"]
    assert "There is no component.json" in problems["local/empty"]
    assert "Invalid JSON" in problems["local/garbled"]


def test_a_copy_is_the_video_s_own_under_a_name_of_its_own(tmp_path: Path, video: str, library: Path) -> None:
    (library / "title" / "font.woff2").write_bytes(b"\x00\x01")

    first = lib.copy_component(video, "builtin/title", "Name card", tmp_path)
    second = lib.copy_component(video, "local/name-card", "Name card", tmp_path)

    assert (first.ref, first.title, second.ref) == ("local/name-card", "Name card", "local/name-card-2")
    assert first.directory == tmp_path / ".video-production" / video / "components" / "name-card"
    assert (first.directory / "font.woff2").read_bytes() == b"\x00\x01"
    assert first.params[0].id == "text"
    with pytest.raises(VideoProductionError) as failure:
        lib.copy_component(video, "builtin/nope", "Nope", tmp_path)
    assert failure.value.reason == "no-such-component"


def test_every_component_that_comes_with_the_tool_can_be_used(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(components, "LIBRARY", OWN_LIBRARY)

    assert {each.ref: each.problem for each in lib.list_components(workspace=tmp_path).components if each.problem} == {}
