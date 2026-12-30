"""What every agent run keeps of its events, so a reader can join at any time and still see them all."""

import asyncio
from collections.abc import AsyncIterator

from video_production.intelligence.schemas import AgentEvent

# What a command draws around an error it prints in a box.
FRAME = " \t\u2500\u2501\u2502\u2503\u250c\u2510\u2514\u2518\u256d\u256e\u256f\u2570"


def said_lines(output: str) -> list[str]:
    """The lines of what a tool gave back that say something."""
    return [said for line in output.splitlines() if (said := line.strip(FRAME))]


class EventLog:
    """An agent run's events in order, replayed to each reader from the start and then live until `terminal`."""

    def __init__(self) -> None:
        self._events: list[AgentEvent] = []
        # Replaced on every append, so a reader waits on the one current when it ran out of events.
        self._appended = asyncio.Event()

    def emit(self, event: AgentEvent) -> None:
        self._events.append(event)
        self._appended.set()
        self._appended = asyncio.Event()

    async def replay(self) -> AsyncIterator[AgentEvent]:
        index = 0
        while True:
            appended = self._appended
            while index < len(self._events):
                event = self._events[index]
                index += 1
                yield event
                if event.kind == "terminal":
                    return
            await appended.wait()
