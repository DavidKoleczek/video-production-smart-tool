"""What the tool does once the agent says it is done: check the video, and export it, which finds what only shows as it
is drawn. No model has a part in it."""

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from pathlib import Path
import threading

from video_production.capabilities.produce_video.agent_setup import prompting
from video_production.schemas import (
    ExportedVideo,
    Problem,
    Video,
    VideoPictures,
    VideoProblemsError,
    VideoProductionError,
)
from video_production.shared.documents import length_of
from video_production.shared.plans import is_of_plan
from video_production.shared.runs.runs import RunOutput
from video_production.shared.store import DOCUMENT

CHECKING = "Checking the video."
EXPORTING = "Checking the video and exporting it."
# What an export can fail for that has nothing to do with the video, such as a browser that was closed, is over by then.
EXPORT_ATTEMPTS = 2


@dataclass(frozen=True)
class Drawing:
    """What draws the video that is checked. It is there on a computer that can."""

    export: Callable[[str, Callable[[float], None]], ExportedVideo]
    view: Callable[[], VideoPictures]


@dataclass(frozen=True)
class ToCheck:
    """The video, once the agent changed it."""

    read: Callable[[], Video]
    # What it is exported as.
    latest: Callable[[Video], str]
    # None when nothing that is drawn or heard changed, as when only the plan did.
    drawing: Drawing | None


@dataclass
class Checked:
    """What the check came to."""

    problems: list[Problem] = field(default_factory=list)
    export: Path | None = None
    export_problem: str | None = None


class _StoppedError(Exception):
    """Ends an export from in it."""


class Checking:
    """What follows each time the agent says it is done. What it finds is sent to the agent once a run, so the two never
    go around in circles, and what is there after that is left for the person."""

    def __init__(self, changed: Callable[[], ToCheck | None], exports: bool, output: RunOutput) -> None:
        self.checked = Checked()
        """What the last check came to."""
        self._changed = changed
        self._exports = exports
        self._output = output
        self._is_sent = False

    async def __call__(self) -> str | None:
        """Check, and return what the agent is told of it; None for nothing."""
        self.checked = Checked()
        video = await asyncio.to_thread(self._changed)
        if video is None:
            return None
        is_exported = self._exports and video.drawing is not None
        self._output.event("checking", EXPORTING if is_exported else CHECKING, {"exports": is_exported})
        stopped = threading.Event()
        try:
            self.checked = await asyncio.to_thread(self._check, video, stopped)
        except asyncio.CancelledError:
            # The thread goes on until it asks.
            stopped.set()
            raise
        found = self.checked.problems
        said = [f"- {problem.where}: {problem.message}" for problem in found]
        self._output.event(
            "checked",
            "\n".join(["The check found:", *said]) if found else "Nothing is wrong with it.",
            {"problems": [problem.model_dump(mode="json") for problem in found]},
        )
        if not found or self._is_sent:
            return None
        self._is_sent = True
        return prompting.checked(found)

    def _check(self, video: ToCheck, stopped: threading.Event) -> Checked:
        try:
            read = video.read()
        except VideoProductionError as error:
            return Checked(problems=[Problem(where=DOCUMENT, message=str(error))])
        is_empty = length_of(read.document.sequences.get(read.document.main)) == 0
        if is_empty or video.drawing is None:
            return Checked(problems=read.problems)
        # One in the plan does not show in the picture, so it is drawn all the same once the agent had its turn at that.
        if any(not (self._is_sent and is_of_plan(each)) for each in read.problems):
            return Checked(problems=read.problems)
        if not self._exports:
            return Checked(problems=video.drawing.view().problems)
        exported = self._exported(video.drawing, video.latest(read), stopped)
        return replace(exported, problems=[*read.problems, *exported.problems])

    def _exported(self, drawing: Drawing, latest: str, stopped: threading.Event) -> Checked:
        def on_progress(done: float) -> None:
            if stopped.is_set():
                raise _StoppedError

        attempt = 0
        while True:
            attempt += 1
            try:
                return Checked(export=drawing.export(latest, on_progress).file)
            except _StoppedError:
                return Checked()
            except VideoProblemsError as error:
                return Checked(problems=error.problems)
            except VideoProductionError as error:
                if error.reason != "export-failed":
                    # Nothing the agent can do about it, such as that the last one is open in another program.
                    return Checked(export_problem=str(error))
                if attempt == EXPORT_ATTEMPTS:
                    return Checked(problems=[Problem(where="export", message=str(error))])
