"""An export that goes on while the person does something else in the app."""

from collections.abc import Callable
import threading

from video_production.schemas import AppExport, ExportedVideo, VideoProductionError

# How long the app waits for one that was cancelled to be gone. Its hidden browser takes a second or two to close.
CANCEL_SECONDS = 15


class _CancelledError(Exception):
    """Ends the export from in it."""


class Export:
    """A video that is exported by `export`, which is given what to call with how much is done."""

    def __init__(self, video: str, export: Callable[[Callable[[float], None]], ExportedVideo]) -> None:
        self.video = video
        self._export = export
        self._done = 0.0
        self._exported: ExportedVideo | None = None
        self._failure: VideoProductionError | None = None
        self._is_cancelled = False
        # Set once it is known to be possible, or is over.
        self._has_begun = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def begin(self) -> None:
        """Start it, and return once it is known to be possible. Raises why it is not."""
        self._thread.start()
        self._has_begun.wait()
        if self._failure is not None:
            raise self._failure

    def state(self) -> AppExport:
        return AppExport(
            video=self.video,
            done=self._done,
            exported=self._exported,
            problem=None if self._failure is None else str(self._failure),
        )

    def is_going(self) -> bool:
        return self._thread.is_alive()

    def cancel(self) -> None:
        """End it, unless it is over, and return once nothing is left of it."""
        self._is_cancelled = True
        self._thread.join(CANCEL_SECONDS)

    def _follow(self, done: float) -> None:
        if self._is_cancelled:
            raise _CancelledError
        self._done = done
        self._has_begun.set()

    def _run(self) -> None:
        try:
            self._exported = self._export(self._follow)
        except _CancelledError:
            pass
        except VideoProductionError as error:
            self._failure = error
        except Exception as error:  # nobody else is told
            self._failure = VideoProductionError(f"The video could not be exported. {error}", "export-failed")
        finally:
            self._has_begun.set()
