"""The process a detached run runs in, with an agent that waits for a message."""

import asyncio
from pathlib import Path
import sys

from fake_agent import Agent
import pytest

from video_production.capabilities.produce_video import background
from video_production.intelligence import interface
from video_production.shared.runs.detach import serve


def command() -> list[str]:
    """What runs a detached run with this agent, in place of `produce.BACKGROUND_COMMAND`."""
    return [sys.executable, str(Path(__file__))]


async def _waits(told: str) -> str:
    while not _agent.steered:
        await asyncio.sleep(0.01)
    return f"I was told: {_agent.steered[0]}"


_agent = Agent([_waits])


if __name__ == "__main__":
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(interface, "_shipped", lambda provider: _agent)
        code = serve(background.start)
    raise SystemExit(code)
