"""The chats of a video as their agents have them: which one a request goes on in and in which session, and talking to an
agent while it works, or stopping it, from any process."""

from pathlib import Path
from typing import NamedTuple

from video_production.capabilities.produce_video.tools import Tools
from video_production.schemas import (
    INTELLIGENCE_MODELS,
    AgentProvider,
    Author,
    Chat,
    Chats,
    Reference,
    RunRecord,
    VideoProductionError,
)
from video_production.shared.runs import attached, steering, store
from video_production.shared.store import data_directory


class Place(NamedTuple):
    """Where a request goes on."""

    chat: Chat | None  # None for a new one
    runs: list[RunRecord]  # those of the chat, oldest first


def place_of(chats: Chats, runs: list[RunRecord], chat: str | None, new_chat: bool) -> Place:
    """The chat a request goes on in: the one named, a new one, or else the one written in last. Raises while its agent
    is at work."""
    if chat is None:
        found = None if new_chat or not chats.chats else chats.chats[0]
    else:
        found = next((each for each in chats.chats if each.id == chat), None)
        if found is None:
            raise VideoProductionError(
                f"There is no chat {chat!r} about this video. `video-production list-chats` has those there are.",
                "no-such-chat",
            )
    of_chat = [run for run in runs if found is not None and run.chat == found.id]
    if found is not None and store.going(of_chat):
        raise VideoProductionError(
            f"The agent of the chat {found.title!r} is at work, and a chat takes one request at a time. Tell it something "
            "with steer_video (steer-video), stop it with cancel_video (cancel-video), or ask in a new chat with new_chat "
            "(--new-chat).",
            "already-running",
        )
    return Place(found, of_chat)


def session_of(place: Place, model: str) -> RunRecord | None:
    """The run whose session a request in the chat goes on in with `model`; None for a new session. One goes on only with
    the agent provider it started on."""
    last = next((run for run in reversed(place.runs) if run.session_id is not None), None)
    return last if last is not None and _provider(last.model) == _provider(model) else None


def _provider(model: str) -> AgentProvider | None:
    return next((each.agent_provider for each in INTELLIGENCE_MODELS if each.id == model), None)


def steer(
    tools: Tools,
    video: str,
    text: str,
    author: Author,
    chat: str | None,
    references: list[Reference],
    files: list[Path],
) -> RunRecord:
    """Leave a message for the agent that is at work in the chat, or in the only one that has one, and return its run."""
    on = tools.on(video)
    folder = data_directory(on.directory)
    run = _going(folder, chat, "tell anything")
    kept = attached.given(files, on.directory, run.id)

    def keep() -> str:
        return tools.send_message(text, author, run.chat, references, kept, run.id).message.id

    steering.leave(store.run_folder(folder, run.id), keep)
    return run


def cancel(folder: Path, chat: str | None) -> RunRecord:
    """Ask the process that runs the agent of the chat, or the only one at work, to stop it."""
    run = _going(folder, chat, "stop")
    (store.run_folder(folder, run.id) / store.CANCEL).touch()
    return run


def _going(folder: Path, chat: str | None, doing: str) -> RunRecord:
    going = store.going(store.load_runs(folder), chat)
    if not going:
        raise VideoProductionError(
            f"No agent is at work {'on this video' if chat is None else 'in this chat'}, so there is none to {doing}. "
            "produce_video (produce-video) starts one.",
            "not-running",
        )
    if len(going) > 1:
        named = ", ".join(f"{run.chat} ({run.prompt[:40]!r})" for run in going)
        raise VideoProductionError(
            f"{len(going)} agents are at work on this video. Say which one to {doing} by its chat (--chat): {named}.",
            "bad-arguments",
        )
    return going[0]
