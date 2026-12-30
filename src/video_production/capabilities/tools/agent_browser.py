"""agent-browser, which operates web pages: https://github.com/vercel-labs/agent-browser."""

from base64 import b64decode
import os
from pathlib import Path

from video_production.capabilities.tools.downloads import Download
from video_production.capabilities.tools.tool import Tool
from video_production.core.skill import DISTRIBUTION
from video_production.shared.names import SHARED_TAB

VERSION = "0.45.1"
REGISTRY = "https://registry.npmjs.org"
CONFIG = "agent-browser.json"
SETTING = "AGENT_BROWSER_"
# Edge comes with Windows, so there is always one.
BROWSERS = (Path("Google/Chrome/Application/chrome.exe"), Path("Microsoft/Edge/Application/msedge.exe"))
OPTIONS = (
    # Silent for whoever is at the computer, while the page still plays its sound, so it can be recorded.
    "--disable-audio-output",
    f"--auto-select-tab-capture-source-by-title={SHARED_TAB}",
    # The one that says a tab is shared would take a strip of the page's height.
    "--disable-infobars",
)
# Export pages drive their own frame loop, so uncapping vsync avoids throttling draws to the display refresh rate.
UNCAPPED_OPTIONS = (*OPTIONS, "--disable-frame-rate-limit", "--disable-gpu-vsync")
INSTALLED_IN = ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")


class AgentBrowser(Tool):
    name = "agent-browser"
    version = VERSION
    program = "bin/agent-browser.exe"
    # For its `record`.
    runs_ffmpeg = True
    # The digests are the `integrity` the registry lists for each package.
    downloads = (
        Download(
            f"{REGISTRY}/@agent-browser/cli-win32-x64-msvc/-/cli-win32-x64-msvc-{VERSION}.tgz",
            "sha512",
            b64decode("9sarQzsBXqY5RqMi1ub+8IdPe6vHQMH9WaLEr3LQt2hnddsIV81EKLtXkhriAH9NbA36OWk4kb7VgTu9zs2Ydw=="),
            folder="package/bin",
            to="bin",
        ),
        # Its guides, which it finds beside the folder it is in.
        Download(
            f"{REGISTRY}/agent-browser/-/agent-browser-{VERSION}.tgz",
            "sha512",
            b64decode("Uqhols+f/lDzeUCIfbqlAFuDg2i0BoPRLruFN+hoXJVsGENUVfB77Cgs0MI5WgtqIw3Jp+dWFqsgsI+MyaM/6Q=="),
            folder="package/skill-data",
            to="skill-data",
        ),
    )
    refused_commands = (("upgrade",),)
    # An extension makes the browser show its window.
    refused_options = frozenset(
        {
            "--args",
            "--auto-connect",
            "--config",
            "--executable-path",
            "--extension",
            "--headed",
            "--namespace",
            "--profile",
        }
    )
    why_refused = "it runs at the version it was tried with, hidden, silent, and apart from the user's own browser"

    def finish(self, folder: Path) -> None:
        super().finish(folder)
        (folder / CONFIG).write_text("{}", encoding="utf-8")

    def environment(self) -> dict[str, str]:
        run = self.folder / "run"
        # Only what is set here applies, and not what the user has set for an agent-browser of their own.
        environment = {
            name: value for name, value in super().environment().items() if not name.upper().startswith(SETTING)
        }
        browser = _browser()
        if browser is not None:
            environment["AGENT_BROWSER_EXECUTABLE_PATH"] = str(browser)
        return environment | {
            "AGENT_BROWSER_ARGS": ",".join(OPTIONS),
            "AGENT_BROWSER_CONFIG": str(self.folder / CONFIG),
            "AGENT_BROWSER_DOWNLOAD_PATH": str(run / "downloads"),
            "AGENT_BROWSER_FLOWS_DIR": str(run / "flows"),
            "AGENT_BROWSER_NAMESPACE": DISTRIBUTION,
            "AGENT_BROWSER_NO_VERSION_CHECK": "1",
            "AGENT_BROWSER_SCREENSHOT_DIR": str(run / "screenshots"),
            "AGENT_BROWSER_SOCKET_DIR": str(run),
        }


def _browser() -> Path | None:
    roots = [Path(os.environ[name]) for name in INSTALLED_IN if os.environ.get(name)]
    return next((root / browser for browser in BROWSERS for root in roots if (root / browser).is_file()), None)
