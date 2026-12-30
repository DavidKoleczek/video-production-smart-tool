"""Drives the Codex adapter with the SDK's client faked, so neither a Codex sign-in nor a network is needed."""

import asyncio
from collections.abc import AsyncIterator, Callable
import gc
import os
from pathlib import Path
from typing import Any

from openai_codex import CodexConfig, InvalidRequestError, LocalImageInput, Sandbox, TextInput
from openai_codex.generated.notification_registry import NOTIFICATION_MODELS
from openai_codex.models import Notification, UnknownNotification
from openai_codex.types import GetAccountResponse, ReasoningEffort
import pytest

from video_production.intelligence.codex import run as running
from video_production.intelligence.codex import setup
from video_production.intelligence.codex.run import CodexIntelligence
from video_production.intelligence.schemas import AgentEvent, AgentMessage, AgentRequest
from video_production.schemas import VideoProductionError
from video_production.shared.runs.agent_events import shown

THREAD = "fake-thread"
# A command can draw a box around its error.
OVERLAPS = "starting\n\u256d\u2500\u2500 Error \u2500\u2500\u256e\n\u2502 It overlaps. \u2502\n\u2570\u2500\u2500\u2500\u256f\n"


def notification(method: str, params: dict[str, Any]) -> Notification:
    """The notification as the SDK hands it over: a typed payload when it parses, else the raw params."""
    model = NOTIFICATION_MODELS.get(method)
    payload = UnknownNotification(params=params) if model is None else model.model_validate(params)
    return Notification(method=method, payload=payload)


def started(item: dict[str, Any]) -> Notification:
    return notification("item/started", {"item": item, "threadId": THREAD, "turnId": "t", "startedAtMs": 1_000})


def completed(item: dict[str, Any]) -> Notification:
    return notification("item/completed", {"item": item, "threadId": THREAD, "turnId": "t", "completedAtMs": 2_000})


def message(text: str) -> Notification:
    return completed({"id": "msg_1", "type": "agentMessage", "phase": "final_answer", "text": text})


def command(exit_code: int | None = None, output: str = "") -> dict[str, Any]:
    item: dict[str, Any] = {
        "id": "exec-1",
        "type": "commandExecution",
        "command": "powershell -Command 'video-production check-video --video demo'",
        "commandActions": [{"command": "video-production check-video --video demo", "type": "unknown"}],
        "cwd": "/work",
        "status": "inProgress",
    }
    if exit_code is not None:
        item |= {"status": "completed" if exit_code == 0 else "failed", "exitCode": exit_code}
        item["aggregatedOutput"] = output
    return item


def usage(input_tokens: int, output_tokens: int, total: int) -> Notification:
    def counts(total_tokens: int) -> dict[str, int]:
        return {
            "inputTokens": input_tokens,
            "outputTokens": output_tokens,
            "cachedInputTokens": 3,
            "cacheWriteInputTokens": 0,
            "reasoningOutputTokens": 1,
            "totalTokens": total_tokens,
        }

    tokens = {"last": counts(input_tokens + output_tokens), "total": counts(total)}
    return notification("thread/tokenUsage/updated", {"threadId": THREAD, "turnId": "t", "tokenUsage": tokens})


def turn_completed(status: str = "completed", error: str | None = None) -> Notification:
    turn: dict[str, Any] = {"id": "t", "items": [], "status": status}
    if error is not None:
        turn["error"] = {"message": error}
    return notification("turn/completed", {"threadId": THREAD, "turn": turn})


class Turn:
    """One turn whose notifications are queued by a script, or by an interrupt."""

    def __init__(self, world: "World") -> None:
        self._world = world
        self._queue: asyncio.Queue[Notification | Exception] = asyncio.Queue()

    def emit(self, *notifications: Notification | Exception) -> None:
        for each in notifications:
            self._queue.put_nowait(each)

    async def stream(self) -> AsyncIterator[Notification]:
        while True:
            each = await self._queue.get()
            if isinstance(each, Exception):
                raise each
            yield each
            if each.method == "turn/completed":
                return

    async def steer(self, input: list[TextInput | LocalImageInput]) -> None:
        if self._world.is_turn_over:
            raise InvalidRequestError(-32600, "There is no turn to steer.")
        self._world.steered.append(said(input))
        self._world.scripts.pop(0)(self)

    async def interrupt(self) -> None:
        self._world.interrupts += 1
        if self._world.is_gone:
            self.emit(ConnectionError("Codex is gone."))
            raise ConnectionError("Codex is gone.")
        self.emit(turn_completed("interrupted"))


type Script = Callable[[Turn], None]


def said(input: list[TextInput | LocalImageInput]) -> list[str]:
    """What Codex is told, with each picture by its path."""
    return [each.text if isinstance(each, TextInput) else each.path for each in input]


class Thread:
    id = THREAD

    def __init__(self, world: "World") -> None:
        self._world = world

    async def turn(self, input: list[TextInput | LocalImageInput], **options: Any) -> Turn:
        self._world.turns.append((said(input), options))
        turn = Turn(self._world)
        self._world.scripts.pop(0)(turn)
        return turn


class World:
    """Stands in for AsyncCodex, and keeps what was asked of it."""

    def __init__(self) -> None:
        self.scripts: list[Script] = []
        self.configs: list[CodexConfig] = []
        self.threads: list[dict[str, Any]] = []
        self.resumed: list[str] = []
        self.skill_roots: list[list[str]] = []
        self.turns: list[tuple[list[str], dict[str, Any]]] = []
        self.steered: list[list[str]] = []
        self.is_turn_over = False
        self.interrupts = 0
        self.closed = 0
        self.is_gone = False
        self.start_failure: Exception | None = None
        self.needs_sign_in = False

    def codex(self, config: CodexConfig) -> Any:
        world = self
        world.configs.append(config)

        class Client:
            async def request(self, method: str, parameters: dict[str, list[str]], response_model: type) -> None:
                assert method == setup.SKILL_ROOTS_METHOD
                world.skill_roots.append(parameters["extraRoots"])

        class Codex:
            _client = Client()

            async def __aenter__(self) -> "Codex":
                if world.start_failure is not None:
                    raise world.start_failure
                return self

            async def __aexit__(self, *_: object) -> None:
                world.closed += 1

            async def account(self) -> GetAccountResponse:
                return GetAccountResponse(requires_openai_auth=world.needs_sign_in)

            async def thread_start(self, **options: Any) -> Thread:
                world.threads.append(options)
                return Thread(world)

            async def thread_resume(self, id: str, **options: Any) -> Thread:
                if id != THREAD:
                    raise InvalidRequestError(-32600, f"no rollout found for thread id {id}")
                world.resumed.append(id)
                return Thread(world)

        return Codex()


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> World:
    world = World()
    monkeypatch.setattr(running, "AsyncCodex", world.codex)
    return world


def request(workspace: Path, **fields: Any) -> AgentRequest:
    asked: dict[str, Any] = {"model": "gpt-6.3-astra", "reasoning_effort": "persistent", **fields}
    asked = {"message": AgentMessage("Do the work."), **asked}
    return AgentRequest(workspace=workspace, **asked)


async def collected(run: running.CodexRun) -> list[AgentEvent]:
    return [each async for each in run.events()]


async def test_a_run_reports_what_the_agent_does(world: World, tmp_path: Path) -> None:
    edit = {
        "id": "edit-1",
        "type": "fileChange",
        "status": "inProgress",
        "changes": [{"path": "C:/work/video.json", "kind": {"type": "update"}, "diff": "@@"}],
    }
    look = {"id": "look-1", "type": "imageView", "path": "C:/work/sheet-1.jpg"}
    world.scripts.append(
        lambda turn: turn.emit(
            started({"id": "rs_1", "type": "reasoning", "summary": [], "content": []}),
            completed({"id": "rs_1", "type": "reasoning", "summary": ["Plan.", "Run it."], "content": []}),
            started(edit),
            completed(edit | {"status": "completed"}),
            started(command()),
            completed(command(1, OVERLAPS)),
            usage(10, 2, 12),
            usage(10, 2, 12),
            started(look),
            completed(look),
            usage(20, 4, 36),
            message("done"),
            turn_completed(),
        )
    )

    given = {"path_directories": [tmp_path / "bin"], "skill_directories": [tmp_path / "skills"]}
    run = await CodexIntelligence().start(request(tmp_path, **given))
    events = await collected(run)
    result = await run.result()

    assert (result.text, result.session_id, result.error) == ("done", THREAD, None)
    assert world.skill_roots == [[str((tmp_path / "skills").resolve())]]
    assert [line for event in events if (line := shown(event))] == [
        "> Change video.json",
        "> video-production check-video --video demo",
        "> Look at sheet-1.jpg",
        "done",
    ]
    [reasoning] = [event for event in events if event.kind == "reasoning"]
    [failure] = [event for event in events if event.data.get("success") is False]
    assert reasoning.text == "Plan.\n\nRun it."
    assert (failure.data["error"], failure.text) == ("It overlaps.", OVERLAPS)
    # The same count twice is one model call.
    assert [event.data["input_tokens"] for event in events if event.kind == "usage"] == [10, 20]
    assert events[-1].kind == "terminal"

    [config], [thread] = world.configs, world.threads
    assert config.config_overrides == setup.TELEMETRY_OFF
    assert config.env is not None
    assert config.env["PATH"].startswith(f"{tmp_path / 'bin'}{os.pathsep}")
    assert (thread["cwd"], thread["model"], thread["sandbox"]) == (
        str(tmp_path.resolve()),
        "gpt-6.3-astra",
        Sandbox.full_access,
    )
    assert world.turns[0][0] == ["Do the work."]
    assert world.turns[0][1]["effort"] == ReasoningEffort("persistent")
    assert world.closed == 1


async def test_what_follows_goes_on_in_the_same_session_until_there_is_nothing(world: World, tmp_path: Path) -> None:
    follow_ups = [AgentMessage("Fix this."), None]

    async def follow_up() -> AgentMessage | None:
        return follow_ups.pop(0)

    world.scripts += [
        lambda turn: turn.emit(message("first"), turn_completed()),
        lambda turn: turn.emit(message("second"), turn_completed()),
    ]

    run = await CodexIntelligence().start(request(tmp_path, follow_up=follow_up))
    result = await run.result()

    assert [told for told, _ in world.turns] == [["Do the work."], ["Fix this."]]
    assert len(world.threads) == 1
    assert (result.text, follow_ups) == ("second", [])


async def test_a_run_goes_on_in_a_session_and_is_shown_pictures(world: World, tmp_path: Path) -> None:
    frame = tmp_path / "frame.png"
    world.scripts.append(lambda turn: turn.emit(message("done"), turn_completed()))

    asked = request(tmp_path, session=THREAD, message=AgentMessage("Bigger.", (frame,)))
    result = await (await CodexIntelligence().start(asked)).result()
    with pytest.raises(VideoProductionError) as gone:
        await CodexIntelligence().start(request(tmp_path, session="another"))

    assert (world.resumed, world.threads, result.session_id) == ([THREAD], [], THREAD)
    assert world.turns[0][0] == ["Bigger.", str(frame)]
    assert gone.value.reason == "no-such-session"


async def test_a_message_reaches_the_agent_in_its_turn_or_in_one_of_its_own(world: World, tmp_path: Path) -> None:
    checking, checked = asyncio.Event(), []

    async def follow_up() -> AgentMessage | None:
        if checked:
            return None
        checking.set()
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            checked.append("stopped")
            raise
        return None

    world.scripts += [
        lambda turn: turn.emit(message("On it.")),
        # What comes of the message that is sent in the turn.
        lambda turn: turn.emit(message("Slower."), turn_completed()),
        lambda turn: turn.emit(message("Blue."), turn_completed()),
    ]

    run = await CodexIntelligence().start(request(tmp_path, follow_up=follow_up))
    await run.steer(AgentMessage("Slower"))
    await checking.wait()
    # What follows, such as the check, gives way to the message.
    await run.steer(AgentMessage("And blue"))
    result = await run.result()
    with pytest.raises(VideoProductionError) as late:
        await run.steer(AgentMessage("And green"))

    assert world.steered == [["Slower"]]
    assert [told for told, _ in world.turns] == [["Do the work."], ["And blue"]]
    assert (result.text, checked, late.value.reason) == ("Blue.", ["stopped"], "not-running")


async def test_a_message_that_comes_as_the_turn_ends_begins_the_next(world: World, tmp_path: Path) -> None:
    turns: list[Turn] = []
    world.is_turn_over = True
    world.scripts += [turns.append, lambda turn: turn.emit(message("Blue."), turn_completed())]

    run = await CodexIntelligence().start(request(tmp_path))
    await run.steer(AgentMessage("And blue"))
    turns[0].emit(message("done"), turn_completed())
    result = await run.result()

    assert [told for told, _ in world.turns] == [["Do the work."], ["And blue"]]
    assert result.text == "Blue."


@pytest.mark.parametrize("is_gone", [False, True])
async def test_a_run_that_is_stopped_ends_its_turn_whether_or_not_codex_is_still_there(
    is_gone: bool, world: World, tmp_path: Path
) -> None:
    unheard: list[dict[str, Any]] = []
    asyncio.get_running_loop().set_exception_handler(lambda loop, context: unheard.append(context))
    world.is_gone = is_gone
    world.scripts.append(lambda turn: turn.emit(message("On it."), started(command())))

    run = await CodexIntelligence().start(request(tmp_path))
    await run.cancel()
    result = await run.result()
    del run
    gc.collect()

    assert (result.cancelled, result.error, world.interrupts, world.closed) == (True, None, 1, 1)
    assert unheard == []


async def test_a_run_that_is_stopped_while_it_is_asked_what_follows_ends_that(world: World, tmp_path: Path) -> None:
    asked, ended = asyncio.Event(), []

    async def follow_up() -> AgentMessage | None:
        asked.set()
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            ended.append("follow up")
            raise
        return None

    world.scripts.append(lambda turn: turn.emit(message("done"), turn_completed()))

    run = await CodexIntelligence().start(request(tmp_path, follow_up=follow_up))
    await asked.wait()
    await run.cancel()

    assert (await run.result()).cancelled
    assert (ended, world.interrupts) == (["follow up"], 0)


async def test_a_turn_that_fails_ends_the_run_with_why(world: World, tmp_path: Path) -> None:
    world.scripts.append(lambda turn: turn.emit(message("On it."), turn_completed("failed", "No credit is left.")))

    result = await (await CodexIntelligence().start(request(tmp_path))).result()

    assert (result.text, result.error) == ("On it.", "No credit is left.")


async def test_what_keeps_codex_from_starting_is_said_with_what_to_do(world: World, tmp_path: Path) -> None:
    async def refused() -> VideoProductionError:
        with pytest.raises(VideoProductionError) as failure:
            await CodexIntelligence().start(request(tmp_path))
        return failure.value

    world.needs_sign_in = True
    signed_out = await refused()
    world.start_failure = OSError("No such file.")
    broken = await refused()

    assert (signed_out.reason, broken.reason) == ("not-signed-in", "agent-unavailable")
    assert "codex login" in str(signed_out)
    assert "No such file." in str(broken)
