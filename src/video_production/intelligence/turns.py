"""An agent's run as every agent provider has it: turns one after another in one session, until nothing follows, with
messages to the agent on the way."""

from abc import ABC, abstractmethod
import asyncio
from collections import deque
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager
from datetime import datetime
from typing import Any, Self

from video_production.intelligence.events import EventLog
from video_production.intelligence.schemas import AgentEvent, AgentEventKind, AgentMessage, AgentRequest, AgentResult
from video_production.schemas import VideoProductionError

# How long a stopping run waits for the agent to end its turn, and then for the last that is said of it.
DRAIN_SECONDS = 30


class TurnsRun(ABC):
    """One agent in a runtime of its own, driven in a background task from construction until its last turn ends."""

    def __init__(self, request: AgentRequest) -> None:
        self._request = request
        self._log = EventLog()
        self._session_id: str | None = request.session
        # What the agent said last.
        self._text = ""
        # Not while it is asked what follows, when there is no turn to interrupt.
        self._in_turn = False
        # Once nothing follows, when no message reaches the agent any more.
        self._is_over = False
        # The messages that came while there was no turn to take them in, each for a turn of its own.
        self._left: deque[AgentMessage] = deque()
        self._came = asyncio.Event()
        # Held while a message goes out, so each does whole and in the order they came.
        self._sending = asyncio.Lock()
        self._halting = False
        self._began = asyncio.Event()
        self._stopping = asyncio.Event()
        self._unavailable: VideoProductionError | None = None
        self._task = asyncio.create_task(self._drive())

    @abstractmethod
    def _runtime(self) -> AbstractAsyncContextManager[object]:
        """The agent provider's runtime while it is open, in the session that is asked for. Entering raises
        VideoProductionError when it is not signed in, or does not have that session."""

    @abstractmethod
    async def _send(self, message: AgentMessage) -> None:
        """Begin a turn with the message."""

    @abstractmethod
    async def _add(self, message: AgentMessage) -> bool:
        """Have the turn in flight take the message in, and return whether it does. It does not once it is over."""

    @abstractmethod
    async def _read_turn(self) -> str | None:
        """Report what the agent does until its turn is over, and return why the turn failed; None when it did not."""

    @abstractmethod
    async def _interrupt(self) -> None:
        """Have the agent end its turn now, and what it runs in it."""

    @abstractmethod
    def _not_opened(self, error: Exception) -> VideoProductionError:
        """What to do about a runtime that did not open."""

    @classmethod
    async def started(cls, request: AgentRequest) -> Self:
        """The run once its agent is at work. Raises VideoProductionError when its runtime cannot be used."""
        run = cls(request)
        try:
            await run._began.wait()
        except asyncio.CancelledError:
            await run.cancel()
            raise
        if run._unavailable is not None:
            raise run._unavailable
        return run

    @property
    def session_id(self) -> str | None:
        return self._session_id

    def events(self) -> AsyncIterator[AgentEvent]:
        return self._log.replay()

    async def steer(self, message: AgentMessage) -> None:
        async with self._sending:
            if self._is_over or self._task.done():
                raise VideoProductionError("The agent is done, so the message did not reach it.", "not-running")
            if self._in_turn and await self._add(message):
                return
            self._left.append(message)
            self._came.set()

    async def cancel(self) -> None:
        self._stopping.set()
        await asyncio.wait([self._task])

    async def result(self) -> AgentResult:
        return await asyncio.shield(self._task)

    async def _drive(self) -> AgentResult:
        result: AgentResult | None = None
        try:
            # Opened and closed in this one task, as the SDKs need it, and closing ends what the turns started.
            async with self._runtime():
                result = await self._run()
        except Exception as error:
            if result is None:
                self._unavailable = error if isinstance(error, VideoProductionError) else self._not_opened(error)
                result = AgentResult(error=str(self._unavailable))
        finally:
            self._began.set()
        self._emit("terminal", result.error or result.text, result.model_dump(mode="json"))
        return result

    async def _run(self) -> AgentResult:
        stopping = asyncio.create_task(self._stopping.wait())
        working: asyncio.Task[str | None] | None = None
        try:
            await self._begin(self._request.message)
            self._began.set()
            working = asyncio.create_task(self._turns())
            await asyncio.wait([working, stopping], return_when=asyncio.FIRST_COMPLETED)
            if self._stopping.is_set():
                await self._halt(working)
                return AgentResult(text=self._text, cancelled=True, session_id=self._session_id)
            return AgentResult(text=self._text, error=working.result(), session_id=self._session_id)
        except Exception as error:  # an SDK or runtime failure is the caller's data, not a crash
            return AgentResult(text=self._text, error=f"{type(error).__name__}: {error}", session_id=self._session_id)
        finally:
            stopping.cancel()
            if working is not None and not working.done():
                working.cancel()

    async def _turns(self) -> str | None:
        """Go through the turns until nothing follows, and return why the last one failed; None when it did not."""
        while True:
            failure = await self._read_turn()
            self._in_turn = False
            following = None if failure is not None or self._halting else await self._next()
            if following is None:
                self._is_over = True
                return failure
            await self._begin(following)

    async def _next(self) -> AgentMessage | None:
        """What the next turn begins with: a message that came meanwhile, or else what follows; None for nothing."""
        # One that is on its way finds no turn to take it in, and is left here.
        async with self._sending:
            if not self._left and self._request.follow_up is None:
                self._is_over = True
                return None
        if self._left:
            return self._taken()
        assert self._request.follow_up is not None
        following = asyncio.ensure_future(self._request.follow_up())
        came = asyncio.create_task(self._came.wait())
        try:
            await asyncio.wait([following, came], return_when=asyncio.FIRST_COMPLETED)
            if not self._left:
                message = following.result()
                self._is_over = message is None
                return message
        finally:
            for task in (following, came):
                task.cancel()
            await asyncio.gather(following, came, return_exceptions=True)
        return self._taken()

    def _taken(self) -> AgentMessage:
        message = self._left.popleft()
        if not self._left:
            self._came.clear()
        return message

    async def _begin(self, message: AgentMessage) -> None:
        async with self._sending:
            await self._send(message)
            self._in_turn = True

    async def _halt(self, working: asyncio.Task[str | None]) -> None:
        """End what is going on, and wait until it has: the turn in flight is interrupted, and what follows is
        cancelled."""
        self._halting = True
        ending: list[asyncio.Task[Any]] = [working]
        if self._in_turn:
            ending.append(asyncio.create_task(self._interrupt()))
            # Not for the interrupt to be answered. What ends a program in a terminal ends the runtime as well, so it is
            # often gone by then, which is no failure either.
            await asyncio.wait([working], timeout=DRAIN_SECONDS)
        for task in ending:
            task.cancel()
        await asyncio.gather(*ending, return_exceptions=True)

    def _emit(self, kind: AgentEventKind, text: str, data: dict[str, Any], time: datetime | None = None) -> None:
        event = AgentEvent(kind=kind, text=text, data=data)
        if time is not None:
            event.time = time
        self._log.emit(event)
