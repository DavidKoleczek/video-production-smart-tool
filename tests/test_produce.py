import asyncio
from collections.abc import Callable
import json
from pathlib import Path
from typing import Any

from conftest import add_clip, change, plan_by_person, with_plan
import detached_agent
from fake_agent import Agent, says
import pytest
from typer.testing import CliRunner

from video_production import lib
from video_production.capabilities.app import settings as app_settings
from video_production.capabilities.produce_video import produce
from video_production.capabilities.produce_video.naming import RUN_VARIABLE
from video_production.capabilities.tools import tools
from video_production.cli import app
from video_production.intelligence import interface
from video_production.schemas import (
    AppSettings,
    Author,
    ChangedVideo,
    ExportedVideo,
    Mark,
    Problem,
    Reference,
    RunEvent,
    RunResult,
    Version,
    VideoDocument,
    VideoPictures,
    VideoProblemsError,
    VideoProductionError,
)
from video_production.shared.runs import store


@pytest.fixture(autouse=True)
def tool_folder(monkeypatch: pytest.MonkeyPatch, tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Where what an agent runs and reads is written, so none is left with whoever runs the tests."""
    folder = tmp_path_factory.mktemp("local")
    monkeypatch.setenv("LOCALAPPDATA", str(folder))
    monkeypatch.setenv("XDG_DATA_HOME", str(folder))
    return folder


@pytest.fixture
def exports(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    """What the video was exported as, or what each export fails with once that is put in it, with no browser opened."""
    made: list[Any] = []

    def export_video(video: str, name: str, **more: Any) -> ExportedVideo:
        if made and isinstance(made[0], VideoProductionError):
            raise made.pop(0)
        made.append(name)
        return ExportedVideo(file=Path(f"{name}.mp4"), duration=1, width=640, height=360, fps=30)

    monkeypatch.setattr(tools, "runs_here", lambda: True)
    monkeypatch.setattr(lib, "export_video", export_video)
    return made


@pytest.fixture
def footage(city: Path, probed: list[str]) -> None:
    (city / "assets").mkdir(exist_ok=True)
    (city / "assets/city.mp4").write_bytes(b"footage")


PERSON = Author(kind="person")


def version_of(changed: ChangedVideo) -> Version:
    assert changed.version is not None
    return changed.version


async def produced(video: str, workspace: Path, agent: Agent, **asked: Any) -> tuple[RunResult, list[RunEvent]]:
    prompt = asked.pop("prompt", "Add the city")
    run = await lib.produce_video(video, prompt, intelligence=agent, workspace=workspace, **asked)
    events = [event async for event in run.events()]
    return await run.result(), events


async def test_a_request_is_done_checked_exported_and_kept_as_a_version(
    tmp_path: Path, video: str, city: Path, footage: None, exports: list[str]
) -> None:
    def opened(document: VideoDocument) -> None:
        document.title = "City / tour"
        add_clip(document, "opening", 0, 1)

    change(video, tmp_path, opened)
    agent = Agent([says("I added the city.", tmp_path, lambda document: add_clip(document, "city", 1, 2))])

    result, events = await produced(video, tmp_path, agent)

    history = lib.list_versions(video, tmp_path)
    [changed] = result.changed
    assert (result.status, result.message, changed.problems, result.error) == ("done", "I added the city.", [], None)
    assert [(version.label, version.automatic) for version in history.versions] == [
        ("Created", False),
        ("Before agent changes", True),
        ("The clip city was added", False),
    ]
    assert changed.version is not None
    assert (changed.version, changed.before, changed.with_person) == (history.versions[-1], "v2", False)
    assert (changed.version.author.kind, changed.version.author.name) == ("agent", "Astra 6.3")
    # What there was before it is not its own.
    assert [version.run for version in history.versions] == [None, None, result.run_id]
    assert not history.unsaved
    # A title that cannot be a file's name is made into one.
    assert exports == ["tour-latest"]
    assert changed.export == Path("tour-latest.mp4")
    assert [event.kind for event in events] == ["started", "agent", "agent", "checking", "checked", "finished"]
    assert (result.usage.input_tokens, result.usage.output_tokens) == (10, 2)

    [run] = store.load_runs(city / ".agents")
    kept = city / ".agents/runs" / run.id
    logged = [json.loads(line) for line in (kept / "events.jsonl").read_text(encoding="utf-8").splitlines()]
    assert (run.status, run.known, run.session_id) == ("done", {video: changed.version.id}, "session")
    assert [each["kind"] for each in logged] == [event.kind for event in events]
    assert (kept / "prompt.md").read_text(encoding="utf-8") == agent.told[0]


async def test_what_the_check_finds_is_sent_to_the_agent_once(
    tmp_path: Path, video: str, footage: None, exports: list[Any]
) -> None:
    def overlap(document: VideoDocument) -> None:
        add_clip(document, "one", 0, 2)
        add_clip(document, "two", 1, 2)

    def apart(document: VideoDocument) -> None:
        document.sequences["main"].clips["two"].start = 2

    fixes = Agent([says("Done.", tmp_path, overlap), says("Fixed.", tmp_path, apart)])
    fixed, _ = await produced(video, tmp_path, fixes)
    leaves = Agent([says("Done.", tmp_path, overlap), says("Still done.", tmp_path)])
    left, _ = await produced(video, tmp_path, leaves)

    assert "It overlaps 'one'" in fixes.told[1]
    assert (fixed.message, fixed.changed[0].problems) == ("Fixed.", [])
    assert exports == ["City tour-latest"]
    assert (left.status, left.message, left.changed[0].export) == ("done", "Still done.", None)
    assert ["It overlaps" in problem.message for problem in left.changed[0].problems] == [True]


async def test_what_only_shows_in_the_export_is_told_apart_from_what_is_not_about_the_video(
    tmp_path: Path, video: str, footage: None, exports: list[Any]
) -> None:
    def longer(document: VideoDocument) -> None:
        clips = document.sequences["main"].clips
        add_clip(document, "city", 0, clips["city"].duration + 1 if clips else 1)

    broken = VideoProblemsError("No.", "video-has-problems", [Problem(where="city", message="It is broken.")])
    exports.append(broken)
    told = Agent([says("Done.", tmp_path, longer), says("Fixed.", tmp_path)])
    fixed, _ = await produced(video, tmp_path, told)
    exports[:] = [VideoProductionError("It is open in another program.", "in-use")]
    held, _ = await produced(video, tmp_path, Agent([says("Done.", tmp_path, longer)]))
    exports[:] = [VideoProductionError("The browser was closed.", "export-failed")]
    again, _ = await produced(video, tmp_path, Agent([says("Done.", tmp_path, longer)]))

    assert "- city: It is broken." in told.told[1]
    assert fixed.changed[0].export == Path("City tour-latest.mp4")
    [kept] = held.changed
    assert (kept.export, kept.export_problem, kept.problems) == (None, "It is open in another program.", [])
    assert again.changed[0].export == Path("City tour-latest.mp4")


async def test_what_is_wrong_in_the_plan_is_told_and_does_not_keep_the_video_from_being_exported(
    tmp_path: Path, video: str, footage: None, exports: list[Any]
) -> None:
    def made(document: VideoDocument) -> None:
        with_plan(document, {"id": "intro", "duration": 0})
        add_clip(document, "city", 0, 2)

    agent = Agent([says("Done.", tmp_path, made), says("Still done.", tmp_path)])
    left, _ = await produced(video, tmp_path, agent)
    only_plan = Agent([says("It is written.", tmp_path, lambda document: with_plan(document, {"id": "intro"}))])
    written, _ = await produced(video, tmp_path, only_plan)

    assert "- meta.plan.sections.intro.duration: " in agent.told[1]
    [changed] = left.changed
    assert ([each.where for each in changed.problems], changed.export) == (
        ["meta.plan.sections.intro.duration"],
        Path("City tour-latest.mp4"),
    )
    assert (written.changed[0].problems, written.changed[0].export, exports) == ([], None, ["City tour-latest"])


async def test_an_agent_is_told_what_the_user_changed_in_the_plan_until_one_is_done(
    tmp_path: Path, video: str, exports: list[Any]
) -> None:
    intro, harbor, skyline = ({"id": id} for id in ("intro", "harbor", "skyline"))
    plan_by_person(video, tmp_path, intro)
    plan_by_person(video, tmp_path, intro, harbor)
    ask = {"prompt": "Update the video", "new_chat": True}
    failing = Agent([says("I tried.", tmp_path)], error="No credit is left.")
    await produced(video, tmp_path, failing, **ask)
    preview = lib.preview_prompt(video, "Update the video", new_chat=True, workspace=tmp_path).text

    async def meanwhile(told: str) -> str:
        plan_by_person(video, tmp_path, intro, harbor, skyline)
        return "It is as the plan says."

    working = Agent([meanwhile, says("Hello.", tmp_path)])
    await produced(video, tmp_path, working, **ask)
    unseen = lib.read_plan(video, tmp_path).unseen
    plan_by_person(video, tmp_path, intro, harbor, skyline, {"id": "ending"})
    await produced(video, tmp_path, working, prompt="And now")

    added = "The section `{}` of the plan was added."
    for text in (failing.told[0], preview, working.told[0]):
        said = "The user changed the plan since an agent last worked on the video:\n\n- "
        assert f"{said}{added.format('harbor')}\n" in text
    # What the user changed while the agent worked is for the next one, which is told of it once.
    assert unseen == [added.format("skyline")]
    assert [working.told[1].count(added.format(id)) for id in ("skyline", "ending")] == [1, 1]
    assert lib.read_plan(video, tmp_path).unseen == []


async def test_nothing_is_checked_or_kept_when_nothing_changed(tmp_path: Path, video: str, exports: list[str]) -> None:
    result, events = await produced(video, tmp_path, Agent([says("It is 0 seconds long.", tmp_path)]))

    assert (result.status, result.changed, exports) == ("done", [], [])
    assert "checking" not in [event.kind for event in events]
    assert len(lib.list_versions(video, tmp_path).versions) == 1


async def test_without_an_export_a_few_frames_are_drawn_to_find_what_is_wrong(
    tmp_path: Path, video: str, footage: None, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    looks = [VideoPictures(pictures=[], problems=[Problem(where="city", message="It is broken.")])]
    monkeypatch.setattr(lib, "view_video", lambda *arguments, **more: looks.pop(0))
    agent = Agent(
        [says("Done.", tmp_path, lambda document: add_clip(document, "city", 0, 2)), says("Gone.", tmp_path, clear)]
    )

    result, _ = await produced(video, tmp_path, agent, export=False)

    assert "City tour-latest" not in agent.told[0]
    assert "It is broken." in agent.told[1]
    # It took back what it did, so nothing is left to keep.
    assert (result.changed, exports) == ([], [])


def clear(document: VideoDocument) -> None:
    document.sequences["main"].clips.clear()


async def test_a_run_that_is_stopped_or_fails_keeps_what_it_did(
    tmp_path: Path, video: str, footage: None, exports: list[str]
) -> None:
    at_work = asyncio.Event()

    async def goes_on(told: str) -> str:
        await says("", tmp_path, lambda document: add_clip(document, "city", 0, 2))(told)
        at_work.set()
        await asyncio.sleep(60)
        return ""

    run = await lib.produce_video(video, "Add the city", intelligence=Agent([goes_on]), workspace=tmp_path)
    await at_work.wait()
    with pytest.raises(VideoProductionError) as busy:
        await lib.produce_video(video, "Something else", intelligence=Agent([]), workspace=tmp_path)
    with pytest.raises(VideoProductionError) as undeletable:
        lib.delete_chat(video, run.chat, tmp_path)
    # As from another process.
    lib.cancel_video(video, workspace=tmp_path)
    stopped = await run.result()
    failed, events = await produced(
        video, tmp_path, Agent([says("I tried.", tmp_path, clear)], error="No credit is left."), prompt="Empty it"
    )
    late, _ = await produced(video, tmp_path, Agent([goes_on]), timeout_seconds=0.2, prompt="Add it again")

    assert (busy.value.reason, undeletable.value.reason) == ("already-running", "already-running")
    assert (stopped.status, stopped.error) == ("cancelled", None)
    assert [version_of(changed).label for changed in stopped.changed] == ["The clip city was added"]
    assert (failed.status, events[-1].kind) == ("failed", "failed")
    assert "No credit is left." in str(failed.error)
    assert [version_of(changed).label for changed in failed.changed] == ["The clip city was removed"]
    assert (late.status, len(late.changed)) == ("timed-out", 1)
    assert exports == []


async def test_a_video_is_free_again_when_the_process_of_its_agent_is_gone(
    tmp_path: Path, video: str, city: Path, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    await produced(video, tmp_path, Agent([says("Hello.", tmp_path)]))
    [run] = store.load_runs(city / ".agents")
    store.save_run(city / ".agents", run.model_copy(update={"status": "running", "pid": 0}))

    result, _ = await produced(video, tmp_path, Agent([says("Hello again.", tmp_path)]))

    assert result.status == "done"
    assert [each.status for each in store.load_runs(city / ".agents")] == ["failed", "done"]


async def test_what_is_wrong_with_a_request_is_said_before_anything_is_kept(
    tmp_path: Path, video: str, city: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def refused(prompt: str = "Add the city", agent: Agent | None = None, **asked: Any) -> VideoProductionError:
        with pytest.raises(VideoProductionError) as failure:
            await lib.produce_video(video, prompt, intelligence=agent, workspace=tmp_path, **asked)
        return failure.value

    asked: list[dict[str, Any]] = [
        {"prompt": " "},
        {"timeout_seconds": 0},
        {"model": "gpt-1"},
        {"model": "gpt-6.2-sol", "reasoning_effort": "persistent"},
        {"model": "claude-opus-5-6", "reasoning_effort": "ultra"},
    ]
    wrong = [await refused(agent=Agent([]), **each) for each in asked]
    monkeypatch.setattr(interface, "find_spec", lambda name: None)
    missing = await refused()

    assert [each.reason for each in wrong] == ["bad-arguments"] * 5
    assert "gpt-6.3-astra, gpt-6.2-sol" in str(wrong[2])
    assert missing.reason == "not-installed"
    assert "video-production[all]" in str(missing)
    assert store.load_runs(city / ".agents") == []


@pytest.mark.parametrize(
    ("installed", "label"),
    [(["openai_codex", "claude_agent_sdk"], "Astra 6.3"), (["claude_agent_sdk"], "Opus 5.6")],
)
async def test_the_first_model_whose_agent_provider_is_installed_is_used(
    installed: list[str], label: str, tmp_path: Path, video: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(interface, "find_spec", lambda name: name if name in installed else None)
    monkeypatch.setattr(interface, "_shipped", lambda provider: Agent([says("Hello.", tmp_path)]))

    run = await lib.produce_video(video, "Say hello", workspace=tmp_path)
    events = [event async for event in run.events()]

    assert f"with {label}," in events[0].text


def test_the_agent_is_told_of_the_video_and_what_there_is_for_it(
    tmp_path: Path, video: str, footage: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    other = lib.create_video("Country tour", workspace=tmp_path).id
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))

    def told(is_windows: bool, **asked: Any) -> str:
        monkeypatch.setattr(tools, "runs_here", lambda: is_windows)
        return lib.preview_prompt(video, "Hold the $title longer", workspace=tmp_path, **asked).text

    usual, kept, elsewhere = told(True), told(True, export=False), told(False)

    for text in (
        "Hold the $title longer",
        "`city-tour`: 1920 by 1080, 30 frames a second, 2 seconds long",
        f"- {other}: Country tour",
        '<skill_content name="video-production read-video">',
    ):
        assert text in usual
    # It reads the document, and finds the files and the components itself, as far as it needs them.
    assert "assets/city.mp4" not in usual
    assert "- builtin/title (generator)" not in usual
    assert ["City tour-latest" in text for text in (usual, kept, elsewhere)] == [True, False, False]
    assert ["view-video --video city-tour" in text for text in (usual, kept, elsewhere)] == [True, True, False]


async def test_a_chat_goes_on_in_its_session_which_is_told_what_changed(
    tmp_path: Path, video: str, city: Path, footage: None, exports: list[str]
) -> None:
    agent = Agent(
        [
            says("I added it.", tmp_path, lambda document: add_clip(document, "city", 0, 2)),
            says("It is slower.", tmp_path),
            says("Hello.", tmp_path),
        ]
    )
    first, _ = await produced(video, tmp_path, agent)
    change(video, tmp_path, lambda document: setattr(document.sequences["main"].clips["city"], "duration", 1.5))
    (city / "assets/rain.wav").write_bytes(b"sound")
    second, _ = await produced(video, tmp_path, agent, prompt="A bit slower", export=False)
    other, _ = await produced(video, tmp_path, agent, prompt="Say hello", new_chat=True)

    going_on = agent.told[1]
    assert (first.chat, agent.sessions) == (second.chat, [None, "session", None])
    for text in (
        "A bit slower",
        "The clip `city` was changed: duration.",
        "The file assets/rain.wav is new.",
        "unless the request depends on it",
    ):
        assert text in going_on
    # What the session knows is not said again, and what is not as before is.
    assert "video-production read-video" not in going_on
    assert "The video is not exported" in going_on
    assert "The video changed since" not in agent.told[2]
    kept = {chat.id: chat for chat in lib.read_chats(video, tmp_path).chats}
    assert [(each.text, each.is_answer) for each in kept[first.chat].messages] == [
        ("Add the city", False),
        ("I added it.", True),
        ("A bit slower", False),
        ("It is slower.", True),
    ]
    assert [each.text for each in kept[other.chat].messages] == ["Say hello", "Hello."]
    assert [run.goes_on for run in store.load_runs(city / ".agents")] == [False, True, False]


async def test_a_new_session_in_a_chat_is_told_what_was_said(
    tmp_path: Path, video: str, city: Path, exports: list[str]
) -> None:
    agent = Agent([says(text, tmp_path) for text in ("Hello.", "Hello again.", "Once more.", "And again.")])
    await produced(video, tmp_path, agent, prompt="Say hello")
    await produced(video, tmp_path, agent, prompt="Again", new_session=True)
    # The session is not on the computer any more, and then one of another agent provider is picked.
    agent.lost.add("session")
    await produced(video, tmp_path, agent, prompt="Once more")
    await produced(video, tmp_path, agent, prompt="And again", model="claude-opus-5-6")

    assert agent.sessions == [None, None, None, None]
    assert "User: Say hello\nYou: Hello." in agent.told[1]
    assert "User: Again\nYou: Hello again." in agent.told[2]
    assert "You: Once more." in agent.told[3]
    assert "goes on from before" not in agent.told[0]
    assert [run.model for run in store.load_runs(city / ".agents")][-1] == "claude-opus-5-6"


async def test_what_comes_with_a_request_goes_to_the_agent_and_not_in_the_video(
    tmp_path: Path, video: str, city: Path, footage: None, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    style = tmp_path / "style.png"
    style.write_bytes(b"a picture")
    drawn: list[Path] = []

    def draw(references: list[Reference], fps: float, view: Any, folder: Path) -> list[Path]:
        drawn.append(folder / "marked-1.jpg")
        return drawn

    monkeypatch.setattr(lib.marks, "draw_marks", draw)
    change(video, tmp_path, lambda document: add_clip(document, "city", 0, 2))
    mark = Mark(shape="box", points=[(0, 0), (0.5, 0.5)], note="Bigger")
    marked = Reference(kind="moment", sequence="main", start=1, label="0:01", marks=[mark])
    clip = Reference(kind="clip", id="city", sequence="main", label="City")
    agent = Agent([says("It is bigger.", tmp_path)])

    result, _ = await produced(
        video, tmp_path, agent, prompt="", references=[marked, clip], files=[style, city / "assets/city.mp4"]
    )

    [message] = [each for each in lib.read_chats(video, tmp_path).chats[0].messages if not each.is_answer]
    copy = f".agents/runs/{result.run_id}/files/style.png"
    assert message.files == [copy, "assets/city.mp4"]
    for text in ("Make the changes written at the marks.", "Mark 1", "The clip `city`", str(city / copy)):
        assert text in agent.told[0]
    # It is shown the pictures right away, and opens the rest itself.
    assert agent.pictures[0] == (drawn[0], city / copy)
    assert lib.list_assets(video, tmp_path).assets[0].path == "assets/city.mp4"
    with pytest.raises(VideoProductionError) as missing:
        await produced(video, tmp_path, agent, files=[tmp_path / "gone.png"])
    assert missing.value.reason == "no-such-file"
    assert len(store.load_runs(city / ".agents")) == 1


async def test_a_message_reaches_the_agent_while_it_works(
    tmp_path: Path, video: str, city: Path, exports: list[str]
) -> None:
    at_work = asyncio.Event()

    async def waits(told: str) -> str:
        at_work.set()
        while not agent.steered:
            await asyncio.sleep(0.01)
        return "It is blue."

    agent = Agent([waits])
    run = await lib.produce_video(video, "Make it red", intelligence=agent, workspace=tmp_path)
    await at_work.wait()
    lib.steer_video(video, "No, blue", author=Author(kind="person"), workspace=tmp_path)
    events = [event async for event in run.events()]
    with pytest.raises(VideoProductionError) as late:
        lib.steer_video(video, "Or green", workspace=tmp_path)

    messages = lib.read_chats(video, tmp_path).chats[0].messages
    [steered] = [event for event in events if event.kind == "steered"]
    assert agent.steered == ["No, blue"]
    assert [each.text for each in messages] == ["Make it red", "No, blue", "It is blue."]
    assert steered.data == {"message": messages[1].id, "error": None}
    assert late.value.reason == "not-running"


async def test_agents_in_two_chats_work_at_once(tmp_path: Path, video: str, footage: None, exports: list[str]) -> None:
    first_works, second_is_done = asyncio.Event(), asyncio.Event()

    async def first(told: str) -> str:
        first_works.set()
        await second_is_done.wait()
        return await says("One.", tmp_path, lambda document: add_clip(document, "one", 0, 1))(told)

    one = await lib.produce_video(video, "Add one", intelligence=Agent([first]), workspace=tmp_path)
    await first_works.wait()
    two, _ = await produced(
        video,
        tmp_path,
        Agent([says("Two.", tmp_path, lambda document: add_clip(document, "two", 1, 1))]),
        prompt="Add two",
        new_chat=True,
    )
    second_is_done.set()
    result = await one.result()

    assert (result.status, two.status) == ("done", "done")
    assert set(lib.read_video(video, tmp_path).document.sequences["main"].clips) == {"one", "two"}
    assert [each.run for each in lib.list_versions(video, tmp_path).versions] == [None, two.run_id, one.run_id]


async def test_what_the_person_changes_meanwhile_is_kept_and_said(
    tmp_path: Path, video: str, footage: None, exports: list[str]
) -> None:
    async def both(told: str) -> str:
        await says("", tmp_path, lambda document: add_clip(document, "city", 0, 2))(told)
        read = lib.read_video(video, tmp_path).document
        base = read.model_copy(deep=True)
        read.title = "My tour"
        lib.save_video(video, read, base, tmp_path, Author(kind="person"))
        return await says("Done.", tmp_path, lambda document: add_clip(document, "more", 2, 2))(told)

    result, _ = await produced(video, tmp_path, Agent([both]))

    [changed] = result.changed
    assert (changed.with_person, changed.title) == (True, "My tour")
    assert set(lib.read_video(video, tmp_path).document.sequences["main"].clips) == {"city", "more"}
    # What both did is one version, however often it went back and forth.
    assert [each.run for each in lib.list_versions(video, tmp_path).versions] == [None, result.run_id]


@pytest.mark.parametrize("title", ["City tour", "My tour"])
async def test_a_run_that_changes_nothing_worth_a_version_saves_none_and_can_be_taken_back(
    title: str, tmp_path: Path, video: str, exports: list[str]
) -> None:
    def section(collapsed: bool) -> Callable[[VideoDocument], object]:
        return lambda document: with_plan(document, {"id": "intro", "collapsed": collapsed})

    def recorded(document: VideoDocument) -> None:
        section(True)(document)
        document.title = "Named by an agent"

    change(video, tmp_path, section(False))
    lib.save_version(video, "Planned", workspace=tmp_path)
    # What was only renamed before the agent starts is not worth a version either.
    change(video, tmp_path, lambda document: setattr(document, "title", title))
    agent = Agent([says("I recorded it.", tmp_path, recorded), says("Hello.", tmp_path)])

    result, _ = await produced(video, tmp_path, agent)
    await produced(video, tmp_path, agent, prompt="And now")

    [changed] = result.changed
    assert (changed.before, changed.version, changed.title, exports) == ("v2", None, "Named by an agent", [])
    assert [version.id for version in lib.list_versions(video, tmp_path).versions] == ["v1", "v2"]
    # The session is not told of its own work as if someone else had done it.
    assert "The video changed since" not in agent.told[1]

    assert changed.started_from is not None
    # It is not in the history, so no fork can start from it.
    with pytest.raises(VideoProductionError) as unlisted:
        lib.fork_version(video, "Other", changed.started_from, workspace=tmp_path)
    assert unlisted.value.reason == "no-such-version"
    taken = lib.restore_version(video, changed.started_from, PERSON, tmp_path)

    now = lib.read_video(video, tmp_path).document.title
    assert (now, lib.read_plan(video, tmp_path).plan.sections[0].collapsed) == (title, False)
    assert ([version.id for version in taken.versions], taken.unsaved) == (["v1", "v2"], title == "My tour")


async def test_taking_back_a_run_puts_back_what_was_not_worth_a_version(
    tmp_path: Path, video: str, footage: None, exports: list[str]
) -> None:
    change(video, tmp_path, lambda document: setattr(document, "title", "My tour"))
    agent = Agent([says("I added it.", tmp_path, lambda document: add_clip(document, "city", 0, 2))])
    result, _ = await produced(video, tmp_path, agent)
    [changed] = result.changed
    assert (changed.before, version_of(changed).id) == ("v1", "v2")
    assert changed.started_from is not None
    change(video, tmp_path, lambda document: add_clip(document, "mine", 2, 2))

    taken = lib.restore_version(video, changed.started_from, PERSON, tmp_path)

    document = lib.read_video(video, tmp_path).document
    assert (document.title, document.sequences["main"].clips) == ("My tour", {})
    # What was changed since is kept first.
    assert [(version.label, version.automatic) for version in taken.versions[2:]] == [
        ("Before taking back agent changes", True),
        ("Took back agent changes", False),
    ]
    assert set(lib.read_version(video, "v3", tmp_path).document.sequences["main"].clips) == {"city", "mine"}


async def test_that_a_person_changed_the_video_is_known_after_an_agent_saves_over_it(
    tmp_path: Path, video: str, footage: None, exports: list[str]
) -> None:
    async def both(told: str) -> str:
        document = lib.read_video(video, tmp_path).document
        add_clip(document, "mine", 0, 2)
        lib.save_video(video, document, workspace=tmp_path, author=PERSON)
        add_clip(document, "its", 2, 2)
        lib.save_video(video, document, workspace=tmp_path)
        return "Done."

    result, _ = await produced(video, tmp_path, Agent([both]))

    [changed] = result.changed
    assert (changed.with_person, version_of(changed).id) == (True, "v2")


async def test_an_agent_names_its_chat_once_and_the_person_has_the_last_word(
    tmp_path: Path, video: str, city: Path, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def names(told: str) -> str:
        monkeypatch.setenv(RUN_VARIABLE, f"{video}/{store.load_runs(city / '.agents')[-1].id}")
        return lib.rename_chat("  City\nopening ", workspace=tmp_path).title

    agent = Agent([names, names, says("Hello.", tmp_path)])
    first, _ = await produced(video, tmp_path, agent, prompt="Make an opening")
    lib.rename_chat("Opening", video, first.chat, tmp_path)
    second, _ = await produced(video, tmp_path, agent, prompt="Again", new_session=True)

    assert (first.message, second.message) == ("City opening", "Opening")
    assert ["rename-chat" in told for told in agent.told] == [True, False]


async def test_an_agent_names_what_it_changed(
    tmp_path: Path, video: str, city: Path, footage: None, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def names(told: str) -> str:
        monkeypatch.setenv(RUN_VARIABLE, f"{video}/{store.load_runs(city / '.agents')[-1].id}")
        await says("", tmp_path, lambda document: add_clip(document, "one", 0, 1))(told)
        lib.name_version("One", workspace=tmp_path)
        with pytest.raises(VideoProductionError) as unnamed:
            lib.name_version(" ", workspace=tmp_path)
        assert unnamed.value.reason == "no-name"
        return lib.name_version(" The first\nclip ", workspace=tmp_path)

    result, _ = await produced(video, tmp_path, Agent([names]))

    [changed] = result.changed
    assert result.message == version_of(changed).label == "The first clip"
    assert (changed.before, version_of(changed).id) == ("v1", "v2")


def test_only_an_agent_of_the_tool_names_its_version(tmp_path: Path) -> None:
    with pytest.raises(VideoProductionError) as refused:
        lib.name_version("One", workspace=tmp_path)

    assert refused.value.reason == "no-run"


@pytest.mark.detach
async def test_a_detached_run_goes_on_in_a_process_of_its_own(
    tmp_path: Path, video: str, footage: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(produce, "BACKGROUND_COMMAND", detached_agent.command())

    run = await lib.produce_video(video, "Wait for me", detach=True, export=False, workspace=tmp_path)
    await run.steer("Go on")
    events = [event async for event in run.events()]
    result = await run.result()

    activity = lib.read_video_activity(video, workspace=tmp_path)
    assert (result.status, result.message, result.chat) == ("done", "I was told: Go on", run.chat)
    assert [event.kind for event in events][:1] == ["started"]
    assert activity.events[run.run_id] == events
    assert lib.read_video_activity(video, activity.cursor, tmp_path).events == {}


async def test_the_export_goes_by_the_setting_unless_it_is_named(
    tmp_path: Path, video: str, footage: None, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(lib, "view_video", lambda *arguments, **more: VideoPictures(pictures=[]))
    path = app_settings.settings_path()
    app_settings.save_app_settings(AppSettings(export_when_done=False), path)
    longer = [1.0, 2.0]

    def longer_each_time(document: VideoDocument) -> None:
        clear(document)
        add_clip(document, "city", 0, longer.pop(0))

    turns = [says("Done.", tmp_path, longer_each_time), says("Done.", tmp_path, longer_each_time)]
    agent = Agent(turns)
    off, _ = await produced(video, tmp_path, agent)
    on, _ = await produced(video, tmp_path, agent, export=True)

    assert (off.changed[0].export, on.changed[0].export) == (None, Path("City tour-latest.mp4"))


async def test_an_agent_makes_things_with_what_is_picked_and_is_told_when_that_changes(
    tmp_path: Path, video: str, exports: list[str]
) -> None:
    path = app_settings.settings_path()
    agent = Agent([says("Hello.", tmp_path) for _ in range(4)])
    await produced(video, tmp_path, agent)
    await produced(video, tmp_path, agent)
    app_settings.save_app_settings(
        AppSettings(media_models={"image": "openai/gpt-image-2.6-flare", "sound-effect": "chatgpt"}), path
    )
    await produced(video, tmp_path, agent)
    await produced(video, tmp_path, agent, new_chat=True)

    first, unchanged, changed, new = agent.told
    picked = "`image-design design-image --image-provider openai --image-model gpt-image-2.6-flare`"
    of_its_own = "`audio-production produce-audio` and the first provider that `audio-production list-audio-providers`"
    picked_sound = "`audio-production produce-audio --audio-provider chatgpt`"
    assert picked not in first
    assert f"make pictures with `image-design design-image`, and sounds with {of_its_own}" in first
    assert "make pictures with" not in unchanged
    assert "The user changed what to make pictures and sounds with." in changed
    for told in (changed, new):
        assert f"make pictures with {picked}, and sounds with {picked_sound}." in told


async def test_a_chat_is_deleted_with_what_its_agent_did(
    tmp_path: Path, video: str, city: Path, exports: list[str]
) -> None:
    agent = Agent([says("Hello.", tmp_path), says("Hello.", tmp_path)])
    first, _ = await produced(video, tmp_path, agent)
    second, _ = await produced(video, tmp_path, agent, new_chat=True)

    left = lib.delete_chat(video, first.chat, tmp_path)

    assert [chat.id for chat in left.chats] == [second.chat]
    assert [run.id for run in store.load_runs(city / ".agents")] == [second.run_id]
    assert [each.name for each in (city / ".agents/runs").iterdir()] == [second.run_id]


async def test_the_agent_has_this_tool_and_those_that_come_with_it(
    tmp_path: Path, video: str, exports: list[str], tool_folder: Path
) -> None:
    agent = Agent([says("Hello.", tmp_path)])
    await produced(video, tmp_path, agent, model="gpt-6.2-sol", reasoning_effort="low")

    request = agent.request
    assert request is not None
    assert (request.model, request.reasoning_effort, request.workspace) == ("gpt-6.2-sol", "low", tmp_path)
    [commands] = request.path_directories
    assert commands.is_relative_to(tool_folder)
    for name in ("video-production", "image-design", "audio-production"):
        assert f"{name.replace('-', '_')}.cli" in (commands / name).read_text(encoding="utf-8")
    skills = {skill.parent.name for folder in request.skill_directories for skill in folder.glob("*/SKILL.md")}
    assert skills == {"recording-footage"}
    environment = interface.agent_environment(request)
    assert str(commands) in environment["PATH"]
    assert environment[RUN_VARIABLE].startswith(f"{video}/")


def test_the_command_prints_what_came_of_it_and_fails_when_the_agent_did(
    tmp_path: Path, video: str, footage: None, exports: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    agents = [
        Agent([says("I added it.", tmp_path, lambda document: add_clip(document, "city", 0, 2))]),
        Agent([says("I tried.", tmp_path)], error="No credit is left."),
    ]
    monkeypatch.setattr(interface, "_shipped", lambda provider: agents.pop(0))
    asked = ["produce-video", "Add the city", "--video", video, "--export", "--workspace", str(tmp_path)]

    done = CliRunner().invoke(app, asked)
    failed = CliRunner().invoke(app, [*asked, "--json"])
    shown = CliRunner().invoke(app, [*asked, "--show-prompt"])

    assert done.exit_code == 0
    assert done.stdout.splitlines()[0] == "I added it."
    assert "Version v2 on main: The clip city was added" in done.stdout
    assert "Exported City tour-latest.mp4" in done.stdout
    assert failed.exit_code == 1
    assert json.loads(failed.stdout.splitlines()[-1])["data"]["error"].startswith("The agent did not finish")
    assert "Add the city" in shown.stdout
    of_video = ["--video", video, "--workspace", str(tmp_path)]
    [line] = CliRunner().invoke(app, ["list-chats", *of_video]).stdout.splitlines()
    did = CliRunner().invoke(app, ["read-video-activity", *of_video]).stdout
    assert ": Add the city, " in line
    assert did.count("Run ") == 2
    assert "I added it.\nVersion v2" in did
