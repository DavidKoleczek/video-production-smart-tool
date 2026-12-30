"""The contract every model-backed capability runs through, so the implementation is swappable."""

from collections.abc import AsyncIterator
from importlib.util import find_spec
import os
from typing import Protocol

from video_production.core.skill import DISTRIBUTION, repository_url
from video_production.intelligence.schemas import AgentEvent, AgentMessage, AgentRequest, AgentResult
from video_production.schemas import (
    INTELLIGENCE_MODELS,
    AgentProvider,
    IntelligenceModel,
    ReasoningEffort,
    VideoProductionError,
)

# The import each agent provider's SDK answers to; its extra is named after the agent provider.
SDK_MODULES: dict[AgentProvider, str] = {"codex": "openai_codex", "claude": "claude_agent_sdk"}


class AgentRun(Protocol):
    """One running agent: what it does as it happens, a way to talk to it and to stop it, and how it ended."""

    @property
    def session_id(self) -> str | None:
        """The agent provider's own name for the session, which a later run can go on in, once there is one; None
        before."""
        ...

    def events(self) -> AsyncIterator[AgentEvent]:
        """Every event from the start, then live ones until the run ends with `terminal`."""
        ...

    async def steer(self, message: AgentMessage) -> None:
        """Send the agent a message while it works, which it takes in as soon as it can. Raises VideoProductionError with
        reason `not-running` once it is done."""
        ...

    async def cancel(self) -> None:
        """Stop the run at once, and everything it started. A later run can still go on in its session."""
        ...

    async def result(self) -> AgentResult:
        """Wait for the run to end."""
        ...


class Intelligence(Protocol):
    """Runs agents against models; the library depends on this contract, never on an SDK."""

    async def start(self, request: AgentRequest) -> AgentRun:
        """Start one agent and return once it runs; failures after that end the run with `AgentResult.error`.

        Raises VideoProductionError naming what to configure when the run cannot start, such as when the agent provider is
        not signed in, and with reason `no-such-session` when the session to go on in is not on this computer.
        """
        ...


def installed(agent_provider: AgentProvider) -> bool:
    """Whether the agent provider's SDK is importable, without importing it."""
    return find_spec(SDK_MODULES[agent_provider]) is not None


def signed_in_with(agent_provider: AgentProvider) -> str:
    """How the agent provider is signed in, in words for a person. Its runtime is started and asked, which takes a second
    or two. Raises VideoProductionError naming what to do when it is not installed, not signed in, or did not start."""
    if not installed(agent_provider):
        raise not_installed(agent_provider)
    match agent_provider:
        case "codex":
            from video_production.intelligence.codex import connections

            return connections.signed_in_with()
        case "claude":
            from video_production.intelligence.claude import connections

            return connections.signed_in_with()


def installed_models() -> list[IntelligenceModel]:
    """The models whose agent provider is installed."""
    return [model for model in INTELLIGENCE_MODELS if installed(model.agent_provider)]


def select_intelligence(
    intelligence: Intelligence | None, model: str | None, reasoning_effort: str | None
) -> tuple[Intelligence, IntelligenceModel, ReasoningEffort]:
    """The intelligence a capability runs through, the model it asks for, and the reasoning effort.

    With no `model` it is the first one listed whose agent provider is installed. An injected `intelligence` runs any of
    them.
    """
    chosen = _model(model) if model is not None else _first(intelligence is not None)
    effort = chosen.default_reasoning_effort if reasoning_effort is None else _effort(reasoning_effort, chosen)
    return intelligence or _shipped(chosen.agent_provider), chosen, effort


def agent_environment(request: AgentRequest) -> dict[str, str]:
    """The variables the agent's processes get over this process's: the request's, and PATH with its directories
    first."""
    environment = dict(request.environment)
    if request.path_directories:
        directories = [str(directory) for directory in request.path_directories]
        inherited = os.environ.get("PATH")
        environment["PATH"] = os.pathsep.join([*directories, inherited] if inherited else directories)
    return environment


def no_such_session(session: str) -> VideoProductionError:
    return VideoProductionError(
        f"The session {session} is not on this computer any more. Start a new one.", "no-such-session"
    )


def _model(id: str) -> IntelligenceModel:
    found = next((each for each in INTELLIGENCE_MODELS if each.id == id), None)
    if found is None:
        known = ", ".join(each.id for each in INTELLIGENCE_MODELS)
        raise VideoProductionError(f"There is no model {id!r} to pick (--model). Use one of: {known}.", "bad-arguments")
    return found


def _first(is_any: bool) -> IntelligenceModel:
    found = next((each for each in INTELLIGENCE_MODELS if is_any or installed(each.agent_provider)), None)
    if found is None:
        raise not_installed()
    return found


def _effort(named: str, model: IntelligenceModel) -> ReasoningEffort:
    for effort in model.reasoning_efforts:
        if effort == named:
            return effort
    raise VideoProductionError(
        f"{model.label} does not take the reasoning effort {named!r} (--reasoning-effort). Use one of: "
        f"{', '.join(model.reasoning_efforts)}.",
        "bad-arguments",
    )


def _shipped(agent_provider: AgentProvider) -> Intelligence:
    if not installed(agent_provider):
        raise not_installed(agent_provider)
    match agent_provider:
        case "codex":
            from video_production.intelligence.codex.run import CodexIntelligence

            return CodexIntelligence()
        case "claude":
            from video_production.intelligence.claude.run import ClaudeIntelligence

            return ClaudeIntelligence()


def not_installed(extra: str = "all") -> VideoProductionError:
    url = repository_url()
    source = f'"{DISTRIBUTION}[{extra}] @ git+{url}"' if url else f'"{DISTRIBUTION}[{extra}]"'
    return VideoProductionError(
        f"This runs an agent, and none is installed. Install {DISTRIBUTION} with one: `uv tool install {source}`, or "
        f"`uv add {source}` in a project that uses the library.",
        "not-installed",
    )
