"""Have an agent work on a video: a run from its request to its end, in a chat of the video, with what it changed as a
version of the video.

`agent_setup/` has what the agent is given and told, and `agent_setup/agent_request.py` is where to start reading.
Any number of agents work at once, each in a chat of its own.
"""

import asyncio
from collections.abc import Awaitable, Callable
import contextlib
from dataclasses import dataclass
from functools import partial
import os
from pathlib import Path
import shutil
import sys
import time

from pydantic import BaseModel, Field

from video_production.capabilities.produce_video import chats, naming
from video_production.capabilities.produce_video.agent_setup import prompting
from video_production.capabilities.produce_video.agent_setup.agent_request import agent_request
from video_production.capabilities.produce_video.agent_setup.checking import Checked, Checking, ToCheck
from video_production.capabilities.produce_video.agent_setup.prompting import Asked, Told
from video_production.capabilities.produce_video.chats import Place
from video_production.capabilities.produce_video.talking import Talking
from video_production.capabilities.produce_video.tools import OnVideo, Tools
from video_production.intelligence.interface import AgentRun, Intelligence, select_intelligence
from video_production.intelligence.schemas import PICTURE_TYPES, AgentMessage
from video_production.schemas import (
    Author,
    ChangedVideo,
    IntelligenceModel,
    KeptVideo,
    MediaKind,
    Message,
    ReasoningEffort,
    Reference,
    RunRecord,
    VideoPlan,
    VideoProductionError,
)
from video_production.shared.runs import agent_events, attached, steering, store
from video_production.shared.runs import detach as detaching
from video_production.shared.runs.runs import DetachedRun, InProcessRun, Run, RunOutput
from video_production.shared.store import data_directory

# What starts a detached run, given its request on stdin.
BACKGROUND_COMMAND = [sys.executable, "-m", "video_production.capabilities.produce_video.background"]
PROMPT = "prompt.md"
# How long a request waits for the run before it in the chat, which has no more to do than save what it did.
ENDING_SECONDS = 30


class ProduceVideoRequest(BaseModel):
    """Everything `produce_video` was asked, which the process of a detached run starts from."""

    video: str
    prompt: str
    references: list[Reference] = Field(default_factory=list)
    files: list[Path] = Field(default_factory=list)
    chat: str | None = None
    new_chat: bool = False
    new_session: bool = False
    model: str | None = None
    reasoning_effort: ReasoningEffort | None = None
    timeout_seconds: float | None = None
    export: bool | None = None
    author: Author = Field(default_factory=lambda: Author(kind="agent"))
    workspace: Path


@dataclass(frozen=True)
class Context:
    """What the work of a run goes on with once the run is kept."""

    tools: Tools
    on: OnVideo
    folder: Path
    place: Place
    message: Message
    run: RunRecord
    resumed: RunRecord | None
    intelligence: Intelligence
    model: IntelligenceModel


async def detached(request: ProduceVideoRequest, tools: Tools) -> Run:
    """Start the run in a process of its own, which goes on when this one ends, and return it once it is kept."""
    _require_arguments(request)
    files = attached.resolved(request.files)
    run_id = await detaching.detach(BACKGROUND_COMMAND, request.model_copy(update={"files": files}))
    folder = data_directory(tools.on(request.video).directory)
    chat = next((run.chat for run in store.load_runs(folder) if run.id == run_id), None)
    steer = partial(_steer, tools, request.video, request.author, chat)
    return DetachedRun(folder, request.video, run_id, steer)


async def start(request: ProduceVideoRequest, tools: Tools, intelligence: Intelligence | None = None) -> InProcessRun:
    """Keep the request in its chat, start an agent on it in this process, and return its run once that is kept."""
    _require_arguments(request)
    on = await asyncio.to_thread(tools.on, request.video)
    # One that does not have the shape of a document is refused before anything is kept.
    title = (await asyncio.to_thread(on.read)).document.title
    folder = data_directory(on.directory)
    exports = tools.exports() if request.export is None else request.export
    await asyncio.to_thread(_let_end, folder, tools, request)
    run_id = store.new_run_id()
    kept = store.run_folder(folder, run_id)
    kept.mkdir(parents=True)
    try:
        # Copied before the runs are held, since a large file takes a while.
        files = await asyncio.to_thread(attached.given, request.files, on.directory, run_id)
        with store.beginning(folder) as runs:
            place = chats.place_of(tools.read_chats(), runs, request.chat, request.new_chat)
            intelligence, model, effort = select_intelligence(intelligence, *_picked(request, place))
            resumed = None if request.new_session else chats.session_of(place, model.id)
            sent = tools.send_message(
                request.prompt,
                request.author,
                chat=None if place.chat is None else place.chat.id,
                references=request.references,
                files=files,
                run=run_id,
            )
            run = RunRecord(
                id=run_id,
                prompt=request.prompt,
                chat=sent.chat.id,
                model=model.id,
                reasoning_effort=effort,
                export=exports,
                makes_with=tools.makes_with(),
                pid=os.getpid(),
            )
            runs.append(run)
    except BaseException:
        shutil.rmtree(kept, ignore_errors=True)
        raise
    context = Context(tools, on, folder, place, sent.message, run, resumed, intelligence, model)
    return InProcessRun(
        folder,
        on.id,
        run,
        partial(_work, context),
        partial(_steer, tools, on.id, request.author, run.chat),
        request.timeout_seconds,
        f"Working on {title} with {model.label}, as run {run.id}.",
    )


def preview_prompt(request: ProduceVideoRequest, tools: Tools) -> str:
    """What the agent would be told, without starting it or keeping anything."""
    _require_arguments(request)
    on = tools.on(request.video)
    place = chats.place_of(
        tools.read_chats(), store.load_runs(data_directory(on.directory)), request.chat, request.new_chat
    )
    model, _ = _picked(request, place)
    resumed = None if request.new_session or model is None else chats.session_of(place, model)
    exports = tools.exports() if request.export is None else request.export
    message = Message(id="", at="", author=request.author, text=request.prompt, references=request.references)
    asked = _asked(tools, on, message, None, on.unseen_in_plan())
    asked = asked._replace(files=tuple(attached.resolved(request.files)))
    told = _told(tools, on, place, exports, tools.makes_with())
    return _prompt(tools, on, place, resumed, asked, told, exports)


async def _work(context: Context, output: RunOutput) -> None:
    """Run the agent on the request, check what it changed, and keep that as a version."""
    tools, on, run, folder = context.tools, context.on, context.run, context.folder
    kept = store.run_folder(folder, run.id)
    before = await asyncio.to_thread(on.keep_before, run.id)
    run.known[on.id] = before.id
    # The plan as it was before what the user changed in it that this agent is told of.
    untold: list[VideoPlan] = []

    def changed() -> ToCheck | None:
        if not on.is_changed(before.id):
            return None
        return ToCheck(on.read, on.latest, on.drawing if on.is_redrawn(before.id) else None)

    def take_in(message: Message) -> Asked:
        changes: list[str] = []
        # The agent may be writing the document at the moment.
        with contextlib.suppress(VideoProductionError):
            changes, known = on.take_unseen()
            untold.extend([] if known is None else [known])
        return _asked(tools, on, message, kept, changes)

    def read(message: str) -> AgentMessage:
        asked = take_in(_message_in(tools, run, message))
        return AgentMessage(prompting.steered(asked), _pictures(asked))

    checking = Checking(changed, run.export, output)
    talking = Talking(kept, read, output)

    async def follow_up() -> AgentMessage | None:
        found = await checking()
        return await talking.last() if found is None else AgentMessage(found)

    try:
        asked = await asyncio.to_thread(take_in, context.message)
        told = await asyncio.to_thread(_told, tools, on, context.place, run.export, run.makes_with)
        agent = await _begun(context, asked, told, follow_up)
        delivering = asyncio.create_task(talking.deliver(agent))
        try:
            await _follow(agent, run, folder, output)
        finally:
            delivering.cancel()
            await asyncio.wait([delivering])
            await agent.cancel()
            # One that is stopped while it looks at the video leaves the browser that draws it open.
            await asyncio.to_thread(tools.close_abandoned_pages)
            # It would go on until the disk is full.
            await asyncio.to_thread(on.end_recording_for, naming.run_name(on.id, run.id))
    except BaseException:
        # The next agent has to be told, since the video may not be as the plan says yet.
        if untold:
            on.put_back_unseen(untold[0])
        raise
    finally:
        # Also when it was stopped or failed, so that what it did until then can be taken back.
        talking.end()
        output.result.changed = await asyncio.to_thread(_finished, context, before, checking.checked)
    if output.result.message:
        author = Author(kind="agent", name=context.model.label)
        tools.send_message(output.result.message, author, chat=run.chat, run=run.id, is_answer=True)


async def _begun(
    context: Context, asked: Asked, told: Told, follow_up: Callable[[], Awaitable[AgentMessage | None]]
) -> AgentRun:
    """The agent at work, in the session of the chat, or in a new one when that is gone."""
    tools, on, run, folder = context.tools, context.on, context.run, context.folder
    resumed = context.resumed
    while True:
        text = await asyncio.to_thread(_prompt, tools, on, context.place, resumed, asked, told, run.export)
        (store.run_folder(folder, run.id) / PROMPT).write_text(text, encoding="utf-8")
        request = agent_request(
            message=AgentMessage(text, _pictures(asked)),
            session=None if resumed is None else resumed.session_id,
            model=context.model.id,
            reasoning_effort=run.reasoning_effort,
            workspace=tools.workspace,
            run=naming.run_name(on.id, run.id),
            follow_up=follow_up,
        )
        try:
            agent = await context.intelligence.start(request)
        except VideoProductionError as error:
            if error.reason != "no-such-session" or resumed is None:
                raise
            resumed = None
            continue
        run.goes_on, run.session_id = resumed is not None, agent.session_id
        # Kept right away, so the chat can go on in the session however this run ends.
        store.save_run(folder, run)
        return agent


async def _follow(agent: AgentRun, run: RunRecord, folder: Path, output: RunOutput) -> None:
    """Report what the agent does until it is done."""
    async for event in agent.events():
        if agent.session_id != run.session_id:
            # An agent provider may only name the session once the agent is at work.
            run.session_id = agent.session_id
            store.save_run(folder, run)
        if event.kind == "terminal":
            break
        output.event("agent", agent_events.shown(event), agent_events.kept(event))
        if event.kind == "message":
            output.result.message = event.text
        if event.kind == "usage":
            output.used(agent_events.added(run.usage, event.data))
    ended = await agent.result()
    if ended.error is not None or ended.cancelled:
        why = ended.error or "It was interrupted."
        raise VideoProductionError(
            f"The agent did not finish: {why} What it changed until then is kept.", "agent-failed"
        )


def _prompt(
    tools: Tools, on: OnVideo, place: Place, resumed: RunRecord | None, asked: Asked, told: Told, exports: bool
) -> str:
    if resumed is not None:
        changes: list[str] = []
        if resumed.known.get(on.id) and resumed.finished is not None:
            # A version that is gone, as when the history was cleared, leaves nothing to compare with.
            with contextlib.suppress(VideoProductionError):
                changes = on.changes_since(resumed.known[on.id], resumed.finished)
        return prompting.resume(
            asked,
            told,
            changes,
            is_export_switched=exports != resumed.export,
            is_making_switched=told.makes_with != resumed.makes_with,
        )
    messages = [] if place.chat is None else place.chat.messages
    return prompting.new(asked, told, prompting.earlier(messages, place.runs), tools.workspace)


def _asked(tools: Tools, on: OnVideo, message: Message, folder: Path | None, planned: list[str]) -> Asked:
    """The message as the agent gets it, with pictures of the frames it marks when there is a folder for them. `planned`
    is what the user changed in the plan."""
    marked: list[Path] = []
    if folder is not None and any(each.marks for each in message.references):
        pictures = folder / f"marks-{message.id}"
        pictures.mkdir(exist_ok=True)
        # The marks are in the words as well, which do when the frame cannot be drawn.
        with contextlib.suppress(VideoProductionError):
            marked = tools.draw_marks(message.references, pictures)
    return Asked(
        text=tools.said_in(message),
        pointed=tools.pointed_at(message.references) if message.references else "",
        marked=tuple(marked),
        files=tuple(attached.files(message.files, on.directory)),
        planned=tuple(planned),
    )


def _told(tools: Tools, on: OnVideo, place: Place, exports: bool, makes_with: dict[MediaKind, str]) -> Told:
    video = on.read()
    return Told(
        video=video,
        others=[each for each in tools.list_videos() if each.id != on.id],
        latest=on.latest(video) if exports and on.drawing is not None else None,
        can_look=on.drawing is not None,
        is_named=place.chat is not None and place.chat.is_named,
        makes_with=makes_with,
    )


def _pictures(asked: Asked) -> tuple[Path, ...]:
    """What the agent is shown right away. It opens the other files itself."""
    return (*asked.marked, *(file for file in asked.files if file.suffix.lower() in PICTURE_TYPES))


def _message_in(tools: Tools, run: RunRecord, id: str) -> Message:
    messages = [each for chat in tools.read_chats().chats if chat.id == run.chat for each in chat.messages]
    found = next((each for each in messages if each.id == id), None)
    if found is None:
        raise VideoProductionError("The message is not in the chat any more.", "no-such-message")
    return found


def _steer(
    tools: Tools,
    video: str,
    author: Author,
    chat: str | None,
    text: str,
    references: list[Reference],
    files: list[Path],
) -> None:
    chats.steer(tools, video, text, author, chat, references, files)


def _finished(context: Context, before: KeptVideo, checked: Checked) -> list[ChangedVideo]:
    """Save what the agent changed since `before`."""
    on, run = context.on, context.run
    if not on.is_changed(before.id):
        return []
    is_shared = on.is_shared(before.id)
    author = Author(kind="agent", name=context.model.label)
    after = on.keep_after(run.id, _version_name(on, before.id, run, context.folder), author)
    run.known[on.id] = after.id
    is_new = after.version != before.version
    return [
        ChangedVideo(
            video=on.id,
            title=on.read().document.title,
            before=before.version,
            started_from=before.id,
            version=next(each for each in on.versions().versions if each.id == after.version) if is_new else None,
            with_person=is_shared,
            export=checked.export,
            export_problem=checked.export_problem,
            problems=checked.problems,
        )
    ]


def _picked(request: ProduceVideoRequest, place: Place) -> tuple[str | None, ReasoningEffort | None]:
    """The model and the reasoning effort that are asked for, or else those the chat ran on last; None for neither."""
    last = place.runs[-1] if place.runs else None
    model, effort = request.model, request.reasoning_effort
    if model is None and last is not None:
        model = last.model
    if effort is None and last is not None and last.model == model:
        effort = last.reasoning_effort
    return model, effort


def _let_end(folder: Path, tools: Tools, request: ProduceVideoRequest) -> None:
    """Wait for the run before this one in the chat when its agent is done, and only what it did is still to be saved."""
    if request.new_chat:
        return
    chat = request.chat or next((each.id for each in tools.read_chats().chats), None)
    until = time.monotonic() + ENDING_SECONDS
    while time.monotonic() < until:
        going = store.going(store.load_runs(folder), chat) if chat is not None else []
        if not any(steering.is_closed(store.run_folder(folder, run.id)) for run in going):
            return
        time.sleep(0.1)


def _version_name(on: OnVideo, before: str, run: RunRecord, folder: Path) -> str:
    """What the changes of a run are saved as: what its agent called them, or the first of them when it did not, as when it
    was stopped before."""
    named = naming.version_name(store.run_folder(folder, run.id))
    if named is not None:
        return named
    try:
        changes = on.changes_since(before, run.started)
    except VideoProductionError:
        # What was left halfway through a change may not be a document any more, and is worth keeping all the same.
        return ""
    if not changes:
        return ""
    # Without what of it was changed.
    first, was_changed, _ = changes[0].replace("`", "").rstrip(".").partition(" was changed")
    return f"{first}{was_changed}{', and more' if len(changes) > 1 else ''}"


def _require_arguments(request: ProduceVideoRequest) -> None:
    has_notes = any(mark.note.strip() for each in request.references for mark in each.marks)
    if not request.prompt.strip() and not has_notes:
        raise VideoProductionError("The request is empty. Say what to do in the video.", "bad-arguments")
    if request.chat is not None and request.new_chat:
        raise VideoProductionError(
            "A request goes on in a chat or starts one, not both. Leave out one.", "bad-arguments"
        )
    if request.timeout_seconds is not None and request.timeout_seconds <= 0:
        raise VideoProductionError(
            "An agent cannot work for no time (--timeout-seconds). Use more than 0, or leave it out for no limit.",
            "bad-arguments",
        )
