"""One app: what it shows, and the server it is open on."""

from collections.abc import Callable, Generator
import contextlib
from pathlib import Path
import threading
import time
from urllib.parse import quote

from video_production.capabilities.app import windows_app
from video_production.capabilities.app.server import App, serve_app, serve_stage
from video_production.capabilities.app.showing import Showing
from video_production.shared.store import video_directory


class AppServer:
    """The app, served in a browser page once it is open."""

    def __init__(self, showing: Showing) -> None:
        self.showing = showing
        self._lock = threading.Lock()
        self._app: App | None = None

    @property
    def workspace(self) -> Path | None:
        """The workspace the app shows; None until one is picked."""
        return self.showing.workspace

    def open(self, port: int | None = None) -> App:
        """Serve the app, unless it already is, and return it, taking the hotkey and keeping its workspace as opened
        last."""
        with self._lock:
            if self._app is None:
                self._app = serve_app(self.showing, port)
            app = self._app
        self.showing.hotkey.start()
        self.showing.record()
        return app

    @contextlib.contextmanager
    def stage(self) -> Generator[str]:
        """Serve only what draws a video, during the block, and return where that is."""
        stage = serve_stage(self.showing)
        try:
            yield stage.url
        finally:
            stage.stop()

    def video_url(self, video: str) -> str:
        """Where to open the app, once it is served, on one of the workspace's videos."""
        directory = video_directory(video, self.showing.for_call(None))
        return f"{self.open().url}/#/{quote(directory.name, safe='')}"

    def wait(self, tell: Callable[[str], None]) -> None:
        """Return once whoever started this process has the app end, which only the Windows app does. `tell` prints a line
        for it."""
        if self.showing.windows_app is None:
            while True:
                time.sleep(1)
        windows_app.follow(windows_app.take_commands(), self.showing.doing, self.showing.stop_from_outside, tell)

    def close(self) -> None:
        """Let go of the hotkey, save the recording that is going on, cancel the export that is, turn off the camera and the
        microphone, disconnect every page, and stop serving."""
        with self._lock:
            app, self._app = self._app, None
        # First, since letting go of the hotkey waits for what a press of it does, and that may be making the files of a
        # recording smaller, which this ends.
        self.showing.end_recording()
        self.showing.hotkey.close()
        # A press may have started another meanwhile.
        self.showing.end_recording()
        self.showing.end_export()
        self.showing.camera.take(None)
        self.showing.microphone.take(None)
        if app is not None:
            app.stop()
