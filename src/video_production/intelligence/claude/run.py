"""Agents run through the Claude Agent SDK: each one's turns and events."""

from base64 import b64encode
from collections.abc import AsyncGenerator, AsyncIterator
import contextlib
from pathlib import Path
from typing import Any
import uuid

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeSDKClient,
    ContentBlock,
    Message,
    ResultMessage,
    SystemMessage,
    TextBlock,
    ThinkingBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
    get_session_info,
)

from video_production.intelligence.claude import messages
from video_production.intelligence.claude.connections import account_sign_in, not_signed_in, unavailable
from video_production.intelligence.claude.setup import claude_options
from video_production.intelligence.interface import no_such_session
from video_production.intelligence.schemas import PICTURE_TYPES, AgentMessage, AgentRequest
from video_production.intelligence.turns import TurnsRun
from video_production.schemas import VideoProductionError


class ClaudeRun(TurnsRun):
    """One agent in its own Claude Code process."""

    def __init__(self, request: AgentRequest) -> None:
        super().__init__(request)
        self._client: ClaudeSDKClient | None = None
        self._messages: AsyncIterator[Message] | None = None
        # The id of the message sent last.
        self._sent = ""
        self._tool_names: dict[str, str] = {}

    @contextlib.asynccontextmanager
    async def _runtime(self) -> AsyncGenerator[None]:
        session = self._request.session
        # Claude Code would fail with it in words of its own. It clears sessions by itself after a while.
        if session is not None and get_session_info(session, str(self._request.workspace.resolve())) is None:
            raise no_such_session(session)
        async with ClaudeSDKClient(options=claude_options(self._request)) as client:
            account = (await client.get_server_info() or {}).get("account") or {}
            if account_sign_in(account) is None:
                raise not_signed_in()
            self._client = client
            self._messages = client.receive_messages()
            yield

    async def _send(self, message: AgentMessage) -> None:
        if self._client is None:
            raise RuntimeError("Claude Code was sent a message before it was open.")
        self._sent = str(uuid.uuid4())
        await self._client.query(_one(message, self._sent))

    async def _add(self, message: AgentMessage) -> bool:
        # One that comes too late for the turn begins another, whose result is then the one that is waited for.
        await self._send(message)
        return True

    async def _read_turn(self) -> str | None:
        if self._messages is None:
            raise RuntimeError("Claude Code was read from before it was open.")
        async for message in self._messages:
            self._note(message)
            if isinstance(message, ResultMessage) and self._is_answer(message):
                return messages.why_ended(message) if message.is_error else None
        raise RuntimeError("Claude Code ended the conversation without a result.")

    async def _interrupt(self) -> None:
        if self._client is not None:
            await self._client.interrupt()

    def _not_opened(self, error: Exception) -> VideoProductionError:
        return unavailable(error)

    def _is_answer(self, result: ResultMessage) -> bool:
        """Whether the turn that ended is the one the last message began. Claude Code begins others by itself, such as
        when a command that the agent left running is over."""
        answered = result.user_message_uuids or [result.user_message_uuid]
        return self._halting or result.is_error or self._sent in answered

    def _note(self, message: Message) -> None:
        match message:
            case SystemMessage() as system:
                self._session_id = system.data.get("session_id") or self._session_id
                if messages.starts_reasoning(system):
                    self._emit("reasoning_started", "", {})
            case AssistantMessage(content=content):
                for block in content:
                    self._note_block(block)
            case UserMessage(content=list() as content):
                for block in content:
                    if isinstance(block, ToolResultBlock):
                        self._note_result(block)
            case ResultMessage() as result:
                self._emit("usage", "", messages.tokens(result.usage or {}))

    def _note_block(self, block: ContentBlock) -> None:
        match block:
            case TextBlock(text=text) if text.strip():
                self._text = text
                self._emit("message", text, {})
            case ThinkingBlock(thinking=thinking):
                self._emit("reasoning", thinking.strip(), {})
            case ToolUseBlock(id=id, name=name, input=arguments):
                self._tool_names[id] = name
                data = {"tool_call_id": id, **messages.called(name), "arguments": arguments}
                self._emit("tool_call", messages.described(name, arguments), data)

    def _note_result(self, block: ToolResultBlock) -> None:
        name, output = self._tool_names.get(block.tool_use_id, ""), messages.text_of(block.content)
        outcome: dict[str, Any] = {
            "tool_call_id": block.tool_use_id,
            **messages.called(name),
            "success": not block.is_error,
            "result": output,
        }
        if block.is_error:
            outcome["error"] = messages.why_failed(name, output)
        self._emit("tool_result", output or outcome.get("error", ""), outcome)


class ClaudeIntelligence:
    """Runs agents through the Claude Code runtime the SDK brings, with the user's sign-in and Claude Code settings."""

    async def start(self, request: AgentRequest) -> ClaudeRun:
        return await ClaudeRun.started(request)


async def _one(message: AgentMessage, id: str) -> AsyncIterator[dict[str, Any]]:
    content = [{"type": "text", "text": message.text}, *(_picture(path) for path in message.pictures)]
    yield {"type": "user", "uuid": id, "message": {"role": "user", "content": content}, "parent_tool_use_id": None}


def _picture(path: Path) -> dict[str, Any]:
    data = b64encode(path.read_bytes()).decode("ascii")
    source = {"type": "base64", "media_type": PICTURE_TYPES[path.suffix.lower()], "data": data}
    return {"type": "image", "source": source}
