"""A camera as the recorder has it: in a pipeline of its own, so it can be on, and seen, before anything is recorded, and
stays on however often a recording has to be started."""

from collections.abc import Callable
from typing import Any

from video_production.capabilities.recording.pipelines import let_go, quoted

# What a camera is asked for, the first of these it has: as large as it goes while it still moves smoothly.
CAPS = "video/x-raw,framerate=[24/1,60/1]; video/x-raw"
SEEN_FPS = 15
SEEN_SIZE = (320, 180)


class Camera:
    """A camera that is on until it is closed. With `see`, that gets what it shows as a small JPEG, again and again until
    it is recorded."""

    def __init__(self, gst: Any, clock: Any, device: str, see: Callable[[bytes], None] | None = None) -> None:
        self._gst = gst
        self._see = see
        self._to: tuple[Any, Any] | None = None
        # When the newest picture came, and the one before it, in the clock's time.
        self._came: int | None = None
        self.taken = 0
        """When the newest picture that was handed on was taken, in the clock's time."""
        made = (
            f"{_source(device)} ! capsfilter caps={quoted(CAPS)} ! tee name=both ! queue ! fakesink name=end sync=false"
        )
        if see is not None:
            width, height = SEEN_SIZE
            made += (
                " both. ! queue leaky=downstream max-size-buffers=1 ! valve name=seen "
                f"! videorate drop-only=true max-rate={SEEN_FPS} ! videoscale ! videoconvert "
                f"! video/x-raw,width=[1,{width}],height=[1,{height}],pixel-aspect-ratio=1/1 "
                "! jpegenc ! fakesink name=small sync=false"
            )
        self._pipeline = gst.parse_launch(made)
        self._pipeline.use_clock(clock)
        self._listen("end", self._hand_on)
        if see is not None:
            self._listen("small", self._show)
        self._pipeline.set_state(gst.State.PLAYING)

    def hand_to(self, pipeline: Any, source: Any) -> None:
        """Have the pictures go to `source`, an appsrc in `pipeline`, from now on, and no longer be seen."""
        if self._see is not None:
            self._pipeline.get_by_name("seen").set_property("drop", True)
        self._to = (pipeline, source)

    def failure(self) -> str | None:
        """What ended it, since this was last asked."""
        message = self._pipeline.get_bus().pop_filtered(self._gst.MessageType.ERROR)
        return None if message is None else message.parse_error()[0].message

    def close(self) -> None:
        self._to = None
        let_go(self._gst, self._pipeline)

    def _listen(self, sink: str, came: Callable[[Any, Any], Any]) -> None:
        pad = self._pipeline.get_by_name(sink).get_static_pad("sink")
        pad.add_probe(self._gst.PadProbeType.BUFFER, came)

    def _show(self, _: Any, info: Any) -> Any:
        buffer = info.get_buffer()
        if self._to is None and self._see is not None:
            self._see(buffer.extract_dup(0, buffer.get_size()))
        return self._gst.PadProbeReturn.DROP

    def _hand_on(self, pad: Any, info: Any) -> Any:
        """Give each picture the time the one before it came, which is about when it was taken: a camera's driver knows
        a picture is whole once the next one starts. It has the time it came at first."""
        gst = self._gst
        taken, self._came = self._came, info.get_buffer().pts + self._pipeline.get_base_time()
        # A pipeline has no time of its own until it starts.
        if taken is None or self._to is None or not 0 < self._to[0].get_base_time() <= taken:
            return gst.PadProbeReturn.DROP
        pipeline, source = self._to
        if source.get_property("caps") is None:
            source.set_property("caps", pad.get_current_caps())
        with info.writable_object() as buffer:
            buffer.pts, buffer.duration = taken - pipeline.get_base_time(), self._came - taken
        source.emit("push-buffer", info.get_buffer())
        self.taken = taken
        return gst.PadProbeReturn.DROP


def _source(device: str) -> str:
    return f"mfvideosrc device-path={quoted(device)}"
