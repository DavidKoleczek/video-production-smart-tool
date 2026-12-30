"""Files that several processes read and write at once, such as two apps open on one workspace."""

from collections.abc import Callable, Generator
import contextlib
import hashlib
from pathlib import Path
import secrets
import shutil
import tempfile
import time

from video_production.schemas import VideoProductionError

# Windows refuses to replace a file another process has open, and to open one being replaced; both are brief.
REPLACE_ATTEMPTS = 20
REPLACE_WAIT_SECONDS = 0.05
LOCK_SECONDS = 10
# How much of a content hash names a folder.
HASH_LENGTH = 16


@contextlib.contextmanager
def locked(path: Path) -> Generator[None]:
    """Holds the lock beside `path` while the block runs, so what one process reads there and then replaces, no other
    changes in between. The folder `path` is in must exist."""
    # Deferred so a command that changes nothing does not pay filelock's asyncio import.
    from filelock import FileLock, Timeout

    lock = FileLock(path.with_name(f"{path.name}.lock"))
    try:
        lock.acquire(timeout=LOCK_SECONDS)
    except Timeout:
        raise VideoProductionError(
            f"Another process has been changing {path} for over {LOCK_SECONDS} seconds. Try again once it is done."
        ) from None
    try:
        yield
    finally:
        lock.release()


@contextlib.contextmanager
def writing(path: Path) -> Generator[None]:
    """Names `path`, and what to do about it, when what the block writes there cannot be written."""
    try:
        yield
    except OSError as error:
        raise VideoProductionError(
            f"{path} could not be written: {error}. Check that its folder can be written, that the disk has room, and "
            "that no other program has it open.",
            "not-written",
        ) from None


def read_atomically(path: Path) -> str:
    # Windows refuses to open a file in the moment another process replaces it, as write_atomically does.
    for _ in range(REPLACE_ATTEMPTS - 1):
        try:
            return path.read_text(encoding="utf-8")
        except PermissionError:
            time.sleep(REPLACE_WAIT_SECONDS)
    return path.read_text(encoding="utf-8")


def write_atomically(path: Path, content: str | bytes) -> None:
    # Written aside and renamed, because other processes read it while this one writes it. Each write has a file of its
    # own to rename, so two at once never take each other's.
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp", delete=False) as file:
        partial = Path(file.name)
        file.write(content.encode("utf-8") if isinstance(content, str) else content)
    try:
        replace(partial, path)
    finally:
        partial.unlink(missing_ok=True)


def replace(partial: Path, path: Path) -> None:
    """Move the file at `partial` to `path`, over what is there, which every reader then sees whole."""
    once_let_go(lambda: partial.replace(path))


def rename(path: Path, to: Path) -> None:
    """Move the file or the folder at `path` to `to`, which nothing has yet."""
    once_let_go(lambda: path.rename(to))


def once_let_go(move: Callable[[], object]) -> None:
    """Do `move`, again for up to a second while another program has what it moves open."""
    for attempt in range(REPLACE_ATTEMPTS):
        try:
            move()
            return
        except PermissionError:
            if attempt == REPLACE_ATTEMPTS - 1:
                raise
            time.sleep(REPLACE_WAIT_SECONDS)


def written_once(root: Path, files: dict[str, bytes], is_executable: bool = False) -> Path:
    """A folder in `root` holding `files`, each by its path in it. It is named by their content, so one once written never
    changes, and processes at once can share it."""
    digest = hashlib.sha256()
    for name, content in sorted(files.items()):
        digest.update(name.encode() + b"\0" + content + b"\0")
    folder = root / digest.hexdigest()[:HASH_LENGTH]
    if folder.is_dir():
        return folder
    # Written aside and renamed, so nobody finds half of it.
    partial = root / f"{folder.name}.{secrets.token_hex(3)}.tmp"
    for name, content in files.items():
        path = partial / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        if is_executable:
            path.chmod(0o755)
    try:
        partial.rename(folder)
    except OSError:
        # Another process wrote the same folder first.
        shutil.rmtree(partial, ignore_errors=True)
        if not folder.is_dir():
            raise
    return folder
