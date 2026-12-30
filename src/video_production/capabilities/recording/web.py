"""Record a page in a hidden browser, with its sound, while something else operates it. web.js does the most of it, in the
browser, and what it encodes is written to files here."""

from base64 import b64decode
import contextlib
import json
import math
from pathlib import Path
import time
from typing import Any

from video_production.capabilities.recording.landing import Part
from video_production.capabilities.recording.levels import level_of
from video_production.capabilities.recording.pipelines import let_go, quoted
from video_production.schemas import RecordingQuality, VideoProductionError, WebPage
from video_production.shared.devtools import DevTools
from video_production.shared.encoding import MOST_PIXELS, PIXEL_BITS, QUANTIZERS
from video_production.shared.names import SHARED_TAB

SCRIPT = Path(__file__).with_name("web.js")
POINTER = Path(__file__).with_name("pointer.js")
# Where the pointer's script runs, apart from the page's own.
POINTER_WORLD = "video-production-pointer"
# How much larger than the page the video is at most, which is as sharp as Chrome draws a tab that is shared.
SCALE = 2
START_SECONDS = 8
END_SECONDS = 10
# How long it goes on once it is over, for what is still on its way.
TAIL_SECONDS = 0.15
LOOK_SECONDS = 0.02
# What it takes to know the time of the page to a fraction of a millisecond.
ASKED_TIMES = 5
CLOSED = "The page was closed."


class WebTake:
    """A page as it is recorded."""

    def __init__(
        self,
        gst: Any,
        page: WebPage,
        parts: Path,
        quality: RecordingQuality,
        fps: int,
        size: int | None,
        sound: bool,
        pointer: bool,
    ) -> None:
        self._gst = gst
        self._parts = parts
        self._fps = fps
        self._sound = sound
        self._tab_id = page.tab
        self.ended_by: str | None = None
        """What ended it before it was stopped."""
        # When its first picture was, on the clock of `time.perf_counter`, which is that of the browser's pictures.
        self._began: float | None = None
        self._is_done = False
        self._peak: float | None = None
        self._picture: _File | None = None
        self._sound_file: _File | None = None
        # When the first of its sound was, on the clock that pages have, and how far that is ahead of the other one.
        self._heard = 0.0
        self._ahead = 0.0
        self._browser = DevTools(page.browser, _nothing)
        self._tab = self._browser.attach(page.tab)
        self._pointed: list[float] | None = None
        self._helper_id: str | None = None
        self._helper = ""
        self._pointer = pointer
        self._quality: RecordingQuality = quality
        self._width, self._height = self._browser.evaluate(self._tab, "[innerWidth, innerHeight]")
        self._sizes = _sizes(self._width, self._height, size)

    def start(self) -> None:
        """Return once it is being recorded."""
        browser = self._browser
        self._helper, self._helper_id = self._opened_helper()
        if self._pointer:
            browser.call("Page.enable", self._tab)
            browser.call("Runtime.enable", self._tab)
            browser.call("Runtime.addBinding", self._tab, name="pointed", executionContextName=POINTER_WORLD)
            browser.call(
                "Page.addScriptToEvaluateOnNewDocument",
                self._tab,
                source=POINTER.read_text(encoding="utf-8"),
                worldName=POINTER_WORLD,
                runImmediately=True,
            )
        [width, height] = self._sizes[1].values()
        asked = {
            "sizes": self._sizes,
            "shares": self._shares(),
            "fps": self._fps,
            "quantizer": QUANTIZERS[self._quality],
            "bitrate": round(width * height * self._fps * PIXEL_BITS[self._quality]),
            "sound": self._sound,
        }
        title = browser.evaluate(self._tab, f"[document.title, document.title = {json.dumps(SHARED_TAB)}][0]")
        try:
            self._until(lambda: self._is_titled(SHARED_TAB), "The page did not take a title.")
            # A page may only ask for a tab once somebody has clicked in it, which is what `userGesture` says.
            browser.evaluate(self._helper, f"record({json.dumps(asked)})", userGesture=True)
        finally:
            browser.evaluate(
                self._tab,
                f"if (document.title === {json.dumps(SHARED_TAB)}) document.title = {json.dumps(title)}",
            )
        self._until(lambda: self._began is not None, "No picture came of the page.")
        self._ahead = self._asked_ahead()

    def follow(self, seconds: float) -> None:
        """Take in what comes of it for `seconds`."""
        until = time.monotonic() + seconds
        while self._browser.is_open and time.monotonic() < until and not self._is_done:
            event = self._browser.event(until)
            if event is not None:
                self._take_in(event)
        if not self._browser.is_open and self.ended_by is None:
            self.ended_by = CLOSED

    def seconds(self) -> float:
        """How long it has been recorded."""
        return 0 if self._began is None else max(0.0, time.perf_counter() - self._began)

    def level(self) -> float | None:
        """How loud it was at most since this was last asked, as in `RecordingProgress`."""
        peak = self._peak
        if peak is None:
            return None
        self._peak = 0.0
        return level_of(20 * math.log10(peak)) if peak > 0 else 0.0

    def stop(self, seconds: float) -> Part:
        """End it, with everything up to `seconds` into it."""
        self.follow(TAIL_SECONDS)
        # Without the browser or the tab that records, what came of it until then is all there is.
        with contextlib.suppress(VideoProductionError):
            self._browser.evaluate(self._helper, f"stop({round(seconds * self._fps)})")
            self.follow(END_SECONDS)
        written = [each for each in (self._picture, self._sound_file) if each is not None]
        for file in written:
            file.finish()
        self.close()
        if self._picture is None:
            raise _nothing("No picture came of the page.")
        return Part(
            kind="web",
            label="web",
            picture=self._picture.path,
            sound=None if self._sound_file is None else self._sound_file.path,
            sound_starts=(self._began or 0) - (self._heard - self._ahead),
            seconds=seconds,
            ended_by=self.ended_by,
        )

    def close(self) -> None:
        """Leave the browser as it was."""
        # What is gone already needs no cleaning up.
        if self._helper_id is not None:
            with contextlib.suppress(VideoProductionError):
                self._browser.call("Target.closeTarget", targetId=self._helper_id)
        if self._pointer:
            with contextlib.suppress(VideoProductionError):
                self._remove_pointer(self._browser.call("Page.getFrameTree", self._tab)["frameTree"])
        self._browser.close()

    def _opened_helper(self) -> tuple[str, str]:
        """A tab of its own beside the page, attached to, with what records in it."""
        # Only a page from a file or a secure site may ask for a tab.
        page = self._parts / "recorder.html"
        page.write_text("<!doctype html><title>Recorder</title>", encoding="utf-8")
        address = page.resolve().as_uri()
        tab = self._browser.call("Target.createTarget", url=address, background=True)["targetId"]
        self._helper_id = tab
        helper = self._browser.attach(tab)
        ready = "location.protocol === 'file:' && document.readyState === 'complete'"
        self._until(lambda: self._browser.evaluate(helper, ready), "The tab that records did not open.")
        self._browser.call("Runtime.enable", helper)
        self._browser.call("Runtime.addBinding", helper, name="recorded")
        self._browser.evaluate(helper, SCRIPT.read_text(encoding="utf-8"))
        return helper, tab

    def _shares(self) -> list[float]:
        """How much of the tab's width and height the page has. A window is no narrower than 500 pixels, and in Edge it is
        a little higher than the page it was sized for. The other tab fills the same window."""
        window = self._browser.evaluate(self._helper, "[innerWidth, innerHeight]")
        return [page / max(page, whole) for page, whole in zip((self._width, self._height), window, strict=True)]

    def _is_titled(self, title: str) -> bool:
        """Whether the browser has the page under `title`, which it hears of a little later than the page."""
        return self._browser.call("Target.getTargetInfo", targetId=self._tab_id)["targetInfo"]["title"] == title

    def _until(self, is_so: Any, otherwise: str) -> None:
        until = time.monotonic() + START_SECONDS
        while not is_so():
            if self.ended_by is not None or time.monotonic() > until:
                raise _nothing(self.ended_by or otherwise)
            self.follow(LOOK_SECONDS)

    def _take_in(self, event: dict[str, Any]) -> None:
        method, session = event["method"], event.get("sessionId")
        if method == "Target.detachedFromTarget" and event["params"]["sessionId"] in (self._tab, self._helper):
            self.ended_by = self.ended_by or CLOSED
        if session == self._tab:
            self._follow_pointer(method, event["params"])
        if method != "Runtime.bindingCalled" or session != self._helper:
            return
        came = json.loads(event["params"]["payload"])
        match came["kind"]:
            case "began":
                self._began = came["at"]
            case "picture":
                if self._picture is None:
                    kind = "video/x-h264,stream-format=byte-stream,alignment=au"
                    self._picture = _File(self._gst, self._parts / "web-picture.mkv", kind, "h264parse ! ")
                self._picture.write(b64decode(came["data"]), came["frame"] / self._fps)
            case "sound":
                if self._sound_file is None:
                    kind = f"audio/x-raw,format=F32LE,layout=interleaved,channels=2,rate={came['rate']}"
                    self._sound_file = _File(self._gst, self._parts / "web-sound.mkv", kind, "audioconvert ! ")
                    self._heard = came["at"]
                self._sound_file.write(b64decode(came["data"]), max(0.0, came["at"] - self._heard))
                self._peak = max(self._peak or 0.0, came["peak"])
            case "ended":
                self.ended_by = self.ended_by or CLOSED
            case "failed":
                self.ended_by = self.ended_by or came["said"]
                self._is_done = True
            case "done":
                self._is_done = True

    def _asked_ahead(self) -> float:
        """How many seconds the clock that pages have is ahead of that of `time.perf_counter`."""
        apart = []
        for _ in range(ASKED_TIMES):
            before = time.perf_counter()
            page = self._browser.evaluate(self._helper, "(performance.timeOrigin + performance.now()) / 1000")
            after = time.perf_counter()
            apart.append((after - before, page - (before + after) / 2))
        # The one that took the least to ask is the closest.
        return min(apart)[1]

    def _follow_pointer(self, method: str, said: dict[str, Any]) -> None:
        """Have the pointer stay where it is when the tab goes to another page."""
        if method == "Runtime.bindingCalled" and said["name"] == "pointed":
            self._pointed = json.loads(said["payload"])
        if method != "Runtime.executionContextCreated" or self._pointed is None:
            return
        world = said["context"]
        # The first document of a tab has the tab's id.
        if world["name"] == POINTER_WORLD and world["auxData"]["frameId"] == self._tab_id:
            x, y = self._pointed
            # It can be on to the next page by now.
            with contextlib.suppress(VideoProductionError):
                self._browser.call(
                    "Runtime.evaluate", self._tab, contextId=world["id"], expression=f"globalThis.pointAt?.({x}, {y})"
                )

    def _remove_pointer(self, frames: dict[str, Any]) -> None:
        for each in frames.get("childFrames", []):
            self._remove_pointer(each)
        world = self._browser.call(
            "Page.createIsolatedWorld", self._tab, frameId=frames["frame"]["id"], worldName=POINTER_WORLD
        )
        self._browser.call(
            "Runtime.evaluate",
            self._tab,
            contextId=world["executionContextId"],
            expression="globalThis.removePointer?.()",
        )


class _File:
    """A file that pictures or sound are written to as they come, each at its own time."""

    def __init__(self, gst: Any, path: Path, kind: str, through: str) -> None:
        self.path = path
        self._gst = gst
        self._pipeline = gst.parse_launch(
            f'appsrc name=source format=time caps="{kind}" ! {through}matroskamux ! filesink location={quoted(str(path))}'
        )
        self._source = self._pipeline.get_by_name("source")
        self._pipeline.set_state(gst.State.PLAYING)

    def write(self, data: bytes, at: float) -> None:
        buffer = self._gst.Buffer.new_wrapped(data)
        buffer.pts = round(at * self._gst.SECOND)
        self._source.emit("push-buffer", buffer)

    def finish(self) -> None:
        gst = self._gst
        self._source.emit("end-of-stream")
        self._pipeline.get_bus().timed_pop_filtered(
            END_SECONDS * gst.SECOND, gst.MessageType.EOS | gst.MessageType.ERROR
        )
        let_go(gst, self._pipeline)


def _sizes(width: int, height: int, size: int | None) -> list[dict[str, int]]:
    """How large the video of a page is: as sharp as it can be drawn, and no larger than the page itself."""
    most = min(MOST_PIXELS / max(width, height), (size or math.inf) / min(width, height))
    return [
        {"width": round(width * scale) // 2 * 2, "height": round(height * scale) // 2 * 2}
        for scale in (min(SCALE, most), min(1, most))
    ]


def _nothing(said: str) -> VideoProductionError:
    return VideoProductionError(
        f"The page could not be recorded. {said} Close the session, open the page again with `video-production "
        "agent-browser`, and record it again.",
        "recording-failed",
    )
