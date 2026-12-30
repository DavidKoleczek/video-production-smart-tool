"""Downloads a program the tool runs but does not ship, checks it, and puts it in its place whole."""

from collections.abc import Callable
import hashlib
from http.client import HTTPException
from pathlib import Path
import shutil
import tempfile
from typing import NamedTuple
from urllib.parse import urlsplit
from urllib.request import urlopen

from video_production.schemas import VideoProductionError
from video_production.shared.files import rename, writing

# How long connecting takes at most, and how long nothing may arrive. A slow download is not cut off.
STALLED_SECONDS = 60


class Download(NamedTuple):
    """An archive to download, and what of it is kept."""

    url: str
    algorithm: str
    digest: bytes
    folder: str = "."  # the one in the archive that is kept
    to: str = "."  # where its files go, in the folder of the program


def install(downloads: tuple[Download, ...], folder: Path, finish: Callable[[Path], None]) -> None:
    """Make `folder` from what is kept of the downloads and what `finish` adds to it. It is there whole or not at all."""
    with writing(folder):
        folder.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=folder.parent, prefix=".", ignore_cleanup_errors=True) as aside:
            staged = Path(aside, "staged")
            for number, download in enumerate(downloads):
                archive = Path(aside, download.url.rpartition("/")[2])
                _fetch(download, archive)
                unpacked = Path(aside, str(number))
                if archive.suffix == ".zip":
                    shutil.unpack_archive(archive, unpacked)
                else:
                    shutil.unpack_archive(archive, unpacked, filter="data")
                shutil.copytree(unpacked / download.folder, staged / download.to, dirs_exist_ok=True)
            finish(staged)
            try:
                rename(staged, folder)
            except OSError:
                # Another process was faster, with the same files.
                if not folder.is_dir():
                    raise


def _fetch(download: Download, archive: Path) -> None:
    try:
        with urlopen(download.url, timeout=STALLED_SECONDS) as response, archive.open("wb") as file:
            shutil.copyfileobj(response, file)
    except (OSError, HTTPException) as error:
        raise VideoProductionError(
            f"{download.url} could not be downloaded: {error}. Check that this computer reaches "
            f"{urlsplit(download.url).hostname}, and try again.",
            "not-downloaded",
        ) from None
    with archive.open("rb") as file:
        digest = hashlib.file_digest(file, download.algorithm).digest()
    if digest != download.digest:
        raise VideoProductionError(
            f"{download.url} is not the file it was when it was chosen for this tool, so it was not installed. Try "
            "again, and do not use the download when it stays that way.",
            "not-downloaded",
        )
