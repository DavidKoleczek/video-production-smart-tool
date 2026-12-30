"""Agents' runs on disk: their records in runs.json, and a folder for each with its events, in the folder where the tool
keeps what is about a video. Any number go on at once."""

from collections.abc import Generator
import contextlib
from datetime import UTC, datetime
import hashlib
from pathlib import Path
import secrets
import shutil

from pydantic import BaseModel, Field, ValidationError

from video_production.schemas import RunEvent, RunRecord, VideoProductionError
from video_production.shared.files import locked, read_atomically, write_atomically
from video_production.shared.processes import alive

RUNS = "runs.json"
RUN_FOLDERS = "runs"
EVENTS = "events.jsonl"
PROCESS_LOG = "process.log"
CANCEL = "cancel"
CRASHED = "The process running the agent ended before the agent did."


class Runs(BaseModel):
    """runs.json: every request to an agent, oldest first."""

    runs: list[RunRecord] = Field(default_factory=list)


def new_run_id() -> str:
    return f"{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(3)}"


def run_folder(folder: Path, run_id: str) -> Path:
    return folder / RUN_FOLDERS / run_id


@contextlib.contextmanager
def beginning(folder: Path) -> Generator[list[RunRecord]]:
    """Holds the runs in `folder` while the block adds one to them, and keeps them as the block leaves them. No other run
    begins in between, so the block can refuse one that another going rules out, by raising."""
    path = folder / RUNS
    with locked(path):
        runs = load_runs(folder)
        yield runs
        _write(path, runs)


def load_runs(folder: Path) -> list[RunRecord]:
    """The runs as they are: one whose process ended without ending it has failed."""
    path = folder / RUNS
    try:
        runs = Runs.model_validate_json(read_atomically(path)).runs
    except FileNotFoundError:
        return []
    except ValidationError as error:
        raise VideoProductionError(
            f"{path} could not be read: {error.errors()[0]['msg']}. Fix the file, or move it away to start over.",
            "bad-runs",
        ) from None
    return [_as_it_is(run) for run in runs]


def save_run(folder: Path, run: RunRecord) -> None:
    """Keep the run's record as it is now, in place of the one it has."""
    path = folder / RUNS
    with locked(path):
        _write(path, [run if each.id == run.id else each for each in load_runs(folder)])


def delete_runs(folder: Path, chat: str) -> None:
    """Forget the runs of a chat, with all that is kept of them."""
    path = folder / RUNS
    with locked(path):
        runs = load_runs(folder)
        _write(path, [run for run in runs if run.chat != chat])
    for run in runs:
        if run.chat == chat:
            shutil.rmtree(run_folder(folder, run.id), ignore_errors=True)


def going(runs: list[RunRecord], chat: str | None = None) -> list[RunRecord]:
    """The runs among `runs` that go on now, in `chat` when it is given."""
    return [run for run in runs if run.status == "running" and chat in (None, run.chat)]


def is_going(folder: Path, run_id: str) -> bool:
    return any(run.id == run_id for run in going(load_runs(folder)))


def add_event(folder: Path, run_id: str, event: RunEvent) -> None:
    with (run_folder(folder, run_id) / EVENTS).open("a", encoding="utf-8") as events:
        events.write(f"{event.model_dump_json()}\n")


def read_events(folder: Path, run_id: str, offset: int = 0) -> tuple[list[RunEvent], int]:
    """The events of a run past `offset`, and the offset to read on from.

    Only whole lines are read, so a line its run is still writing waits for the next read.
    """
    path = run_folder(folder, run_id) / EVENTS
    try:
        with path.open("rb") as events:
            events.seek(offset)
            content = events.read()
    except FileNotFoundError:
        return [], offset
    end = content.rfind(b"\n") + 1
    try:
        read = [RunEvent.model_validate_json(line) for line in content[:end].splitlines() if line.strip()]
    except ValidationError as error:
        raise VideoProductionError(
            f"{path} has a line that is not an event: {error.errors()[0]['msg']}. Remove that line.", "bad-runs"
        ) from None
    return read, offset + end


def runs_revision(folder: Path) -> str:
    """Changes whenever a run in `folder` begins, does something, or ends."""
    try:
        text = read_atomically(folder / RUNS)
        said = [text, *(f"{run.id} {_events_size(folder, run.id)}" for run in going(load_runs(folder)))]
    except (OSError, UnicodeDecodeError, VideoProductionError):
        return ""
    return hashlib.sha256("\n".join(said).encode("utf-8")).hexdigest()[:16]


def _events_size(folder: Path, run_id: str) -> int:
    try:
        return (run_folder(folder, run_id) / EVENTS).stat().st_size
    except OSError:
        return 0


def _write(path: Path, runs: list[RunRecord]) -> None:
    write_atomically(path, f"{Runs(runs=runs).model_dump_json(indent=2)}\n")


def _as_it_is(run: RunRecord) -> RunRecord:
    """The run, failed when the process running it ended without ending it."""
    if run.status == "running" and not alive(run.pid):
        return run.model_copy(update={"status": "failed", "error": CRASHED})
    return run
