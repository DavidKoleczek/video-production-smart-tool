"""VHS, which makes a video of a terminal from a script: https://github.com/charmbracelet/vhs."""

from video_production.capabilities.tools.downloads import Download
from video_production.capabilities.tools.tool import Tool

VERSION = "2.0.1"
ARCHIVE = f"vhs_{VERSION}_Windows_x86_64"


class Vhs(Tool):
    name = "vhs"
    version = VERSION
    program = "vhs.exe"
    runs_ffmpeg = True
    # The digest is the one in the release's checksums.txt.
    downloads = (
        Download(
            f"https://github.com/charmbracelet/vhs/releases/download/v{VERSION}/{ARCHIVE}.zip",
            "sha256",
            bytes.fromhex("b2177702508861425704e7ee8d1bc815f6f4dbd98267030ad06fa0491cedd077"),
            folder=ARCHIVE,
        ),
    )
    refused_commands = (("publish",),)
    refused_options = frozenset({"--publish", "-p"})
    why_refused = "that uploads the video for anyone to see"

    def environment(self) -> dict[str, str]:
        # Any other value uploads the video, or offers to.
        return super().environment() | {"VHS_PUBLISH": "false"}
