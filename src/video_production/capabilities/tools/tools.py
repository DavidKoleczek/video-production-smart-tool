"""The programs of others that the tool downloads and runs, for an agent to do what is to be recorded."""

from collections.abc import Callable, Generator
import contextlib
import json
import os
import platform
import re
import secrets
import subprocess
import sys
import threading
import time
from typing import Any

from video_production.capabilities.tools.agent_browser import UNCAPPED_OPTIONS, AgentBrowser
from video_production.capabilities.tools.cua_driver import CuaDriver
from video_production.capabilities.tools.tool import Tool
from video_production.capabilities.tools.vhs import Vhs
from video_production.schemas import InstalledTool, ToolName, ToolRun, VideoProductionError, WebPage
from video_production.shared.ffmpeg import NO_WINDOW
from video_production.shared.processes import alive

# Several started at once can each find the folder they share locked by another for a moment.
OPEN_ATTEMPTS = 3
OPEN_AGAIN_SECONDS = 0.5
# The session of a hidden page, which has the id of the process that opened it.
PAGE_SESSION = re.compile(r"page-(\d+)-[0-9a-f]+")
TOOLS: dict[ToolName, Tool] = {tool.name: tool for tool in (AgentBrowser(), CuaDriver(), Vhs())}
_install_lock = threading.Lock()


def setup_tools(
    tools: list[ToolName] | None = None, on_download: Callable[[ToolName], None] | None = None
) -> list[InstalledTool]:
    """Download the tools named, or all, unless they are there."""
    if tools is None and not runs_here():
        return []
    return [_installed(name, on_download) for name in tools or TOOLS]


def run_tool(
    tool: ToolName,
    arguments: list[str],
    capture: bool = False,
    on_download: Callable[[ToolName], None] | None = None,
    environment: dict[str, str] | None = None,
) -> ToolRun:
    """Run a tool with `arguments` as they are, and `environment` on top of the one it has."""
    chosen = _named(tool)
    refused = chosen.refused(arguments)
    if refused is not None:
        raise VideoProductionError(
            f"{tool} is not run with {refused} here: {chosen.why_refused}. Leave it out.", "refused"
        )
    _installed(tool, on_download)
    chosen.prepare(arguments)
    whole = chosen.environment() | (environment or {})
    if not capture:
        return ToolRun(exit_code=subprocess.call(chosen.command(arguments), env=whole))
    with subprocess.Popen(
        chosen.command(arguments),
        env=whole,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        # With the rest, in the order it was printed.
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        errors="replace",
        creationflags=NO_WINDOW,
    ) as process:
        try:
            while True:
                # In turns, since Windows does not interrupt one wait without end.
                with contextlib.suppress(subprocess.TimeoutExpired):
                    printed, _ = process.communicate(timeout=1)
                    return ToolRun(exit_code=process.returncode, output=printed)
        except BaseException:
            process.kill()
            raise


def open_page(session: str) -> WebPage:
    """The page that `session` of agent-browser is on."""
    # Asked for first, since anything else would start a session that is not there.
    if session in _asked(["session", "list"]).get("sessions", []):
        page = _session_page(session)
        if page is not None:
            return page
    raise VideoProductionError(
        f"agent-browser has no session {session!r} with a page (--web). Open what is to be recorded first: "
        f"`video-production agent-browser --session {session} open <address>`.",
        "no-such-page",
    )


def _session_page(session: str, environment: dict[str, str] | None = None) -> WebPage | None:
    there = ["--session", session]
    address = run_tool("agent-browser", [*there, "get", "cdp-url"], capture=True, environment=environment)
    if address.exit_code != 0:
        return None
    [tab] = [each for each in _asked([*there, "tab", "list"], environment=environment)["tabs"] if each["active"]]
    return WebPage(browser=(address.output or "").split()[-1], tab=tab["targetId"])


@contextlib.contextmanager
def hidden_page(address: str, on_download: Callable[[ToolName], None] | None = None) -> Generator[WebPage]:
    """A page of its own at `address`, in a hidden browser that is closed after the block."""
    close_abandoned_pages()
    session = f"page-{os.getpid()}-{secrets.token_hex(4)}"
    there = ["--session", session]
    environment: dict[str, str] = {"AGENT_BROWSER_ARGS": ",".join(UNCAPPED_OPTIONS)}
    for attempt in range(OPEN_ATTEMPTS):
        time.sleep(attempt * OPEN_AGAIN_SECONDS)
        opened = run_tool(
            "agent-browser", [*there, "open", address], capture=True, on_download=on_download, environment=environment
        )
        if opened.exit_code == 0:
            break
    try:
        if opened.exit_code != 0:
            raise VideoProductionError(
                f"The hidden browser did not start. Check that Chrome or Edge opens. It said: {opened.output}",
                "tool-failed",
            )
        page = _session_page(session, environment=environment)
        if page is None:
            raise VideoProductionError(
                f"The hidden browser did not answer with a page. It said: {opened.output}", "tool-failed"
            )
        yield page
    finally:
        run_tool("agent-browser", [*there, "close"], capture=True, environment=environment)


def close_abandoned_pages() -> None:
    """Close the hidden pages whose process was ended before it could, as when an agent is stopped while it looks at a
    video. They would otherwise stay open for an hour."""
    if not runs_here() or not TOOLS["agent-browser"].is_installed():
        return
    # Nobody waits for them to be gone, so one that does not close is no failure of what goes on.
    with contextlib.suppress(VideoProductionError):
        for session in _asked(["session", "list"])["sessions"]:
            opened = PAGE_SESSION.fullmatch(session)
            if opened is not None and not alive(int(opened[1])):
                run_tool("agent-browser", ["--session", session, "close"], capture=True)


def _asked(arguments: list[str], environment: dict[str, str] | None = None) -> dict[str, Any]:
    """What agent-browser answers."""
    said = run_tool("agent-browser", [*arguments, "--json"], capture=True, environment=environment).output or ""
    try:
        return json.loads(said)["data"]
    except (ValueError, KeyError, TypeError):
        raise VideoProductionError(f"agent-browser did not say what is open. It said: {said}", "tool-failed") from None


def _installed(name: ToolName, on_download: Callable[[ToolName], None] | None) -> InstalledTool:
    tool = _named(name)
    if not runs_here():
        raise VideoProductionError(
            f"{name} runs only on Windows with an Intel or AMD processor so far.", "cannot-run-here"
        )
    with _install_lock:
        if not tool.is_installed():
            if on_download is not None:
                on_download(name)
            tool.install()
            if not tool.is_installed():
                raise VideoProductionError(
                    f"{tool.folder} has no {tool.program}, as when an antivirus program removed it. Delete the folder, and "
                    "try again.",
                    "tool-failed",
                )
    return InstalledTool(name=name, version=tool.version, folder=str(tool.folder))


def _named(name: ToolName) -> Tool:
    if name not in TOOLS:
        raise VideoProductionError(f"There is no tool named {name!r}. The tools: {', '.join(TOOLS)}.", "no-such-tool")
    return TOOLS[name]


def runs_here() -> bool:
    """Whether this computer can run the tools, which are only for Windows so far."""
    return sys.platform == "win32" and platform.machine() == "AMD64"
