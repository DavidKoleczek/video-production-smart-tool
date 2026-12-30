"""The commands the agent has on its PATH: this tool's, and those of the tools that come with it."""

from pathlib import Path
import re
import shlex
import sys

from video_production.core.skill import DISTRIBUTION
from video_production.shared.config import local_directory
from video_production.shared.files import written_once

if sys.platform == "win32":
    import winreg

# Each with the module that runs it.
COMMANDS = {
    DISTRIBUTION: "video_production.cli",
    "image-design": "image_design.cli",
    "audio-production": "audio_production.cli",
}
# PowerShell gives a script its arguments as they were written. Before 7.3 it puts one with quotes on a program's command
# line without escaping them, which loses them, so the script escapes them itself. The rules are those Python and other
# programs read a command line by: https://learn.microsoft.com/cpp/c-language/parsing-c-command-line-arguments
POWERSHELL_COMMAND = r"""Set-StrictMode -Off
$escape = $PSNativeCommandArgumentPassing -notin 'Windows', 'Standard'
$passed = @(foreach ($arg in $args) {
    if ($null -eq $arg) { continue }
    $text = if ($arg -is [array]) { $arg -join ',' } else { [string]$arg }
    if ($escape) {
        $text = $text -replace '(\\*)"', '$1$1\"'
        if ($text -eq '') { $text = '""' }
        elseif ($text -match '\s') { $text = $text -replace '(\\+)\z', '$1$1' }
    }
    $text
})
& 'PYTHON' -m MODULE @passed
exit $LASTEXITCODE
"""
# The characters PowerShell ends a single-quoted string at, each written twice to stand for itself.
POWERSHELL_QUOTES = re.compile("(['\u2018-\u201b])")
# Windows PowerShell reads a script without this in the computer's legacy encoding.
BYTE_ORDER_MARK = "\ufeff"
# Where an administrator's policy on scripts is kept, for Windows PowerShell and for PowerShell 7.
POWERSHELL_POLICIES = (r"SOFTWARE\Policies\Microsoft\Windows\PowerShell", r"SOFTWARE\Policies\Microsoft\PowerShellCore")


def command_directory() -> Path:
    """A folder holding only the commands, which run in the environment this process runs in.

    The agent's shell may find other installations, or none, on its own PATH. On Windows a script serves PowerShell,
    which takes one over a program, and a copy of the environment's own launcher serves the rest. A .cmd would lose
    quotes and all after a line break in a prompt, and run what follows an &. A script without an extension serves the
    POSIX shells, such as Git Bash.
    """
    python = Path(sys.executable)
    has_scripts = sys.platform == "win32" and not _scripts_blocked()
    files: dict[str, bytes] = {}
    for name, module in COMMANDS.items():
        files[name] = f'#!/bin/sh\nexec {shlex.quote(python.as_posix())} -m {module} "$@"\n'.encode()
        if sys.platform != "win32":
            continue
        launcher = python.with_name(f"{name}.exe")
        if launcher.is_file():
            files[launcher.name] = launcher.read_bytes()
        else:
            files[f"{name}.cmd"] = f'@echo off\r\n"{python}" -m {module} %*\r\nexit /b %errorlevel%\r\n'.encode()
        if has_scripts:
            script = POWERSHELL_COMMAND.replace("PYTHON", POWERSHELL_QUOTES.sub(r"\1\1", str(python)))
            files[f"{name}.ps1"] = (BYTE_ORDER_MARK + script.replace("MODULE", module)).encode()
    return written_once(local_directory() / "agent", files, is_executable=True)


def command_environment() -> dict[str, str]:
    """The variables the commands need in the agent's shell. Windows PowerShell runs no scripts by default, and this
    lets it and the processes it starts run those written on the computer."""
    return {"PSExecutionPolicyPreference": "RemoteSigned"} if sys.platform == "win32" else {}


def _scripts_blocked() -> bool:
    """Whether an administrator's policy keeps PowerShell from running scripts, which no variable changes."""
    for key in POWERSHELL_POLICIES:
        if _policy(key, "EnableScripts") == 0 or _policy(key, "ExecutionPolicy") in ("Restricted", "AllSigned"):
            return True
    return False


def _policy(key: str, name: str) -> str | int | None:
    """A value of the policy at `key`, the computer's before the user's, or None when it is not set."""
    if sys.platform == "win32":
        for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            try:
                with winreg.OpenKey(root, key) as opened:
                    return winreg.QueryValueEx(opened, name)[0]
            except OSError:
                continue
    return None
