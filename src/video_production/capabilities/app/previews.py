"""The camera and the microphone the person picked, which are on before they are recorded, for as long as a page shows
them."""

from collections.abc import Callable
import threading
import time
from typing import Protocol

from video_production.schemas import VideoProductionError

# How long one stays on once no page asks for it, as when the page was closed.
UNSEEN_SECONDS = 3


class Device(Protocol):
    """A camera or a microphone that is on."""

    id: str

    def close(self) -> None: ...


class Preview[On: Device]:
    """At most one camera, or one microphone, that is on without being recorded."""

    def __init__(self, turn_on: Callable[[str], On], is_recording: Callable[[], bool]) -> None:
        self._turn_on = turn_on
        self._is_recording = is_recording
        self._on: On | None = None
        self._asked = 0.0
        self._lock = threading.Lock()

    def read[Read](self, wanted: str | None, read: Callable[[On], Read]) -> Read | None:
        """What `read` gives of the one with the id `wanted`. That is on from when this is first asked until that is not
        done for a while, or it is asked of another or of none. None while anything is recorded."""
        with self._lock:
            # A camera that is recorded cannot be turned on again.
            if self._is_recording():
                return None
            if self._on is not None and self._on.id != wanted:
                self._close()
            if wanted is None:
                return None
            self._asked = time.monotonic()
            if self._on is None:
                self._on = self._turn_on(wanted)
                threading.Thread(target=self._close_unseen, args=(self._on,), daemon=True).start()
            try:
                return read(self._on)
            except VideoProductionError:
                # The next time it is asked for, it may work.
                self._close()
                raise

    def take(self, wanted: str | None) -> On | None:
        """Give away the one that is on, if it is the one with the id `wanted`. Any other goes off."""
        with self._lock:
            if self._on is not None and self._on.id != wanted:
                self._close()
            taken, self._on = self._on, None
            return taken

    def _close(self) -> None:
        if self._on is not None:
            self._on.close()
            self._on = None

    def _close_unseen(self, on: On) -> None:
        while self._on is on:
            time.sleep(UNSEEN_SECONDS / 10)
            with self._lock:
                if self._on is on and time.monotonic() - self._asked > UNSEEN_SECONDS:
                    self._close()
