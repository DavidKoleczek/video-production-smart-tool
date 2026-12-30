"""What every program the tool downloads and runs has in common."""

import os
from pathlib import Path
import shutil

import imageio_ffmpeg

from video_production.capabilities.tools.downloads import Download, install
from video_production.schemas import ToolName
from video_production.shared.config import local_directory


class Tool:
    """A program of others, at the one version it was tried with, in a folder of its own."""

    name: ToolName
    version: str
    program: str
    downloads: tuple[Download, ...]
    # What it is not run with: commands, each by the words it starts with, and options.
    refused_commands: tuple[tuple[str, ...], ...] = ()
    refused_options: frozenset[str] = frozenset()
    why_refused: str
    # Whether it runs ffmpeg, which is then the one that comes with this tool.
    runs_ffmpeg = False

    @property
    def folder(self) -> Path:
        return local_directory() / "tools" / self.name / self.version

    def is_installed(self) -> bool:
        return (self.folder / self.program).is_file()

    def install(self) -> None:
        install(self.downloads, self.folder, self.finish)

    def finish(self, folder: Path) -> None:
        """Add to its new `folder` what no download has."""
        if self.runs_ffmpeg:
            # By the name it is looked for, which the one that comes with this tool does not have.
            ffmpeg = Path(imageio_ffmpeg.get_ffmpeg_exe())
            try:
                (folder / "ffmpeg.exe").hardlink_to(ffmpeg)
            except OSError:
                shutil.copy2(ffmpeg, folder / "ffmpeg.exe")

    def refused(self, arguments: list[str]) -> str | None:
        """What in `arguments` it is not run with, or None."""
        # What comes after it is plain text to the program.
        options = arguments[: arguments.index("--")] if "--" in arguments else arguments
        words = tuple(each for each in options if not each.startswith("-"))
        command = next((each for each in self.refused_commands if words[: len(each)] == each), None)
        return " ".join(command) if command else next((each for each in options if each in self.refused_options), None)

    def command(self, arguments: list[str]) -> list[str]:
        return [str(self.folder / self.program), *arguments]

    def environment(self) -> dict[str, str]:
        environment = dict(os.environ)
        if self.runs_ffmpeg:
            environment["PATH"] = os.pathsep.join((str(self.folder), environment.get("PATH", "")))
        return environment

    def prepare(self, arguments: list[str]) -> None:
        """Do what has to be done before it is run with `arguments`."""
