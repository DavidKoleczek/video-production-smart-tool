"""What the agents of a video's chats did: their runs, and what happened in each."""

from pathlib import Path

from video_production.schemas import RunEvent, VideoActivity, VideoProductionError
from video_production.shared.runs import store

SEPARATOR = ","


def read_activity(folder: Path, after: str | None = None) -> VideoActivity:
    """Every run in `folder`, and every event, or only those after `after`, a cursor an earlier call gave.

    Runs go on at the same time, so the cursor is how far into its events the reader got for each that still goes on, and
    for the newest, which those begun since come after. It stays good as more are added.
    """
    # Read before their events, so a run read as over has its last event there. Those from before runs were in chats have none to show in.
    runs = [run for run in store.load_runs(folder) if run.chat is not None]
    at = {run.id: index for index, run in enumerate(runs)}
    offsets: dict[str, int] = {}
    for part in after.split(SEPARATOR) if after else []:
        run_id, _, offset = part.rpartition(":")
        if run_id not in at or not offset.isdigit():
            raise VideoProductionError(f"{after!r} is not a cursor for this video. Read without one.", "bad-cursor")
        offsets[run_id] = int(offset)
    unread = max((at[run_id] for run_id in offsets), default=-1) + 1
    events: dict[str, list[RunEvent]] = {}
    cursor: list[str] = []
    for index, run in enumerate(runs):
        if index < unread and run.id not in offsets:
            continue
        read, offset = store.read_events(folder, run.id, offsets.get(run.id, 0))
        if read:
            events[run.id] = read
        if run.status == "running" or run is runs[-1]:
            cursor.append(f"{run.id}:{offset}")
    return VideoActivity(runs=runs, events=events, cursor=SEPARATOR.join(cursor) or None)
