import json
from pathlib import Path
import subprocess
import sys
from urllib.request import urlopen

from conftest import add_clip, change
import pytest
from typer.testing import CliRunner, Result

from video_production import lib
from video_production.cli import app
from video_production.schemas import VideoProductionError
from video_production.shared.documents import document_text

runner = CliRunner()


def run(*arguments: str, workspace: Path, stdin: str | None = None) -> Result:
    """The command's result. A failure the library names is raised, as `main` prints it."""
    result = runner.invoke(app, [*arguments, "--workspace", str(workspace)], input=stdin)
    if isinstance(result.exception, VideoProductionError):
        raise result.exception
    return result


def test_a_video_is_made_and_listed(tmp_path: Path) -> None:
    assert run("list-videos", workspace=tmp_path).stdout.startswith("There are no videos in ")

    created = run("create-video", "--title", "City tour", "--fps", "24", workspace=tmp_path)

    assert created.stdout == "city-tour\n"
    listed = run("list-videos", workspace=tmp_path)
    assert listed.stdout == "- city-tour: City tour, 1920x1080, 24 fps, 0 s, 0 clips\n"
    assert json.loads(run("list-videos", "--json", workspace=tmp_path).stdout)["videos"][0]["id"] == "city-tour"


def test_a_document_goes_out_and_back_in(tmp_path: Path, video: str) -> None:
    folder = tmp_path / ".video-production" / video
    read = run("read-video", "--video", video, workspace=tmp_path)
    assert read.stdout == (folder / "video.json").read_text(encoding="utf-8")
    assert str(folder / "video.json") in read.stderr
    base = tmp_path / "base.json"
    base.write_text(read.stdout, encoding="utf-8")
    edited = read.stdout.replace('"City tour"', '"Caf\u00e9"')
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))

    saved = run(
        "save-video", "--video", video, "--document", "-", "--base", str(base), workspace=tmp_path, stdin=edited
    )

    now = lib.read_video(video, tmp_path)
    assert saved.stdout.startswith(f"Saved revision {now.revision}.\n- sequences.main.clips.city.content.asset: ")
    assert (now.document.title, set(now.document.sequences["main"].clips)) == ("Caf\u00e9", {"city"})
    checked = run("check-video", "--video", video, workspace=tmp_path)
    assert (checked.exit_code, checked.stdout.count("\n")) == (1, 1)
    with pytest.raises(VideoProductionError, match="What came on stdin is not a video's document"):
        run("save-video", "--video", video, "--document", "-", workspace=tmp_path, stdin="{")
    (folder / "assets" / "city.mp4").write_text("x", encoding="utf-8")
    assert run("check-video", "--video", video, workspace=tmp_path).stdout == "The document holds together.\n"


def test_files_come_in_and_are_listed(tmp_path: Path, video: str, probed: list[str]) -> None:
    source = tmp_path / "city.mp4"
    source.write_text("x", encoding="utf-8")

    imported = run("import-assets", str(source), str(tmp_path / "gone"), "--video", video, workspace=tmp_path)

    assert (imported.exit_code, imported.stdout) == (0, "assets/city.mp4\n")
    assert "gone was left out." in imported.stderr
    listed = run("list-assets", "--video", video, workspace=tmp_path)
    assert listed.stdout == "- assets/city.mp4: video, 640x360, 4 s, with sound\n"
    assert run("import-assets", str(tmp_path / "gone"), "--video", video, workspace=tmp_path).exit_code == 1


def test_references_are_added_linked_and_listed(tmp_path: Path, video: str, city: Path, probed: list[str]) -> None:
    films = tmp_path / "films"
    films.mkdir()
    for path in (tmp_path / "mood.png", films / "alley.mp4"):
        path.write_text("x", encoding="utf-8")

    none = run("list-references", "--video", video, workspace=tmp_path)
    added = run("add-references", str(tmp_path / "mood.png"), "--video", video, workspace=tmp_path)
    linked = run("add-references", str(films), "--video", video, "--link", workspace=tmp_path)
    listed = run("list-references", "--video", video, workspace=tmp_path)

    assert none.stdout == f"There are no references in {city / '.references'}.\n"
    assert (added.stdout, linked.stdout) == (".references/mood.png\n", ".references/films\n")
    assert listed.stdout.splitlines() == [
        f"- {films}: linked folder",
        f"- {films / 'alley.mp4'}: video, 640x360, 4 s, with sound",
        f"- {city / '.references' / 'mood.png'}: image, 640x360",
    ]
    refused = run("add-references", str(tmp_path / "mood.png"), "--video", video, "--link", workspace=tmp_path)
    assert (refused.exit_code, "only a folder can be linked" in refused.stderr) == (1, True)


def test_versions_are_saved_gone_back_to_and_forked(tmp_path: Path, video: str) -> None:
    unchanged = run("save-version", "--video", video, "--if-changed", workspace=tmp_path)
    assert unchanged.stdout.startswith("Nothing changed since v1 on main: Created, ")
    saved = run("save-version", "--video", video, "--label", "First cut", workspace=tmp_path)
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))
    discarded = run("discard-changes", "--video", video, workspace=tmp_path)
    assert discarded.stdout.startswith("Returned to v2 on main: First cut, 0 s, ")
    assert lib.read_video(video, tmp_path).document.sequences["main"].clips == {}
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))
    restored = run("restore-version", "--video", video, "--version", "v1", workspace=tmp_path)
    forked = run("fork-version", "--video", video, "--name", "Shorter", "--version", "v2", workspace=tmp_path)

    assert saved.stdout.startswith("v2 on main: First cut, 0 s, ")
    assert restored.stdout.startswith("v4 on main: Went back to version 1, Created, 0 s, ")
    assert forked.stdout == "Working on the fork shorter, from v2.\n"
    listed = run("list-versions", "--video", video, workspace=tmp_path).stdout.splitlines()
    assert listed[2].startswith("- v3 on main: Before going back to version 1, 2 s, ")
    assert listed[2].endswith(", by agent, saved by the tool")
    assert listed[-1] == "Fork shorter, Shorter: newest is v2, being worked on"


def test_components_are_listed_with_what_can_be_set(tmp_path: Path, video: str) -> None:
    folder = tmp_path / ".video-production" / video / "components" / "counter"
    folder.mkdir(parents=True)
    # What the capability's own skill gives as its example.
    skill = lib.skill("list-components")
    manifest = skill.split("```json\n", 1)[1].split("```", 1)[0]
    (folder / "component.json").write_text(manifest, encoding="utf-8")
    (folder / "index.js").write_text(skill.split("```js\n", 1)[1].split("```", 1)[0], encoding="utf-8")

    listed = run("list-components", "--video", video, workspace=tmp_path).stdout

    result = skill.rsplit("```\n", 2)[1].rstrip("`").strip()
    assert result in listed


def test_the_document_the_skill_teaches_is_one(tmp_path: Path, video: str) -> None:
    folder = tmp_path / ".video-production" / video
    taught = lib.skill("read-video").split("```json\n", 1)[1].split("```", 1)[0]
    (folder / "video.json").write_text(taught, encoding="utf-8")

    found = lib.read_video(video, tmp_path)

    # What it names is not all in this workspace. Everything else about it holds together.
    assert all(each.where.endswith((".asset", ".component")) for each in found.problems)
    assert "duck" in document_text(found.document)


@pytest.mark.serve
def test_the_app_is_served_until_it_is_stopped(tmp_path: Path, video: str) -> None:
    command = [sys.executable, "-m", "video_production.cli", "app", "--workspace", str(tmp_path), "--video", video]
    with subprocess.Popen(command, stdout=subprocess.PIPE, text=True, encoding="utf-8") as process:
        assert process.stdout is not None
        try:
            url = process.stdout.readline().strip()
            page, fragment = url.split("/#/")
            with urlopen(f"{page}/api/health", timeout=5) as response:
                assert json.loads(response.read())["name"] == "video-production"
            assert fragment == video
        finally:
            process.terminate()
