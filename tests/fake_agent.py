"""An agent of the tests' own, whose turns are functions."""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path

from video_production.intelligence.schemas import AgentEvent, AgentMessage, AgentRequest, AgentResult
from video_production.schemas import VideoDocument, VideoProductionError

type Turn = Callable[[str], Awaitable[str]]


class AgentAtWork:
    session_id = "session"

    def __init__(self, agent: "Agent", request: AgentRequest) -> None:
        self._agent = agent
        self._request = request
        self._said = ""
        self._stopped = asyncio.Event()

    async def events(self) -> AsyncIterator[AgentEvent]:
        message: AgentMessage | None = self._request.message
        while message is not None:
            self._agent.told.append(message.text)
            self._agent.pictures.append(message.pictures)
            self._said = await self._agent.turns.pop(0)(message.text)
            yield AgentEvent(kind="message", text=self._said)
            yield AgentEvent(kind="usage", data={"input_tokens": 10, "output_tokens": 2})
            assert self._request.follow_up is not None
            message = await self._request.follow_up()
        yield AgentEvent(kind="terminal")

    async def steer(self, message: AgentMessage) -> None:
        self._agent.steered.append(message.text)

    async def cancel(self) -> None: ...

    async def result(self) -> AgentResult:
        return AgentResult(text=self._said, error=self._agent.error, session_id=self.session_id)


class Agent:
    """An agent whose turns are functions: each is given what the agent is told, and returns what it says last. It does not
    have the sessions that are `lost`."""

    def __init__(self, turns: list[Turn], error: str | None = None) -> None:
        self.turns = turns
        self.error = error
        self.told: list[str] = []
        self.pictures: list[tuple[Path, ...]] = []
        self.steered: list[str] = []
        self.sessions: list[str | None] = []
        self.lost: set[str] = set()
        self.request: AgentRequest | None = None

    async def start(self, request: AgentRequest) -> AgentAtWork:
        if request.session in self.lost:
            raise VideoProductionError("It is gone.", "no-such-session")
        self.sessions.append(request.session)
        self.request = request
        return AgentAtWork(self, request)


def says(
    text: str, workspace: Path, edit: Callable[[VideoDocument], object] | None = None, video: str = "city-tour"
) -> Turn:
    """A turn in which the agent makes a change to the file itself, as with its own tools, and then says `text`."""

    async def turn(told: str) -> str:
        if edit is not None:
            path = workspace / ".video-production" / video / "video.json"
            document = VideoDocument.model_validate_json(path.read_text(encoding="utf-8"))
            edit(document)
            path.write_text(document.model_dump_json(by_alias=True), encoding="utf-8")
        return text

    return turn
