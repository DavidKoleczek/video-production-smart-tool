"""What Claude Code reports of a turn: its calls to tools, and the tokens they took, read into what the events say of
them."""

import json
from pathlib import Path
from typing import Any

from claude_agent_sdk import ResultMessage, SystemMessage

from video_production.intelligence.claude.setup import POWERSHELL_TOOL
from video_production.intelligence.events import said_lines

SHELLS = ("Bash", POWERSHELL_TOOL)
PICTURES = (".gif", ".jpeg", ".jpg", ".png", ".webp")
# How Claude Code names an MCP server's tool to the agent: this, the server's name, two underscores, and the tool's.
MCP_TOOL_PREFIX = "mcp__"


def starts_reasoning(message: SystemMessage) -> bool:
    """Whether the message is the first count of a stretch of reasoning, which Claude Code counts up from nothing."""
    count = message.data.get("estimated_tokens")
    return (
        message.subtype == "thinking_tokens"
        and count is not None
        and count == message.data.get("estimated_tokens_delta")
    )


def called(name: str) -> dict[str, str]:
    """A tool as the events name it: an MCP server's by its own name and the server's, any other as it is."""
    server, separator, tool = name.removeprefix(MCP_TOOL_PREFIX).partition("__")
    return (
        {"tool_name": tool, "server": server} if name.startswith(MCP_TOOL_PREFIX) and separator else {"tool_name": name}
    )


def described(name: str, arguments: dict[str, Any]) -> str:
    """The call as a line for a person who follows the agent."""
    file = Path(str(arguments.get("file_path"))).name
    match name:
        case "Bash" | "PowerShell":
            return str(arguments.get("command", ""))
        case "Edit" | "Write":
            return f"Change {file}"
        case "Read":
            return f"{'Look at' if Path(file).suffix.lower() in PICTURES else 'Read'} {file}"
        case "Glob" | "Grep":
            return f"Search the files for {arguments.get('pattern')}"
        case "WebSearch":
            return f"Search the web for {arguments.get('query')}"
        case "WebFetch":
            return f"Read {arguments.get('url')}"
    return f"{called(name)['tool_name']} {json.dumps(arguments, default=str)}"


def text_of(content: str | list[dict[str, Any]] | None) -> str:
    """What a tool gave back, as text with any images left out."""
    if isinstance(content, str):
        return content
    return "\n".join(part["text"] for part in content or [] if isinstance(part.get("text"), str))


def why_failed(name: str, output: str) -> str:
    """Why the call failed, in the tool's own words where it gave any."""
    lines = said_lines(output)
    if not lines:
        return "The call failed."
    # A command prints its error last, after whatever it printed on the way.
    return lines[-1] if name in SHELLS else lines[0]


def why_ended(result: ResultMessage) -> str:
    """Why a turn that ended in an error did, in Claude Code's own words where it gave any."""
    return "; ".join(result.errors or []) or result.result or f"The turn ended {result.subtype}."


def tokens(usage: dict[str, Any]) -> dict[str, int]:
    """The tokens of a turn, with those of the input that were read from or written to the cache among the input, which
    Anthropic counts apart from it."""
    read, written = usage.get("cache_read_input_tokens") or 0, usage.get("cache_creation_input_tokens") or 0
    return {
        "input_tokens": (usage.get("input_tokens") or 0) + read + written,
        "cached_input_tokens": read,
        "output_tokens": usage.get("output_tokens") or 0,
    }
