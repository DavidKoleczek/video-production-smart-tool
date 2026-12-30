"""What an intelligence implementation is asked to do, what it reports while it works, and what it answers with."""

from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal, NamedTuple

from pydantic import BaseModel, Field

from video_production.schemas import ReasoningEffort

AgentEventKind = Literal["message", "reasoning_started", "reasoning", "tool_call", "tool_result", "usage", "terminal"]


# The pictures an agent can be shown with a message, by what their files end in.
PICTURE_TYPES = {
    ".gif": "image/gif",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


class AgentMessage(NamedTuple):
    """What an agent is told in one go, with the pictures it is shown with it, each of a type in `PICTURE_TYPES`."""

    text: str
    pictures: tuple[Path, ...] = ()


class AgentRequest(BaseModel):
    """One agent run: what it is told, a model, and the workspace it works in."""

    message: AgentMessage
    session: str | None = Field(
        default=None,
        description="The session of an earlier run to go on in, as its result named it; a new one when None",
    )
    model: str
    reasoning_effort: ReasoningEffort
    workspace: Path = Field(description="Where the agent works, reading, writing, and running things as the caller can")
    skill_directories: list[Path] = Field(
        default_factory=list,
        description="Folders of Agent Skills that the agent gets beside the user's own, each skill a folder with a SKILL.md",
    )
    path_directories: list[Path] = Field(
        default_factory=list,
        description="Directories put first on the PATH of the agent's own processes, so it runs what they hold by name",
    )
    environment: dict[str, str] = Field(
        default_factory=dict, description="Variables that the agent's own processes get over those of this one"
    )
    follow_up: Callable[[], Awaitable[AgentMessage | None]] | None = Field(
        default=None,
        exclude=True,
        description="Asked each time the agent says it is done. A message it gives goes on in the same session, and None "
        "lets the run end. It is cancelled when the run is, or when a message is sent to the agent meanwhile",
    )


class AgentEvent(BaseModel):
    """One thing the agent did, in the same shape for every agent provider; `terminal` comes last, once.

    `reasoning` ends the reasoning that `reasoning_started` began, and its text is the agent's own summary of it, empty
    when it gave none.
    """

    time: datetime = Field(default_factory=lambda: datetime.now(UTC))
    kind: AgentEventKind
    text: str = ""
    data: dict[str, Any] = Field(default_factory=dict)


class AgentResult(BaseModel):
    """The run's outcome; in-flight agent failures set `error` instead of raising."""

    text: str = Field(default="", description="The agent's final message")
    error: str | None = None
    cancelled: bool = Field(default=False, description="Whether the run ended because it was cancelled")
    session_id: str | None = Field(default=None, description="The agent provider's own name for the run's session")
