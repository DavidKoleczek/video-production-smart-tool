"""The platform's per-user locations for the tool."""

import os
from pathlib import Path
import sys

from video_production.core.skill import DISTRIBUTION


def config_directory() -> Path:
    """Where the person's config for the tool is kept, where tools like VS Code and uv keep theirs."""
    if sys.platform == "win32":
        base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    return base / DISTRIBUTION


def local_directory() -> Path:
    """Where what the tool downloads for this computer is kept, which does not go along to the person's others."""
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local")
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    return base / DISTRIBUTION
