"""How the Claude Agent SDK is set up for an agent: the options its Claude Code process starts with, and the skills in
them."""

import os
from pathlib import Path
import shutil
import sys
from typing import Any

from claude_agent_sdk import ClaudeAgentOptions

from video_production.core.skill import DISTRIBUTION
from video_production.intelligence.interface import agent_environment
from video_production.intelligence.schemas import AgentRequest
from video_production.shared.config import local_directory
from video_production.shared.files import written_once

# Not the one for asking the user a question, since nobody answers while a run works. Skill is what offers the user's
# skills. The MCP servers in their settings come on top, and without ToolSearch each tool of those would be loaded in full
# from the start.
TOOLS = ["Read", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "Edit", "Write", "Skill", "ToolSearch"]
# Claude Code runs Bash through Git Bash on Windows, and runs commands through this one in its place without it.
POWERSHELL_TOOL = "PowerShell"
# Where Claude Code looks for Git Bash, in its order, before it looks beside the git on PATH.
GIT_BASH_INSTALLS = (Path("C:/Program Files/Git/bin/bash.exe"), Path("C:/Program Files (x86)/Git/bin/bash.exe"))
GIT_BASH_NAMES = ("bash.exe", "sh.exe", "bash", "sh")
# Claude Code otherwise reports usage, errors, and other nonessential traffic to Anthropic.
TELEMETRY_OFF = {
    "DISABLE_TELEMETRY": "1",
    "DISABLE_ERROR_REPORTING": "1",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
}
# Exporting a long video takes minutes, and Claude Code stops a command after two of them otherwise.
COMMAND_TIMEOUT = {"BASH_DEFAULT_TIMEOUT_MS": "600000"}
# A picture the agent looks at comes back as one line of base64, well past the SDK's 1 MB default for a line.
MAX_MESSAGE_BYTES = 64 * 1024 * 1024
# Every source Claude Code loads by default, which setting skills would narrow to the user's and the project's.
SETTING_SOURCES: list[Any] = ["user", "project", "local"]


def claude_options(request: AgentRequest) -> ClaudeAgentOptions:
    """The options one run's Claude Code process starts with."""
    effort = request.reasoning_effort
    if effort in ("ultra", "persistent"):
        raise ValueError(f"Claude models do not take the reasoning effort {effort!r}.")
    tools = list(TOOLS)
    environment = {**COMMAND_TIMEOUT, **agent_environment(request), **TELEMETRY_OFF}
    if sys.platform == "win32" and git_bash() is None:
        # Through the SDK, Claude Code offers PowerShell only once it is both named and switched on.
        tools = [POWERSHELL_TOOL if tool == "Bash" else tool for tool in tools]
        environment["CLAUDE_CODE_USE_POWERSHELL_TOOL"] = "1"
    options = ClaudeAgentOptions(
        cwd=request.workspace.resolve(),
        resume=request.session,
        model=request.model,
        tools=tools,
        # The shell is not sandboxed to the workspace; the caller's prompt bounds the agent. Nobody is there to approve
        # what it does, so Claude Code refuses what it judges risky.
        permission_mode="auto",
        effort=effort,
        # The models leave their reasoning out unless asked; its summary is what the events show of it.
        thinking={"type": "adaptive", "display": "summarized"},
        max_buffer_size=MAX_MESSAGE_BYTES,
        env=environment,
    )
    if request.skill_directories:
        options.plugins = [{"type": "local", "path": str(skills_plugin(request.skill_directories))}]
        options.skills = "all"
        options.setting_sources = SETTING_SOURCES
    return options


def skills_plugin(directories: list[Path]) -> Path:
    """A plugin with a copy of every skill in `directories`, since Claude Code loads the skills of a run only from
    plugins. It shows them as `video-production:<name>`, after the plugin's folder."""
    files = {
        f"{DISTRIBUTION}/skills/{path.relative_to(directory).as_posix()}": path.read_bytes()
        for directory in directories
        for skill in directory.glob("*/SKILL.md")
        for path in skill.parent.rglob("*")
        if path.is_file()
    }
    return written_once(local_directory() / "agent", files) / DISTRIBUTION


def git_bash() -> Path | None:
    """The Git Bash Claude Code runs Bash with on Windows, found as it finds it, or None when it would find none."""
    named = os.environ.get("CLAUDE_CODE_GIT_BASH_PATH")
    if named and Path(named).name.lower() in GIT_BASH_NAMES and Path(named).exists():
        return Path(named)
    for install in GIT_BASH_INSTALLS:
        if install.exists():
            return install
    git = shutil.which("git")
    if git is not None and (beside := Path(git).parents[1] / "bin" / "bash.exe").exists():
        return beside
    return None
