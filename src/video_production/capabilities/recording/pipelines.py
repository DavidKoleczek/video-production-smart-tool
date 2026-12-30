"""What the parts of the recorder that work with GStreamer share."""

import importlib
import threading
from typing import Any

# A hidden part of GStreamer that does not let go must not keep a process that is done.
CLOSE_SECONDS = 4


def load_gstreamer() -> Any:
    # It comes with the tool only where the tool can record. Its folders have to be known before `gi` is found in them.
    importlib.import_module("gstreamer_libs").setup_python_environment()
    importlib.import_module("gi").require_version("Gst", "1.0")
    gst = importlib.import_module("gi.repository.Gst")
    gst.init(None)
    return gst


def let_go(gst: Any, pipeline: Any) -> None:
    """Have `pipeline` end at once, with what it has open."""
    closing = threading.Thread(target=pipeline.set_state, args=(gst.State.NULL,), daemon=True)
    closing.start()
    closing.join(CLOSE_SECONDS)


def quoted(text: str) -> str:
    """`text` as GStreamer reads it back from the description of a pipeline."""
    escaped = text.replace("\\", r"\\").replace('"', r"\"")
    return f'"{escaped}"'
