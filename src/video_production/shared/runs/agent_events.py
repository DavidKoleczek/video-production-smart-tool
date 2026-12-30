"""How a run reports what its agent does: the progress it shows, what its log keeps, and the usage it adds up."""

from typing import Any

from video_production.intelligence.schemas import AgentEvent
from video_production.schemas import RunUsage

# How much of a tool call a run's progress shows; its event's data has more of it.
SHOWN_CALL_CHARACTERS = 200
# How much of each text of a tool call the log keeps, since whoever follows a run reads all of its log. Most are under
# 5,000, and an agent can print a whole file.
KEPT_CHARACTERS = 10_000
LEFT_OUT = "\n... {count:,} characters left out ...\n"


def shown(event: AgentEvent) -> str:
    """What a run's progress shows of an agent event: what it said, and the tools it called."""
    match event.kind:
        case "message":
            return event.text
        case "tool_call":
            line = f"> {' '.join(event.text.split())}"
            return line if len(line) <= SHOWN_CALL_CHARACTERS else line[: SHOWN_CALL_CHARACTERS - 3] + "..."
    return ""


def kept(event: AgentEvent) -> dict[str, Any]:
    """What a run's log keeps of an agent event: all of what the agent said, and the start and end of each long text it
    called a tool with or got back. The agent provider's session has them whole."""
    data = event.model_dump(mode="json")
    if event.kind == "tool_result":
        # Its text only says again what its data has.
        data["text"] = ""
    return _cut(data) if event.kind in ("tool_call", "tool_result") else data


def _cut(value: Any) -> Any:
    match value:
        case str() if len(value) > KEPT_CHARACTERS:
            # The end too, since a command prints its error last.
            half = KEPT_CHARACTERS // 2
            return value[:half] + LEFT_OUT.format(count=len(value) - 2 * half) + value[-half:]
        case dict():
            return {key: _cut(each) for key, each in value.items()}
        case list():
            return [_cut(each) for each in value]
    return value


def added(usage: RunUsage, data: dict[str, Any]) -> RunUsage:
    """The run's usage with one more model call's added."""
    return RunUsage(**{name: count + (data.get(name) or 0) for name, count in usage})
