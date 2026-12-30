"""Messages for an agent while it works, from any process: each is in the chat, and its id is left in the run's folder.

The process running the agent looks for new ones as it looks for a stop, and gives each to the agent.
"""

from collections.abc import Callable
from pathlib import Path

from video_production.schemas import VideoProductionError
from video_production.shared.files import locked

STEER = "steer"
CLOSED = "closed"


def leave(run_folder: Path, keep: Callable[[], str]) -> None:
    """Leave a message for the agent, which `keep` puts in the chat and returns the id of. Raises, without keeping it, when
    the run is ending and nobody would read it."""
    path = run_folder / STEER
    with locked(path):
        if is_closed(run_folder):
            raise VideoProductionError(
                "The agent of this chat is done, so the message was not sent. Send it with produce_video "
                "(produce-video), which goes on in the same chat.",
                "not-running",
            )
        id = keep()
        with path.open("a", encoding="utf-8") as left:
            left.write(f"{id}\n")


def waiting(run_folder: Path) -> bool:
    """Whether there are messages that nobody took yet."""
    return (run_folder / STEER).is_file()


def take(run_folder: Path) -> list[str]:
    """The ids of the messages left since the last time, oldest first."""
    path = run_folder / STEER
    if not waiting(run_folder):
        return []
    with locked(path):
        left = path.read_text(encoding="utf-8").split()
        path.unlink()
    return left


def close(run_folder: Path) -> bool:
    """Have no more messages left, unless there are some that nobody took; returns whether none will come."""
    with locked(run_folder / STEER):
        if waiting(run_folder):
            return False
        (run_folder / CLOSED).touch()
    return True


def is_closed(run_folder: Path) -> bool:
    return (run_folder / CLOSED).exists()
