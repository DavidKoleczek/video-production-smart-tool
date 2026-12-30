"""cua-driver, which operates the windows of desktop apps: https://github.com/trycua/cua."""

import os
from pathlib import Path
import subprocess
import time

from video_production.capabilities.tools.downloads import Download
from video_production.capabilities.tools.tool import Tool
from video_production.core.skill import DISTRIBUTION
from video_production.schemas import VideoProductionError
from video_production.shared.ffmpeg import NO_WINDOW

VERSION = "0.85.0"
RELEASE = f"https://github.com/trycua/cua/releases/download/cua-driver-rs-v{VERSION}"
PROGRAMS = f"cua-driver-rs-{VERSION}-windows-x86_64-cli"
SKILLS = f"cua-driver-rs-v{VERSION}-skills"
PIPES = Path(r"\\.\pipe")
# Of its own, so a cua-driver of the user is neither used nor stopped. By version, so one still running from before the
# tool was updated is not used either.
PIPE = f"{DISTRIBUTION}-cua-driver-{VERSION}"
START_SECONDS = 15
# What is about the service itself, so does not start it.
ABOUT_SERVICE = frozenset({"serve", "status", "stop"})
# What does without the service, and fails when it is given a pipe.
WITHOUT_SERVICE = frozenset(
    {
        "check-update",
        "cursor",
        "cursor-theme",
        "describe",
        "diagnose",
        "doctor",
        "extension",
        "list-tools",
        "manifest",
        "perception",
        "permissions",
        "skills",
        "telemetry",
        "test",
    }
)


class CuaDriver(Tool):
    name = "cua-driver"
    version = VERSION
    program = "cua-driver.exe"
    # The digests are those in the release's SHA256SUMS.
    downloads = (
        Download(
            f"{RELEASE}/{PROGRAMS}.zip",
            "sha256",
            bytes.fromhex("2220e19dd76c30886cac74245a850a4ba4584dd927a6469b887023b8d7c5f240"),
            folder=PROGRAMS,
        ),
        # Its guide, where `skills path` says it is.
        Download(
            f"{RELEASE}/{SKILLS}.tar.gz",
            "sha256",
            bytes.fromhex("389d2c11ca274ac34aff12ced8bfcee1e667407e7f9ccfa0424a8cb2420e09ae"),
            folder=SKILLS,
            to="skills/cua-driver",
        ),
    )
    refused_commands = (
        ("autostart",),
        ("channel",),
        ("connect",),
        ("mcp-config",),
        ("skills", "install"),
        ("skills", "uninstall"),
        ("skills", "update"),
        ("update",),
    )
    why_refused = (
        "it runs at the version it was tried with, and changes neither the user's agents nor what Windows starts"
    )

    def command(self, arguments: list[str]) -> list[str]:
        command = _command(arguments)
        pipe = [] if command is None or command in WITHOUT_SERVICE else ["--socket", str(PIPES / PIPE)]
        return [str(self.folder / self.program), *pipe, *arguments]

    def environment(self) -> dict[str, str]:
        return dict(os.environ) | {
            "CUA_DRIVER_RS_HOME": str(self.folder),
            "CUA_DRIVER_RS_TELEMETRY_ENABLED": "false",
            "CUA_DRIVER_RS_UPDATE_CHECK": "false",
            "DO_NOT_TRACK": "1",
        }

    def prepare(self, arguments: list[str]) -> None:
        """Start its service, which does what the commands ask for, and is on until its `stop`."""
        command = _command(arguments)
        if command is None or command in WITHOUT_SERVICE | ABOUT_SERVICE or _is_on():
            return
        service = subprocess.Popen(
            # Without the pointer it draws on the user's screen, which a recording of a monitor would have in it.
            self.command(["serve", "--no-overlay"]),
            # Not where the command is run, a folder that could not be deleted while the service is on.
            cwd=self.folder,
            env=self.environment(),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=NO_WINDOW,
        )
        waited_until = time.monotonic() + START_SECONDS
        while not _is_on():
            if service.poll() is not None or time.monotonic() > waited_until:
                raise VideoProductionError(
                    "The service of cua-driver did not start. Run `video-production cua-driver doctor` to see why.",
                    "tool-failed",
                )
            time.sleep(0.05)


def _command(arguments: list[str]) -> str | None:
    """The first word, a command or the name of what the service is to do; None with only options, such as --version."""
    return next((each for each in arguments if not each.startswith("-")), None)


def _is_on() -> bool:
    # Looking the pipe up by itself would connect to it.
    return any(each.name == PIPE for each in PIPES.iterdir())
