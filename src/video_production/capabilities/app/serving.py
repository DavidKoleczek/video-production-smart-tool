"""Sending files to a browser: with types that do not depend on the computer, a part at a time, and without holding on to
what the person may move."""

from collections.abc import AsyncGenerator, Buffer
import contextlib
import io
from mimetypes import MimeTypes
from pathlib import Path

import anyio
from fastapi import Request
from fastapi.responses import FileResponse, Response

NO_STORE = "no-store"
# Kept by the browser, and asked about each time, so a file replaced under its name shows as it is now.
CHECKED = "no-cache"

# An instance has Python's own table. The module's functions ask the Windows registry, where any program can have made
# JavaScript plain text, which a browser then refuses to run.
TYPES = MimeTypes()
for suffix, media_type in {
    ".avif": "image/avif",
    ".cube": "text/plain",
    ".flac": "audio/flac",
    ".glsl": "text/plain",
    ".js": "text/javascript",
    ".jsonl": "application/json",
    ".m4a": "audio/mp4",
    ".m4v": "video/mp4",
    ".mjs": "text/javascript",
    ".mkv": "video/x-matroska",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".srt": "text/plain",
    ".vtt": "text/vtt",
    ".wasm": "application/wasm",
    ".webm": "video/webm",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}.items():
    TYPES.add_type(media_type, suffix)


class _Unheld(io.RawIOBase):
    """Reads a file, open only for as long as each read takes."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._at = 0

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        start = {io.SEEK_SET: 0, io.SEEK_CUR: self._at, io.SEEK_END: self._path.stat().st_size}[whence]
        self._at = start + offset
        return self._at

    def readinto(self, buffer: Buffer) -> int:
        with self._path.open("rb") as file:
            file.seek(self._at)
            count = file.readinto(buffer)
        self._at += count
        return count


class PlayedResponse(FileResponse):
    """A file a player reads as it plays, ranges of it included. A player leaves its request open for as long as the
    video is on screen, and Windows would refuse to move or delete a file held open for it."""

    chunk_size = 512 * 1024
    # Cap open-ended `bytes=start-` ranges so buffered `<video>` elements finish each chunk quickly and release their
    # HTTP/1.1 connection back to the browser's 6-socket per-origin pool instead of pinning it open for the whole file.
    open_range_bytes = 2 * 1024 * 1024

    @classmethod
    def _parse_ranges(cls, range_: str, file_size: int) -> list[tuple[int, int]]:
        parts = [part.strip() for part in range_.split(",")]
        if len(parts) == 1 and "-" in parts[0]:
            start_str, end_str = (piece.strip() for piece in parts[0].split("-", 1))
            if start_str and not end_str:
                try:
                    start = int(start_str)
                except ValueError:
                    return []
                if start >= 0:
                    return [(start, min(file_size, start + cls.open_range_bytes))]
        return super()._parse_ranges(range_, file_size)

    @contextlib.asynccontextmanager
    async def _open_file(self) -> AsyncGenerator[anyio.AsyncFile[bytes]]:
        yield anyio.wrap_file(io.BufferedReader(_Unheld(Path(self.path)), buffer_size=self.chunk_size))


def file_response(path: Path, request: Request, caching: str, headers: dict[str, str] | None = None) -> Response:
    """The file at `path`, or that it has not changed, when the browser has it."""
    media_type = TYPES.guess_type(path.name)[0] or "application/octet-stream"
    response = PlayedResponse(
        path,
        headers={"Cache-Control": caching, "X-Content-Type-Options": "nosniff", **(headers or {})},
        media_type=media_type,
        stat_result=path.stat(),
    )
    asked = request.headers.get("if-none-match")
    if caching != NO_STORE and asked is not None and response.headers["etag"] in asked:
        kept = {
            name: value for name, value in response.headers.items() if name not in ("content-length", "content-type")
        }
        return Response(status_code=304, headers=kept)
    return response


def file_in(root: Path, path: str) -> Path | None:
    """The file at `path` in `root`, which is only what a listing there shows: nothing outside it, and nothing hidden."""
    parts = path.split("/")
    if any(part == "" or part.startswith(".") or "\\" in part or ":" in part for part in parts):
        return None
    found = root.joinpath(*parts)
    return found if found.is_file() else None
