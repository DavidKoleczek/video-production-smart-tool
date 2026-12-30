"""What a run of an agent does with videos and their chats, each as `lib` has it."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Protocol

from video_production.capabilities.produce_video.agent_setup.checking import Drawing
from video_production.schemas import (
    Author,
    Chats,
    KeptVideo,
    MediaKind,
    Message,
    Reference,
    SentMessage,
    VersionHistory,
    Video,
    VideoPlan,
    VideoSummary,
)


class SendMessage(Protocol):
    """Keeps a message in a chat of the video, or in a new one."""

    def __call__(
        self,
        text: str,
        author: Author,
        chat: str | None = None,
        references: list[Reference] | None = None,
        files: list[str] | None = None,
        run: str | None = None,
        is_answer: bool = False,
    ) -> SentMessage: ...


@dataclass(frozen=True)
class OnVideo:
    """What a run does with one video."""

    id: str
    directory: Path
    read: Callable[[], Video]
    latest: Callable[[Video], str]
    versions: Callable[[], VersionHistory]
    # As the agent of a run finds it, and as it leaves it, by the run, and then the version's name and who made it.
    keep_before: Callable[[str], KeptVideo]
    keep_after: Callable[[str, str, Author], KeptVideo]
    is_shared: Callable[[str], bool]
    is_changed: Callable[[str], bool]
    is_redrawn: Callable[[str], bool]
    changes_since: Callable[[str, datetime], list[str]]
    # What the user changed in the plan that no agent was told of. Once taken it is told, unless it is put back.
    unseen_in_plan: Callable[[], list[str]]
    take_unseen: Callable[[], tuple[list[str], VideoPlan | None]]
    put_back_unseen: Callable[[VideoPlan | None], None]
    # Ends the recording that the agent of a run, as `naming.run_name` has it, left going.
    end_recording_for: Callable[[str], None]
    # None on a computer that cannot draw videos.
    drawing: Drawing | None


@dataclass(frozen=True)
class Tools:
    """What a run does, for the video whose chat it is in and with the others of the workspace."""

    workspace: Path
    on: Callable[[str], OnVideo]
    list_videos: Callable[[], list[VideoSummary]]
    read_chats: Callable[[], Chats]
    send_message: SendMessage
    # What a message says and what it points at, in words, and the frames it marks as pictures, written to a folder.
    said_in: Callable[[Message], str]
    pointed_at: Callable[[list[Reference]], str]
    draw_marks: Callable[[list[Reference], Path], list[Path]]
    # Whether videos are exported when nobody says.
    exports: Callable[[], bool]
    # The commands to make things with when nobody says, of the kinds the user picked a model for.
    makes_with: Callable[[], dict[MediaKind, str]]
    close_abandoned_pages: Callable[[], None]
