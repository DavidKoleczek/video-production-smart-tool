"""Messages to an agent while it works: each is in the chat, and goes to the agent as soon as it is left for it."""

import asyncio
from collections.abc import Callable
from pathlib import Path

from video_production.intelligence.interface import AgentRun
from video_production.intelligence.schemas import AgentMessage
from video_production.schemas import VideoProductionError
from video_production.shared.runs import steering
from video_production.shared.runs.runs import POLL_SECONDS, RunOutput

TOO_LATE = "The agent was done by then."


class Talking:
    """The messages left in `folder`, that of a run. `read` has what the agent is told of each, by its id."""

    def __init__(self, folder: Path, read: Callable[[str], AgentMessage], output: RunOutput) -> None:
        self._folder = folder
        self._read = read
        self._output = output
        # Held while messages are on their way, so the run does not end over them.
        self._sending = asyncio.Lock()

    async def deliver(self, agent: AgentRun) -> None:
        """Give the agent each message as it comes, until this is cancelled."""
        while True:
            async with self._sending:
                for id in steering.take(self._folder):
                    error: str | None = None
                    try:
                        await agent.steer(await asyncio.to_thread(self._read, id))
                    except VideoProductionError as failure:
                        error = str(failure)
                    self._say(id, error)
            await asyncio.sleep(POLL_SECONDS)

    async def last(self) -> AgentMessage | None:
        """What came as the agent got done, for it to go on with; None when there is nothing, and nothing comes any
        more."""
        async with self._sending:
            if steering.close(self._folder):
                return None
            messages = []
            for id in steering.take(self._folder):
                messages.append(await asyncio.to_thread(self._read, id))
                self._say(id, None)
            pictures = tuple(picture for message in messages for picture in message.pictures)
            return AgentMessage("\n\n".join(message.text for message in messages), pictures)

    def end(self) -> None:
        """Say of the messages that nobody took that they were too late, and have no more left."""
        while not steering.close(self._folder):
            for id in steering.take(self._folder):
                self._say(id, TOO_LATE)

    def _say(self, id: str, error: str | None) -> None:
        self._output.event("steered", "" if error is None else error, {"message": id, "error": error})
