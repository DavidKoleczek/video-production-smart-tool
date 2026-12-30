"""An agent's run: its work done by this process, or that of another process followed through the files it writes."""

import asyncio
from collections.abc import AsyncIterator, Callable, Coroutine, Generator
import contextlib
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
import signal
from types import FrameType
from typing import Any, Protocol

from video_production.schemas import (
    Reference,
    RunEvent,
    RunEventKind,
    RunRecord,
    RunResult,
    RunStatus,
    RunUsage,
    VideoProductionError,
)
from video_production.shared.runs.store import (
    CANCEL,
    PROCESS_LOG,
    add_event,
    load_runs,
    read_events,
    run_folder,
    save_run,
)

# How often a run looks for what another process left for it, and one that follows it for what it did.
POLL_SECONDS = 0.5

# Every signal that ends the process stops a run first, so nothing it started outlives it. SIGHUP is the console closing
# on Linux and macOS, and SIGBREAK is Windows' Ctrl+Break and console closing.
STOPPING_SIGNALS = ("SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK")
DONE = "Done."
STOPPED = "Stopped. What the agent changed until then is kept."


# Leaves a message for the agent: its text, what it points at, and the files that come with it.
Steer = Callable[[str, list[Reference], list[Path]], None]


class Run(Protocol):
    """An agent at work on a request: what happens as it happens, a way to talk to it and to stop it, and how it
    ended."""

    run_id: str
    chat: str
    """The id of the chat it is in."""

    def events(self) -> AsyncIterator[RunEvent]:
        """Every event from the start, then live ones until the run ends with `finished` or `failed`."""
        ...

    async def steer(
        self, message: str, references: list[Reference] | None = None, files: list[Path] | None = None
    ) -> None:
        """Send the agent a message while it works. Raises with reason `not-running` once it is done."""
        ...

    async def cancel(self) -> None:
        """Stop the run at once and wait for it to end. What the agent changed until then stays."""
        ...

    async def result(self) -> RunResult:
        """Wait for the run to end."""
        ...


@dataclass(frozen=True)
class RunOutput:
    """Where a run's work sends what its agent does, as it does it."""

    result: RunResult
    """What the run's result is made from, for the work to fill in as it learns it."""
    used: Callable[[RunUsage], None]
    event: Callable[[RunEventKind, str, dict[str, Any]], None]


Work = Callable[[RunOutput], Coroutine[Any, Any, None]]


class InProcessRun:
    """An agent's run in this process. Its record is in `folder` already, and `title` is what its `started` event
    says."""

    def __init__(
        self,
        folder: Path,
        video: str,
        run: RunRecord,
        work: Work,
        steer: Steer,
        timeout_seconds: float | None,
        title: str,
    ) -> None:
        self.run_id = run.id
        self.chat = run.chat or ""
        self.folder = folder
        self._run = run
        self._steer = steer
        self._timeout_seconds = timeout_seconds
        self._result = RunResult(run_id=run.id, video=video, chat=self.chat, status="running")
        self._events: list[RunEvent] = []
        # Replaced on every append, so a reader waits on the one current when it ran out of events.
        self._appended = asyncio.Event()
        data = run.model_dump(mode="json", include={"prompt", "model", "reasoning_effort"})
        self._emit("started", title, {"run_id": run.id, **data})
        self._working = asyncio.create_task(work(RunOutput(self._result, self._used, self._emit)))
        self._task = asyncio.create_task(self._drive())

    async def events(self) -> AsyncIterator[RunEvent]:
        """Every event from the start, then live ones until the run ends with `finished` or `failed`."""
        index = 0
        while True:
            appended = self._appended
            while index < len(self._events):
                event = self._events[index]
                index += 1
                yield event
                if event.kind in ("finished", "failed"):
                    return
            if self._task.done():
                return
            await appended.wait()

    async def steer(
        self, message: str, references: list[Reference] | None = None, files: list[Path] | None = None
    ) -> None:
        """Send the agent a message while it works. Raises with reason `not-running` once it is done."""
        await asyncio.to_thread(self._steer, message, references or [], files or [])

    async def cancel(self) -> None:
        """Stop the run at once and wait for it to end. What the agent changed until then stays."""
        self._working.cancel()
        await asyncio.wait([self._task])

    async def result(self) -> RunResult:
        """Wait for the run to end."""
        return await asyncio.shield(self._task)

    async def _drive(self) -> RunResult:
        watching = asyncio.create_task(self._watch())
        timed_out = False
        try:
            _, pending = await asyncio.wait([self._working], timeout=self._timeout_seconds)
            if pending:
                timed_out = True
                self._working.cancel()
                await asyncio.wait([self._working])
        except asyncio.CancelledError:
            # The caller's loop is ending with the run in it, so the run ends with it.
            self._working.cancel()
            self._end("cancelled", "The process running the request stopped before the request ended.")
            raise
        finally:
            watching.cancel()
            # Set for good, so readers waiting on it see the run end.
            self._appended.set()
        if timed_out:
            self._end(
                "timed-out",
                f"The request did not finish within {self._timeout_seconds:g} seconds and was stopped. Give it more time "
                "with timeout_seconds (--timeout-seconds).",
            )
        elif self._working.cancelled():
            self._end("cancelled", None)
        elif (failure := self._working.exception()) is not None:
            is_named = isinstance(failure, VideoProductionError)
            self._end("failed", str(failure) if is_named else f"{type(failure).__name__}: {failure}")
        else:
            self._end("done", None)
        return self._result

    async def _watch(self) -> None:
        """Stop once another process asks for it."""
        while not (run_folder(self.folder, self.run_id) / CANCEL).exists():
            await asyncio.sleep(POLL_SECONDS)
        self._working.cancel()

    def _end(self, status: RunStatus, error: str | None) -> None:
        result = self._result
        result.status, result.error, result.usage = status, error, self._run.usage
        self._run.status, self._run.error, self._run.finished = status, error, datetime.now(UTC)
        self._run.changed = result.changed
        data = result.model_dump(mode="json")
        try:
            # Before its record says it ended, so whoever reads that finds every event of it.
            if error is None:
                self._emit("finished", STOPPED if status == "cancelled" else DONE, data)
            else:
                self._emit("failed", error, data)
        finally:
            save_run(self.folder, self._run)

    def _used(self, usage: RunUsage) -> None:
        self._run.usage = usage

    def _emit(self, kind: RunEventKind, text: str = "", data: dict[str, Any] | None = None) -> None:
        event = RunEvent(kind=kind, text=text, data=data or {})
        add_event(self.folder, self.run_id, event)
        self._events.append(event)
        self._appended.set()
        self._appended = asyncio.Event()


class DetachedRun:
    """An agent's run in a process of its own, followed through the files that process writes."""

    def __init__(self, folder: Path, video: str, run_id: str, steer: Steer) -> None:
        self.run_id = run_id
        self._folder = folder
        self._video = video
        self._steer = steer
        self.chat = self._record().chat or ""

    async def events(self) -> AsyncIterator[RunEvent]:
        """Every event from the start, then each as the run's process writes it, until the run ends."""
        offset = 0
        while True:
            # Looked at before reading, so every event of a run seen to have ended is read.
            is_over = (await asyncio.to_thread(self._record)).status != "running"
            events, offset = await asyncio.to_thread(read_events, self._folder, self.run_id, offset)
            for event in events:
                yield event
                if event.kind in ("finished", "failed"):
                    return
            if is_over:
                return
            await asyncio.sleep(POLL_SECONDS)

    async def steer(
        self, message: str, references: list[Reference] | None = None, files: list[Path] | None = None
    ) -> None:
        """Send the agent a message while it works. Raises with reason `not-running` once it is done."""
        await asyncio.to_thread(self._steer, message, references or [], files or [])

    async def cancel(self) -> None:
        """Stop the run at once and wait for it to end. What the agent changed until then stays."""
        (run_folder(self._folder, self.run_id) / CANCEL).touch()
        await self.result()

    async def result(self) -> RunResult:
        """Wait for the run to end."""
        async for event in self.events():
            if event.kind in ("finished", "failed"):
                return RunResult.model_validate(event.data)
        run = self._record()
        log = run_folder(self._folder, self.run_id) / PROCESS_LOG
        return RunResult(
            run_id=self.run_id,
            video=self._video,
            chat=self.chat,
            status="failed",
            usage=run.usage,
            error=f"{run.error} What it printed is in {log}.",
        )

    def _record(self) -> RunRecord:
        return next(run for run in load_runs(self._folder) if run.id == self.run_id)


@contextlib.contextmanager
def stopped_by_signals(run: Run) -> Generator[None]:
    """Stop the run on every signal that ends the process."""
    loop = asyncio.get_running_loop()
    stopping: set[asyncio.Task[None]] = set()

    def stop() -> None:
        task = asyncio.ensure_future(run.cancel())
        stopping.add(task)
        task.add_done_callback(stopping.discard)

    def handler(signum: int, frame: FrameType | None) -> None:
        loop.call_soon_threadsafe(stop)

    previous: dict[signal.Signals, Any] = {}
    for name in STOPPING_SIGNALS:
        number = getattr(signal, name, None)
        if isinstance(number, signal.Signals):
            previous[number] = signal.signal(number, handler)
    try:
        yield
    finally:
        for number, original in previous.items():
            signal.signal(number, original)
