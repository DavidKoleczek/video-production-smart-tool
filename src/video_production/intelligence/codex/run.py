"""Agents run through the Codex SDK: each one's turns and events."""

from collections.abc import AsyncGenerator
import contextlib
from typing import Any

from openai_codex import (
    AsyncCodex,
    AsyncThread,
    AsyncTurnHandle,
    Input,
    InvalidRequestError,
    LocalImageInput,
    TextInput,
)
from openai_codex.models import Notification
from openai_codex.types import TurnCompletedNotification, TurnStatus

from video_production.intelligence.codex import items
from video_production.intelligence.codex.connections import account_sign_in, not_signed_in, unavailable
from video_production.intelligence.codex.setup import codex_config, give_skills, thread_options, turn_options
from video_production.intelligence.interface import no_such_session
from video_production.intelligence.schemas import AgentMessage, AgentRequest
from video_production.intelligence.turns import TurnsRun
from video_production.schemas import VideoProductionError


class CodexRun(TurnsRun):
    """One agent in its own Codex runtime."""

    def __init__(self, request: AgentRequest) -> None:
        super().__init__(request)
        self._thread: AsyncThread | None = None
        self._turn: AsyncTurnHandle | None = None
        self._total_tokens: int | None = None

    @contextlib.asynccontextmanager
    async def _runtime(self) -> AsyncGenerator[None]:
        async with AsyncCodex(codex_config(self._request)) as codex:
            if account_sign_in(await codex.account()) is None:
                raise not_signed_in()
            await give_skills(codex, self._request.skill_directories)
            self._thread = await self._opened(codex)
            self._session_id = self._thread.id
            yield

    async def _opened(self, codex: AsyncCodex) -> AsyncThread:
        """The session to go on in, or a new one."""
        session, options = self._request.session, thread_options(self._request)
        if session is None:
            return await codex.thread_start(**options)
        try:
            return await codex.thread_resume(session, **options)
        except InvalidRequestError:
            raise no_such_session(session) from None

    async def _send(self, message: AgentMessage) -> None:
        if self._thread is None:
            raise RuntimeError("Codex was sent a message before it was open.")
        self._turn = await self._thread.turn(_input(message), **turn_options(self._request))

    async def _add(self, message: AgentMessage) -> bool:
        if self._turn is None:
            return False
        try:
            await self._turn.steer(_input(message))
        except InvalidRequestError:
            # The turn ended as the message went out.
            return False
        return True

    async def _read_turn(self) -> str | None:
        if self._turn is None:
            raise RuntimeError("Codex was read from before a turn began.")
        completed: TurnCompletedNotification | None = None
        async for notification in self._turn.stream():
            if isinstance(notification.payload, TurnCompletedNotification):
                completed = notification.payload
            self._note(notification)
        if completed is None:
            raise RuntimeError("Codex ended the turn without saying how.")
        turn = completed.turn
        if turn.status == TurnStatus.completed:
            return None
        return turn.error.message if turn.error is not None else f"The turn ended {turn.status.value}."

    async def _interrupt(self) -> None:
        if self._turn is not None:
            await self._turn.interrupt()

    def _not_opened(self, error: Exception) -> VideoProductionError:
        return unavailable(error)

    def _note(self, notification: Notification) -> None:
        method = notification.method
        data = items.as_data(notification)
        if method == "thread/tokenUsage/updated":
            self._note_usage(data)
            return
        item = data.get("item")
        if not isinstance(item, dict):
            return
        kind = item.get("type")
        time = items.time_of(data)
        if method == "item/started" and kind == "reasoning":
            self._emit("reasoning_started", "", {"reasoning_id": item.get("id")}, time)
        elif method == "item/started" and kind in items.TOOL_ITEMS:
            name, arguments = items.tool_name(item), items.tool_input(item)
            self._emit(
                "tool_call",
                items.described(item),
                {"tool_call_id": item.get("id"), "tool_name": name, "arguments": arguments, **items.called(item)},
                time,
            )
        elif method != "item/completed":
            return
        elif kind == "agentMessage":
            text = str(item.get("text") or "")
            if text:
                self._text = text
                self._emit("message", text, {}, time)
        elif kind == "reasoning":
            summary = "\n\n".join(part for part in item.get("summary") or [] if isinstance(part, str)).strip()
            self._emit("reasoning", summary, {"reasoning_id": item.get("id")}, time)
        elif kind in items.TOOL_ITEMS:
            output = items.tool_output(item)
            failed = items.has_failed(item)
            outcome: dict[str, Any] = {
                "tool_call_id": item.get("id"),
                "tool_name": items.tool_name(item),
                "success": not failed,
                "result": output,
                **items.called(item),
            }
            if failed:
                outcome["error"] = items.why_failed(item, output)
            self._emit("tool_result", output or outcome.get("error", ""), outcome, time)

    def _note_usage(self, data: dict[str, Any]) -> None:
        usage = data.get("tokenUsage")
        if not isinstance(usage, dict):
            return
        total, last = usage.get("total") or {}, usage.get("last") or {}
        # Codex repeats the count for one model call, and only the session's total moves when a new call is counted.
        if total.get("totalTokens") == self._total_tokens:
            return
        self._total_tokens = total.get("totalTokens")
        self._emit(
            "usage",
            "",
            {
                "input_tokens": last.get("inputTokens"),
                "cached_input_tokens": last.get("cachedInputTokens"),
                "output_tokens": last.get("outputTokens"),
            },
        )


def _input(message: AgentMessage) -> Input:
    return [TextInput(message.text), *(LocalImageInput(str(picture)) for picture in message.pictures)]


class CodexIntelligence:
    """Runs agents through a Codex runtime on this machine, with the user's Codex sign-in and configuration."""

    async def start(self, request: AgentRequest) -> CodexRun:
        return await CodexRun.started(request)
