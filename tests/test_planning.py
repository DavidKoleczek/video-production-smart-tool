import json
from pathlib import Path

from conftest import add_clip, change, plan_by_person, with_plan
import pytest
from typer.testing import CliRunner

from video_production import lib
from video_production.cli import app
from video_production.schemas import Author, GeneratedContent, Marker, VideoDocument, VideoPlan, VideoProductionError
from video_production.shared.plans import plan_data

PERSON = Author(kind="person")


def test_a_plan_is_printed_with_when_each_section_is(tmp_path: Path, video: str) -> None:
    said = "One two three four five six seven [Rain]"
    change(
        video,
        tmp_path,
        lambda document: with_plan(
            document,
            {
                "id": "intro",
                "title": "Intro",
                "summary": "Open on the harbor.",
                "duration": 2.5,
                "transitionOut": "Dissolve",
                "bullets": "- Wide shot of the harbor.",
            },
            {
                "id": "words",
                "title": "Voiceover",
                "narration": said,
                "onScreenText": [{"id": "name", "at": "0:00", "text": "Ada\nLovelace"}],
                "assets": [{"id": "clip", "description": "Desk interview"}],
            },
        ),
    )

    printed = CliRunner().invoke(app, ["read-plan", "--video", video, "--workspace", str(tmp_path)])

    assert printed.stdout.splitlines() == [
        "2 sections, about 0:05.5",
        "",
        "Intro (`intro`), 0:00.0 to 0:02.5",
        "- Summary: Open on the harbor.",
        "- Section details:",
        "  - Wide shot of the harbor.",
        "- Transition out: Dissolve",
        "",
        "Voiceover (`words`), 0:02.5 to 0:05.5",
        "- On-screen text:",
        "  - `name` (0:00): Ada / Lovelace",
        f"- Narration: {said}",
        "- Assets:",
        "  - `clip`: Desk interview",
    ]
    assert lib.check_video(video, tmp_path) == []


def test_what_is_not_right_in_a_plan_is_found_at_its_place(tmp_path: Path, video: str) -> None:
    change(
        video,
        tmp_path,
        lambda document: with_plan(
            document,
            {
                "id": "intro",
                "onScreenText": [{"id": "t1", "text": "One"}, {"id": "t1", "text": "Two"}],
                "assets": [
                    {"id": "a1", "asset": "assets/gone.mp4"},
                    {"id": "a1", "description": "Duplicate"},
                ],
            },
            {"id": "intro"},
        ),
    )
    apart = {each.where: each.message for each in lib.check_video(video, tmp_path)}
    change(
        video,
        tmp_path,
        lambda document: with_plan(document, {"id": "intro", "duration": 0, "seconds": 2}, wpm=9),
    )
    shape = [each.where for each in lib.check_video(video, tmp_path)]
    with pytest.raises(VideoProductionError) as failure:
        lib.read_plan(video, tmp_path)

    assert list(apart) == [
        "meta.plan.sections.intro",
        "meta.plan.sections.intro.onScreenText.t1",
        "meta.plan.sections.intro.assets.a1",
        "meta.plan.sections.intro.assets.a1.asset",
    ]
    assert shape == ["meta.plan.wpm", "meta.plan.sections.intro.duration", "meta.plan.sections.intro.seconds"]
    assert failure.value.reason == "bad-plan"


def test_a_plan_is_made_from_what_is_on_the_timeline(tmp_path: Path, video: str, city: Path, probed: list[str]) -> None:
    def fill(document: VideoDocument) -> None:
        add_clip(document, "harbor", 0.5, 1.5).note = "Sets the place"
        add_clip(document, "skyline", 3, 2).name = "Skyline at dusk"
        add_clip(document, "narrator", 0, 1, track="voice")
        title = add_clip(document, "name", 3, 1, track="overlay")
        title.content = GeneratedContent(type="generated", component="builtin/title", params={"text": "Ada  Lovelace"})

    with pytest.raises(VideoProductionError) as none:
        lib.read_plan(video, tmp_path)
    change(video, tmp_path, fill)
    clips = lib.create_plan(video, workspace=tmp_path)
    with pytest.raises(VideoProductionError) as another:
        lib.create_plan(video, workspace=tmp_path)

    def scenes(document: VideoDocument) -> None:
        del document.meta["plan"]
        document.sequences["main"].markers["the-city"] = Marker(start=0, duration=5, label="The city")

    change(video, tmp_path, scenes)
    [scene] = lib.create_plan(video, workspace=tmp_path).sections

    # The sections add up to the video, whatever gaps there are.
    assert [(each.id, each.title, each.duration) for each in clips.sections] == [
        ("harbor", "city", 3),
        ("skyline", "Skyline at dusk", 2),
    ]
    assert clips.sections[0].narration == "[city]"
    assert clips.sections[0].assets[0].asset == "assets/city.mp4"
    assert clips.sections[0].bullets == "- city: Sets the place"
    assert clips.sections[1].on_screen_text[0].text == "Ada Lovelace"
    assert clips.sections[1].on_screen_text[0].at == "0:00"
    assert (scene.id, scene.title, scene.marker_id, scene.duration) == ("the-city", "The city", "the-city", 5)
    assert (none.value.reason, another.value.reason) == ("no-plan", "has-plan")


def test_a_video_starts_with_a_blank_plan_when_asked(tmp_path: Path) -> None:
    planned = lib.create_video("App tour", plan=True, workspace=tmp_path)
    plain = lib.create_video("Plain", workspace=tmp_path)

    plan = lib.read_plan(planned.id, tmp_path).plan
    assert [(section.id, section.title) for section in plan.sections] == [("intro", "Intro")]
    assert lib.check_video(planned.id, tmp_path) == []

    blank = lib.create_plan(plain.id, blank=True, workspace=tmp_path)
    assert [(section.id, section.title) for section in blank.sections] == [("intro", "Intro")]


def test_what_a_person_changes_in_a_plan_is_kept_until_an_agent_knows_it(tmp_path: Path, video: str) -> None:
    def unseen() -> list[str]:
        changes = lib.read_plan(video, tmp_path).unseen
        assert (lib.read_changes(video, tmp_path).plan != "") == bool(changes)
        return changes

    plan_by_person(video, tmp_path, {"id": "intro"}, {"id": "ending"})
    started = unseen()
    # Which sections are folded, and the narration pace, is nothing to tell an agent of.
    plan_by_person(video, tmp_path, {"id": "intro", "collapsed": True}, {"id": "ending"}, wpm=170)
    shown = unseen()
    plan_by_person(
        video,
        tmp_path,
        {"id": "ending"},
        {"id": "intro", "duration": 2, "summary": "A harbor"},
        {"id": "more"},
    )
    changed = unseen()
    # An agent's own changes are no news to agents, and what the person did stays.
    change(video, tmp_path, lambda document: with_plan(document, {"id": "intro", "duration": 2}))
    by_agent = unseen()
    plan_by_person(video, tmp_path, {"id": "intro"}, {"id": "ending"})
    undone = unseen()
    plan_by_person(video, tmp_path, {"id": "intro"})
    lib.save_version(video, "Shorter", PERSON, tmp_path)
    saved = unseen()
    lib.save_version(video, "Without the ending", workspace=tmp_path)

    assert (started, shown, undone) == ([], [], [])
    assert changed == [
        "The section `intro` of the plan was changed: summary, duration.",
        "The section `more` of the plan was added.",
        "The sections of the plan are in another order.",
    ]
    assert by_agent == [
        "The section `intro` of the plan was changed: duration.",
        "The section `ending` of the plan was removed.",
    ]
    assert saved == ["The section `ending` of the plan was removed."]
    assert unseen() == []


def test_going_back_to_a_version_leaves_nothing_to_tell_an_agent(tmp_path: Path, video: str) -> None:
    plan_by_person(video, tmp_path, {"id": "intro"})
    first = lib.save_version(video, "First", PERSON, tmp_path).versions[-1]
    plan_by_person(video, tmp_path, {"id": "intro", "title": "Later"})
    before = lib.read_plan(video, tmp_path).unseen

    lib.restore_version(video, first.id, PERSON, tmp_path)

    assert (len(before), lib.read_plan(video, tmp_path).unseen) == (1, [])


def test_the_example_in_the_guide_is_a_plan() -> None:
    example = json.loads(lib.skill("read-plan").split("```json\n")[1].split("```")[0])["meta"]["plan"]

    plan = VideoPlan.model_validate(example, by_alias=True, by_name=False)

    assert plan_data(plan) == example
