"""The process that records, as whoever starts it has it."""

from base64 import b64decode
import contextlib
import subprocess
import sys
import threading
import time

from pydantic import BaseModel, ValidationError

from video_production.capabilities.recording import recorder
from video_production.capabilities.recording.recorder import RecorderReport
from video_production.schemas import VideoProductionError

RECORDER = [sys.executable, "-m", recorder.__name__]


def failure(last: RecorderReport) -> VideoProductionError:
    """Why a recorder that has ended, and reported `last`, has no files."""
    return VideoProductionError(
        last.error or "The process that recorded ended before it saved anything. Record it again.",
        last.reason or "recording-failed",
    )


class RecorderProcess:
    """A recorder, which waits for what it is sent, and what it has reported."""

    def __init__(self) -> None:
        self.last = RecorderReport()
        self.last_came = time.monotonic()
        self.picture: bytes | None = None
        """The last one the camera had before the recording."""
        self.heard = threading.Event()
        """Set once it has reported on the recording, or ended."""
        self.ended = threading.Event()
        # Apart from whoever started the recording, so Ctrl+C reaches only them, who then stop it.
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        self._process = subprocess.Popen(
            RECORDER, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=flags
        )
        threading.Thread(target=self._follow, daemon=True).start()

    def send(self, said: BaseModel | str) -> None:
        assert self._process.stdin is not None
        line = said if isinstance(said, str) else said.model_dump_json()
        # It may have ended by itself, and its stdin is closed once it has.
        with contextlib.suppress(OSError, ValueError):
            self._process.stdin.write(f"{line}\n".encode())
            self._process.stdin.flush()

    def leave(self) -> None:
        """Say nothing more to it, which ends it once what it records is saved."""
        assert self._process.stdin is not None
        with contextlib.suppress(OSError):
            self._process.stdin.close()

    def failure(self) -> VideoProductionError:
        return failure(self.last)

    def _follow(self) -> None:
        """Take in what the recorder reports, until it ends."""
        assert self._process.stdout is not None
        with self._process.stdout as reports:
            for line in reports:
                # What a library prints is no report.
                with contextlib.suppress(ValidationError):
                    report = RecorderReport.model_validate_json(line)
                    if report.picture is not None:
                        self.picture = b64decode(report.picture)
                        continue
                    self.last = report
                    self.last_came = time.monotonic()
                    if report.files is not None or report.error is not None:
                        break
                    self.heard.set()
        self.ended.set()
        self.heard.set()
        self.leave()
        self._process.wait()
