"""The page in a hidden browser that draws a video a frame at a time, with the code that draws it in the app: what it is
told, and how it is heard."""

from collections.abc import Callable
from contextlib import AbstractContextManager
import json
import time
from typing import Any
from urllib.parse import quote

from video_production.schemas import Asset, Canvas, Component, VideoDocument, VideoProductionError, WebPage
from video_production.shared.devtools import DevTools

# Beside the stage.
PAGE = "export.html"
READY_SECONDS = 20
BINDING = "exported"

# Where the stage is served, and the page that draws, until the block ends.
OpenPage = Callable[[], AbstractContextManager[tuple[str, WebPage]]]


def to_draw(
    document: VideoDocument, components: list[Component], assets: list[Asset], width: int, height: int, code: str
) -> dict[str, Any]:
    """What the page is told of a video whatever it draws of it, `width` by `height`. `code` names this drawing, so no
    component comes from what the browser kept of an earlier one."""
    return {
        "document": document.model_dump(mode="json", by_alias=True),
        "sequence": document.main,
        "components": [each.model_dump(mode="json", by_alias=True) for each in components],
        "code": code,
        "modified": {each.path: each.modified for each in assets},
        "media": {
            each.path: {"hasAudio": each.has_audio, "duration": each.duration, "sizeBytes": each.size_bytes}
            for each in assets
        },
        "width": width,
        "height": height,
    }


def video_url(stage: str, video: str) -> str:
    """Where the stage served at `stage` has what the video is made of."""
    return f"{stage}/videos/{quote(video, safe='')}"


class DrawingPage:
    """The page, once it is open. `failed` makes what it raises of what went wrong."""

    def __init__(self, page: WebPage, failed: Callable[[str], VideoProductionError]) -> None:
        self._failed = failed
        self._browser = DevTools(page.browser, failed)
        self._tab = self._browser.attach(page.tab)

    def close(self) -> None:
        """Let go of the browser, so whatever waits for it returns promptly."""
        self._browser.close()

    def ask(self, function: str, asked: dict[str, Any], canvas: Canvas, width: int) -> None:
        """Have the page start on `function` of its own with what is `asked`, for a picture `width` wide."""
        browser, tab = self._browser, self._tab
        browser.call("Runtime.enable", tab)
        browser.call("Inspector.enable", tab)
        browser.call("Runtime.addBinding", tab, name=BINDING)
        # As on a screen on which the canvas is as large as the picture, so what goes by that is as sharp.
        browser.call(
            "Emulation.setDeviceMetricsOverride",
            tab,
            width=canvas.width,
            height=canvas.height,
            deviceScaleFactor=width / canvas.width,
            mobile=False,
        )
        until = time.monotonic() + READY_SECONDS
        while not browser.evaluate(tab, f"typeof {function} === 'function'"):
            if time.monotonic() > until:
                raise self._failed("Its page did not open.")
            time.sleep(0.05)
        browser.evaluate(tab, f"{function}({json.dumps(asked)})")

    def said(self, seconds: float) -> dict[str, Any] | None:
        """The next thing it says, or None when it says nothing for so long."""
        until = time.monotonic() + seconds
        while (event := self._browser.event(until)) is not None:
            if event["method"] == "Inspector.targetCrashed":
                raise self._failed("The page crashed, as when the computer is out of memory.")
            if event["method"] == "Runtime.bindingCalled":
                return json.loads(event["params"]["payload"])
        if not self._browser.is_open:
            raise self._failed("The hidden browser was closed.")
        return None
