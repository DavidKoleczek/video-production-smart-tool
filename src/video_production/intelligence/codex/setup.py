"""How the Codex SDK is set up for an agent: the configuration its runtime starts with, the skills it gets, and the options
of its thread and its turns."""

from pathlib import Path
from typing import Any

from openai_codex import ApprovalMode, AsyncCodex, CodexConfig, Sandbox
from openai_codex.generated.v2_all import SkillsExtraRootsSetResponse
from openai_codex.types import ReasoningEffort, ReasoningSummary

from video_production.intelligence.interface import agent_environment
from video_production.intelligence.schemas import AgentRequest

TELEMETRY_OFF = ("analytics.enabled=false", 'otel.metrics_exporter="none"', "feedback.enabled=false")
THREAD_CONFIG: dict[str, Any] = {
    # Without it the runtime leaves reasoning summaries out, and they are what the activity shows of reasoning.
    "model_reasoning_summary": "detailed",
    # Nobody answers a question while a run works, so its agent is not offered the tool for asking one. Codex only
    # takes it in Plan mode, but still lists it in the Default mode runs use.
    "tools.experimental_request_user_input.enabled": False,
}
SUMMARY = ReasoningSummary.model_validate("detailed")
SKILL_ROOTS_METHOD = "skills/extraRoots/set"


def codex_config(request: AgentRequest) -> CodexConfig:
    """The configuration one run's Codex runtime starts with. Its commands inherit the runtime's environment."""
    return CodexConfig(config_overrides=TELEMETRY_OFF, env=agent_environment(request) or None)


def thread_options(request: AgentRequest) -> dict[str, Any]:
    """What the run's thread is started with."""
    cwd = str(request.workspace.resolve())
    return {
        "cwd": cwd,
        "model": request.model,
        # The shell and file tools are not sandboxed to the workspace, since what the agent runs, such as a hidden
        # browser, writes elsewhere; the caller's prompt bounds the agent. Nothing asks for approval.
        "sandbox": Sandbox.full_access,
        "approval_mode": ApprovalMode.deny_all,
        # Otherwise a thread in an untrusted project records it as trusted in ~/.codex/config.toml.
        "config": {**THREAD_CONFIG, "projects": {cwd: {"trust_level": "trusted"}}},
    }


def turn_options(request: AgentRequest) -> dict[str, Any]:
    """What each of the run's turns begins with, beside its message."""
    return {"effort": ReasoningEffort(request.reasoning_effort), "summary": SUMMARY}


async def give_skills(codex: AsyncCodex, directories: list[Path]) -> None:
    """Have the runtime offer the skills in `directories` beside the user's own.

    Codex takes them only for a whole runtime, which each run has one of, so nothing is written into the workspace. The
    SDK has no method for it, so it goes through the client the SDK keeps.
    """
    if directories:
        await codex._client.request(
            SKILL_ROOTS_METHOD,
            {"extraRoots": [str(path.resolve()) for path in directories]},
            response_model=SkillsExtraRootsSetResponse,
        )
