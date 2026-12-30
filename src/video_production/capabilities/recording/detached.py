"""A recording that goes on without whoever started it, and how any other process stops it: by files in the video's cache."""

from pathlib import Path
import time

from video_production.schemas import VideoProductionError
from video_production.shared.files import read_atomically, write_atomically
from video_production.shared.store import cache_directory

# Long enough for one that only looks whether it is held to let go of it.
HOLD_SECONDS = 1
LOOK_SECONDS = 0.1


class Detached:
    """The detached recording of the video in `directory`, which has one at a time."""

    def __init__(self, directory: Path) -> None:
        # Deferred so a command that needs no lock does not pay filelock's asyncio import.
        from filelock import FileLock

        cache = cache_directory(directory)
        self._video = directory.name
        self._report = cache / "detached.json"
        self._stop = cache / "detached.stop"
        self._run = cache / "detached.run"
        # Held by what records for as long as it runs. The system lets go of it however that ends.
        self._lock = FileLock(cache / "detached.lock")

    def hold(self, run: str = "") -> None:
        """Be the one that records, until this process ends, for the agent of `run` when one asked for it."""
        from filelock import Timeout

        try:
            self._lock.acquire(timeout=HOLD_SECONDS)
        except Timeout:
            raise VideoProductionError(
                f"{self._video} is being recorded already. End that with `video-production stop-recording --video "
                f"{self._video}` first.",
                "already-recording",
            ) from None
        self._stop.unlink(missing_ok=True)
        write_atomically(self._run, run)
        self.say("{}")

    def say(self, report: str) -> None:
        """Leave `report` for whoever stops it."""
        write_atomically(self._report, report)

    def is_told_to_stop(self) -> bool:
        return self._stop.exists()

    def stop(self) -> str:
        """Tell what records to stop, unless it has ended, and return its last report once it has. It is given once."""
        if self._is_held():
            self._stop.touch()
        while self._is_held():
            time.sleep(LOOK_SECONDS)
        try:
            report = read_atomically(self._report)
        except FileNotFoundError:
            raise VideoProductionError(
                f"There is no recording of {self._video} to stop. Only one that `video-production record --detach` "
                "started can be stopped from here, and once.",
                "no-recording",
            ) from None
        self._report.unlink(missing_ok=True)
        return report

    def end_for(self, run: str) -> None:
        """Tell what still records for the agent of `run` to stop. Its files are saved without anyone waiting for them."""
        if self._is_held() and read_atomically(self._run) == run:
            self._stop.touch()

    def _is_held(self) -> bool:
        from filelock import Timeout

        try:
            with self._lock.acquire(timeout=0):
                return False
        except Timeout:
            return True
