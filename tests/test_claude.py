"""Drives the Claude adapter with the SDK's client faked, so neither a Claude sign-in nor a network is needed."""

import asyncio
from collections.abc import AsyncIterable, AsyncIterator, Callable
import os
from pathlib import Path
from typing import Any

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    ContentBlock,
    Message,
    ResultMessage,
    SystemMessage,
    TextBlock,
    ThinkingBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)
import pytest

from video_production.intelligence.claude import run as running
from video_production.intelligence.claude import setup
from video_production.intelligence.claude.run import ClaudeIntelligence
from video_production.intelligence.schemas import AgentEvent, AgentMessage, AgentRequest
from video_production.schemas import VideoProductionError
from video_production.shared.runs.agent_events import shown

SESSION = "fake-session"
MODEL = "claude-opus-5-6"


def counted(count: int, added: int) -> SystemMessage:
    data = {"session_id": SESSION, "estimated_tokens": count, "estimated_tokens_delta": added}
    return SystemMessage(subtype="thinking_tokens", data=data)


def assistant(*blocks: ContentBlock) -> AssistantMessage:
    return AssistantMessage(content=list(blocks), model=MODEL)


def returned(id: str, content: str | list[dict[str, Any]], is_error: bool = False) -> UserMessage:
    return UserMessage(content=[ToolResultBlock(tool_use_id=id, content=content, is_error=is_error)])


def result(answers: str | list[str] | None, error: str | None = None) -> ResultMessage:
    return ResultMessage(
        subtype="success" if error is None else "error_during_execution",
        duration_ms=1,
        duration_api_ms=1,
        is_error=error is not None,
        num_turns=1,
        session_id=SESSION,
        usage={"input_tokens": 10, "output_tokens": 2, "cache_read_input_tokens": 3, "cache_creation_input_tokens": 4},
        errors=None if error is None else [error],
        user_message_uuid=answers if isinstance(answers, str) else None,
        user_message_uuids=answers if isinstance(answers, list) else None,
    )


class Client:
    """Stands in for ClaudeSDKClient: each message it is sent queues what the next script says of it."""

    def __init__(self, world: "World") -> None:
        self._world = world
        self._queue: asyncio.Queue[Message | None] = asyncio.Queue()

    def push(self, *messages: Message | None) -> None:
        for each in messages:
            self._queue.put_nowait(each)

    async def __aenter__(self) -> "Client":
        if self._world.start_failure is not None:
            raise self._world.start_failure
        return self

    async def __aexit__(self, *_: object) -> None:
        self._world.closed += 1

    async def get_server_info(self) -> dict[str, Any]:
        return {"account": self._world.account}

    async def query(self, prompt: AsyncIterable[dict[str, Any]]) -> None:
        async for sent in prompt:
            self._world.sent.append([each.get("text") or each["source"] for each in sent["message"]["content"]])
            self._world.scripts.pop(0)(self, sent["uuid"])

    async def receive_messages(self) -> AsyncIterator[Message]:
        while (message := await self._queue.get()) is not None:
            yield message

    async def interrupt(self) -> None:
        self._world.interrupts += 1
        if self._world.is_gone:
            self.push(None)
            # The SDK waits for an answer that nobody gives.
            await asyncio.sleep(60)
        self.push(result(None))


type Script = Callable[[Client, str], None]


class World:
    """What the adapter asked of the SDK, and what it answers with."""

    def __init__(self) -> None:
        self.scripts: list[Script] = []
        self.options: list[ClaudeAgentOptions] = []
        self.sent: list[list[Any]] = []
        self.sessions = {SESSION}
        self.interrupts = 0
        self.closed = 0
        self.is_gone = False
        self.start_failure: Exception | None = None
        self.account: dict[str, Any] = {"apiKeySource": "ANTHROPIC_API_KEY", "tokenSource": "none"}

    def client(self, options: ClaudeAgentOptions) -> Client:
        self.options.append(options)
        return Client(self)


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> World:
    world = World()
    monkeypatch.setattr(running, "ClaudeSDKClient", world.client)
    monkeypatch.setattr(running, "get_session_info", lambda id, folder: id if id in world.sessions else None)
    # Whether this machine has Git Bash would otherwise decide the shell a run gets on Windows.
    monkeypatch.setattr(setup, "git_bash", lambda: Path("C:/Program Files/Git/bin/bash.exe"))
    return world


def request(workspace: Path, **fields: Any) -> AgentRequest:
    asked: dict[str, Any] = {"model": MODEL, "reasoning_effort": "max", **fields}
    asked = {"message": AgentMessage("Do the work."), **asked}
    return AgentRequest(workspace=workspace, **asked)


async def collected(run: running.ClaudeRun) -> list[AgentEvent]:
    return [each async for each in run.events()]


async def test_a_run_reports_what_the_agent_does(world: World, tmp_path: Path) -> None:
    world.scripts.append(
        lambda client, sent: client.push(
            counted(50, 50),
            counted(80, 30),
            assistant(ThinkingBlock(thinking="Plan it.", signature="s"), TextBlock(" ")),
            assistant(ToolUseBlock(id="1", name="Edit", input={"file_path": "C:/work/video.json"})),
            returned("1", "Edited."),
            assistant(
                ToolUseBlock(id="2", name="Bash", input={"command": "video-production check-video --video demo"})
            ),
            returned("2", "Exit code 1\nIt overlaps.\n", is_error=True),
            assistant(ToolUseBlock(id="3", name="Read", input={"file_path": "C:/work/sheet-1.jpg"})),
            returned("3", [{"type": "image", "source": {"data": "..."}}]),
            assistant(ToolUseBlock(id="4", name="mcp__music__find_song", input={"mood": "calm"})),
            returned("4", [{"type": "text", "text": "One song."}]),
            assistant(TextBlock("done")),
            result(sent),
        )
    )

    run = await ClaudeIntelligence().start(request(tmp_path, path_directories=[tmp_path / "bin"]))
    events = await collected(run)
    ended = await run.result()

    assert (ended.text, ended.session_id, ended.error) == ("done", SESSION, None)
    assert [line for event in events if (line := shown(event))] == [
        "> Change video.json",
        "> video-production check-video --video demo",
        "> Look at sheet-1.jpg",
        '> find_song {"mood": "calm"}',
        "done",
    ]
    assert [event.kind for event in events[:2]] == ["reasoning_started", "reasoning"]
    assert events[1].text == "Plan it."
    [failure] = [event for event in events if event.data.get("success") is False]
    assert (failure.data["error"], failure.data["tool_name"]) == ("It overlaps.", "Bash")
    assert (events[-3].kind, events[-3].text) == ("message", "done")
    assert [event.data["server"] for event in events if "server" in event.data] == ["music", "music"]
    # What was read from the cache or written to it is part of the input.
    [usage] = [event.data for event in events if event.kind == "usage"]
    assert usage == {"input_tokens": 17, "cached_input_tokens": 3, "output_tokens": 2}
    assert events[-1].kind == "terminal"

    [options] = world.options
    assert (options.cwd, options.model, options.effort) == (tmp_path.resolve(), MODEL, "max")
    assert (options.tools, options.permission_mode) == (setup.TOOLS, "auto")
    assert options.env.items() >= setup.TELEMETRY_OFF.items()
    assert options.env["PATH"].startswith(f"{tmp_path / 'bin'}{os.pathsep}")
    assert (options.resume, world.sent, world.closed) == (None, [["Do the work."]], 1)


async def test_skills_are_given_as_a_plugin_beside_the_user_s_own(
    world: World, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(setup, "local_directory", lambda: tmp_path / "local")
    skill = tmp_path / "skills" / "recording"
    (skill / "references").mkdir(parents=True)
    (skill / "SKILL.md").write_text("Record it.", encoding="utf-8")
    (skill / "references" / "more.md").write_text("More.", encoding="utf-8")
    world.scripts.append(lambda client, sent: client.push(assistant(TextBlock("done")), result(sent)))

    run = await ClaudeIntelligence().start(request(tmp_path, skill_directories=[tmp_path / "skills"]))
    await run.result()

    [options] = world.options
    [plugin] = [Path(each["path"]) for each in options.plugins]
    assert (plugin.name, plugin.is_relative_to(tmp_path / "local")) == ("video-production", True)
    assert (plugin / "skills/recording/references/more.md").read_text(encoding="utf-8") == "More."
    assert (options.skills, options.setting_sources) == ("all", ["user", "project", "local"])


async def test_what_follows_goes_on_in_the_same_session_and_not_with_a_turn_claude_began_itself(
    world: World, tmp_path: Path
) -> None:
    follow_ups = [AgentMessage("Fix this."), None]

    async def follow_up() -> AgentMessage | None:
        return follow_ups.pop(0)

    world.scripts += [
        lambda client, sent: client.push(
            assistant(TextBlock("first")),
            result(sent),
            # A command it left running is over, which it hears of once the turn is.
            assistant(TextBlock("The command is over.")),
            result(None),
        ),
        lambda client, sent: client.push(assistant(TextBlock("second")), result(sent)),
    ]

    run = await ClaudeIntelligence().start(request(tmp_path, follow_up=follow_up))
    ended = await run.result()

    assert world.sent == [["Do the work."], ["Fix this."]]
    assert (ended.text, follow_ups, len(world.options)) == ("second", [], 1)


async def test_a_run_goes_on_in_a_session_and_is_shown_pictures(world: World, tmp_path: Path) -> None:
    frame = tmp_path / "frame.png"
    frame.write_bytes(b"a picture")
    world.scripts.append(lambda client, sent: client.push(assistant(TextBlock("done")), result(sent)))

    asked = request(tmp_path, session=SESSION, message=AgentMessage("Bigger.", (frame,)))
    ended = await (await ClaudeIntelligence().start(asked)).result()
    with pytest.raises(VideoProductionError) as gone:
        await ClaudeIntelligence().start(request(tmp_path, session="another"))

    assert (ended.text, [options.resume for options in world.options]) == ("done", [SESSION])
    assert world.sent == [["Bigger.", {"type": "base64", "media_type": "image/png", "data": "YSBwaWN0dXJl"}]]
    assert gone.value.reason == "no-such-session"


@pytest.mark.parametrize("is_late", [False, True])
async def test_a_message_is_answered_in_the_turn_or_in_the_one_it_begins(
    is_late: bool, world: World, tmp_path: Path
) -> None:
    ids: list[str] = []

    def answered(client: Client, sent: str) -> None:
        ids.append(sent)
        if is_late:
            # The turn was over as the message went out, so its result comes first, and the message begins another.
            client.push(assistant(TextBlock("done")), result(ids[:1]), assistant(TextBlock("Slower.")), result([sent]))
        else:
            client.push(assistant(TextBlock("Slower.")), result(ids))

    world.scripts += [lambda client, sent: ids.append(sent), answered]

    run = await ClaudeIntelligence().start(request(tmp_path))
    await run.steer(AgentMessage("Slower"))
    ended = await run.result()

    assert (ended.text, world.sent) == ("Slower.", [["Do the work."], ["Slower"]])


@pytest.mark.parametrize("is_gone", [False, True])
async def test_a_run_that_is_stopped_ends_its_turn_whether_or_not_claude_is_still_there(
    is_gone: bool, world: World, tmp_path: Path
) -> None:
    world.is_gone = is_gone
    world.scripts.append(lambda client, sent: client.push(assistant(TextBlock("On it."))))

    run = await ClaudeIntelligence().start(request(tmp_path))
    async with asyncio.timeout(5):
        await run.cancel()
    ended = await run.result()

    assert (ended.cancelled, ended.error, world.interrupts, world.closed) == (True, None, 1, 1)


async def test_a_turn_that_fails_ends_the_run_with_why(world: World, tmp_path: Path) -> None:
    world.scripts.append(
        lambda client, sent: client.push(assistant(TextBlock("On it.")), result(None, "No credit is left."))
    )

    ended = await (await ClaudeIntelligence().start(request(tmp_path))).result()

    assert (ended.text, ended.error) == ("On it.", "No credit is left.")


async def test_what_keeps_claude_from_starting_is_said_with_what_to_do(world: World, tmp_path: Path) -> None:
    async def refused() -> VideoProductionError:
        with pytest.raises(VideoProductionError) as failure:
            await ClaudeIntelligence().start(request(tmp_path))
        return failure.value

    world.account = {"apiProvider": "firstParty", "tokenSource": "none"}
    signed_out = await refused()
    world.start_failure = OSError("No such file.")
    broken = await refused()

    assert (signed_out.reason, broken.reason) == ("not-signed-in", "agent-unavailable")
    assert "ANTHROPIC_API_KEY" in str(signed_out)
    assert "No such file." in str(broken)


@pytest.mark.parametrize(
    "account", [{"apiProvider": "bedrock"}, {"subscriptionType": "max"}, {"tokenSource": "CLAUDE_CODE_OAUTH_TOKEN"}]
)
async def test_every_way_to_sign_in_to_claude_will_do(account: dict[str, Any], world: World, tmp_path: Path) -> None:
    world.account = account
    world.scripts.append(lambda client, sent: client.push(assistant(TextBlock("done")), result(sent)))

    ended = await (await ClaudeIntelligence().start(request(tmp_path))).result()

    assert ended.text == "done"


@pytest.mark.skipif(os.name != "nt", reason="Claude Code runs Bash itself elsewhere")
async def test_claude_gets_powershell_on_windows_without_git_bash(
    world: World, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(setup, "git_bash", lambda: None)

    options = setup.claude_options(request(tmp_path))

    assert options.tools == ["PowerShell" if tool == "Bash" else tool for tool in setup.TOOLS]
    assert options.env["CLAUDE_CODE_USE_POWERSHELL_TOOL"] == "1"
