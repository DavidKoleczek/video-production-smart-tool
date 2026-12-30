"""Top level entry point for the Video Production library."""

from collections.abc import Callable, Generator
import contextlib
import functools
import os
from pathlib import Path

from video_production.capabilities.agent_providers import agent_providers
from video_production.capabilities.app import folders as app_folders
from video_production.capabilities.app import settings as app_settings
from video_production.capabilities.app import windows_app as app_windows_app
from video_production.capabilities.app import workspaces as app_workspaces
from video_production.capabilities.app.app_server import AppServer
from video_production.capabilities.app.showing import Library, Showing, Windows
from video_production.capabilities.assets import assets as assets_module
from video_production.capabilities.assets import files as asset_files
from video_production.capabilities.assets import pictures
from video_production.capabilities.components import components
from video_production.capabilities.exporting import exporting
from video_production.capabilities.feedback import feedback
from video_production.capabilities.feedback import prompt as prompt_module
from video_production.capabilities.media_models import media_models
from video_production.capabilities.planning import edits, planning
from video_production.capabilities.produce_video import activity, chats, naming, produce
from video_production.capabilities.produce_video.agent_setup.checking import Drawing
from video_production.capabilities.produce_video.produce import ProduceVideoRequest
from video_production.capabilities.produce_video.tools import OnVideo, Tools
from video_production.capabilities.recording import input as input_module
from video_production.capabilities.recording import recording, terminal
from video_production.capabilities.recording.recording import Recording, RecordingCamera, RecordingMicrophone
from video_production.capabilities.tools import tools as tools_module
from video_production.capabilities.versions import comparing, versions
from video_production.capabilities.videos import saving
from video_production.capabilities.videos import videos as videos_module
from video_production.capabilities.videos.checking import Around, check_document
from video_production.capabilities.viewing import marks, viewing
from video_production.core import manifest
from video_production.core import skill as skill_module
from video_production.intelligence.interface import Intelligence, installed_models, not_installed
from video_production.schemas import (
    AgentProviders,
    AssetImports,
    AssetListing,
    Author,
    Chat,
    Chats,
    Component,
    ComponentLibrary,
    ExportedVideo,
    ExportListing,
    Filmstrip,
    InstalledTool,
    IntelligenceModels,
    Manifest,
    MediaKind,
    MediaModels,
    Peaks,
    PlanView,
    Problem,
    Prompt,
    ReasoningEffort,
    RecordedFiles,
    RecordingFps,
    RecordingQuality,
    RecordingSources,
    Reference,
    ReferenceListing,
    RunRecord,
    SavedVideo,
    SentInput,
    ToolName,
    ToolRun,
    VersionHistory,
    VersionView,
    Video,
    VideoActivity,
    VideoChanges,
    VideoDocument,
    VideoListing,
    VideoPictures,
    VideoPlan,
    VideoProductionError,
    VideoSummary,
    WebPage,
)
from video_production.shared.documents import document_revision, read_document
from video_production.shared.drawing import PAGE, OpenPage
from video_production.shared.plans import PLAN, plan_data
from video_production.shared.runs import store as run_store
from video_production.shared.runs.runs import Run
from video_production.shared.store import (
    COMPONENTS_FOLDER,
    DATA_FOLDER,
    REFERENCES_FOLDER,
    data_directory,
    resolve_workspace,
    video_directory,
)

# Who a change is by when a caller does not say. A person has the app.
AGENT = Author(kind="agent")


def list_videos(workspace: Path | None = None) -> VideoListing:
    """Every video in the workspace, the one changed last first.

    A video whose document cannot be read is listed with why in `problem`. A workspace with no videos lists as empty.

    Args:
        workspace: The top-level directory of the user's project, whose `.video-production` holds the videos; the
            working directory when None.
    """
    return videos_module.list_videos(workspace)


def create_video(
    title: str,
    width: int = 1920,
    height: int = 1080,
    fps: float = 30,
    plan: bool = False,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VideoSummary:
    """Make a blank video, and save it as its first version.

    It has two visual tracks, `video-1` and `overlay`, and three audio tracks, `voice`, `music`, and `effects`.

    Args:
        title: What it is called. Its id, the name of its folder, is made from it, with a number when that is taken.
        width: The width of the canvas in pixels.
        height: The height of the canvas in pixels.
        fps: Frames a second, from 1 to 240. 23.976, 29.97, 59.94, and 119.88 stand for the exact NTSC rates.
        plan: Whether to start it with a blank plan.
        author: Who made it; an agent when None.
        workspace: The top-level directory of the user's project, whose `.video-production` holds the videos; the
            working directory when None.
    """
    initial = planning.new_plan() if plan else None
    directory = videos_module.create_video(title, width, height, fps, initial, workspace)
    return _created(directory, author, workspace)


def duplicate_video(
    video: str, title: str | None = None, author: Author | None = None, workspace: Path | None = None
) -> VideoSummary:
    """Copy a video, with its files and its own components. The copy has versions and chats of its own.

    Args:
        video: The id of the video, as `list_videos` returns it.
        title: What the copy is called; the video's title and "copy" when None.
        author: Who made the copy; an agent when None.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    directory = videos_module.duplicate_video(video, title, workspace)
    return _created(directory, author, workspace)


def delete_video(video: str, workspace: Path | None = None) -> None:
    """Move a video, with its files and everything the tool keeps for it, to the system's trash."""
    videos_module.delete_video(video, workspace)


def read_video(video: str, workspace: Path | None = None) -> Video:
    """A video's document as it is on disk, with what does not hold together in it.

    The document is `video.json` in `Video.directory`. Editing that file is a way to edit the video: `save_video` and
    an open app merge what they have with what the file says. Raises with reason `bad-document`, naming each place that
    is not right, when it does not have the shape of a document.
    """
    directory = video_directory(video, workspace)
    kept = read_document(directory)
    return Video(
        id=directory.name,
        directory=directory,
        revision=kept.revision,
        document=kept.document,
        problems=_problems(kept.document, directory, workspace),
    )


def save_video(
    video: str,
    document: VideoDocument,
    base: VideoDocument | None = None,
    workspace: Path | None = None,
    author: Author | None = None,
) -> SavedVideo:
    """Keep a video's document, with what others changed in it since `base`.

    When uncommitted changes on disk came from the other side (person vs agent), they are saved as an automatic
    snapshot before this write so neither side's work is folded into the other's. That is so for what a version is worth
    saving for, as with `if_changed` of `save_version`, and not while an agent of `produce_video` works on the video.

    Args:
        video: The id of the video.
        document: The document to keep.
        base: The document it was edited from, as `read_video` returned it. When the file changed since, both changes
            are kept, thing by thing. Where both changed the same thing `document` stands, and its path is in
            `conflicts`. With None, `document` replaces what is there.
        workspace: The top-level directory of the user's project; the working directory when None.
        author: Who made the edit; an agent when None.

    Returns:
        The document as it was kept, and what does not hold together in it, which does not keep it from being saved.
    """
    who = author or AGENT
    directory = video_directory(video, workspace)
    saved = saving.save_document(
        directory,
        document,
        base,
        before_write=lambda rev: versions.before_write(directory, rev, who),
        after_write=lambda rev: versions.after_write(directory, rev, who),
    )
    if who.kind == "person":
        edits.follow(directory, saved.replaced, saved.document)
    return SavedVideo(
        revision=saved.revision,
        document=saved.document,
        conflicts=saved.conflicts,
        problems=_problems(saved.document, directory, workspace),
    )


def check_video(video: str, workspace: Path | None = None) -> list[Problem]:
    """What does not hold together in a video's document, such as clips that overlap, a file that is not there, and a
    param its component does not have. Empty when it all does.

    None of it stops the video from opening. A document that does not have the shape of one raises instead, with reason
    `bad-document`.
    """
    return read_video(video, workspace).problems


def read_plan(video: str, workspace: Path | None = None) -> PlanView:
    """The plan of a video, and what a person changed in it that no agent was told of yet.

    It is `meta.plan` of the document, and is changed there. Raises with reason `no-plan` when there is none, and
    `bad-plan`, naming each place that is not right, when it does not have the shape of one.
    """
    directory = video_directory(video, workspace)
    document = read_document(directory).document
    return planning.read_plan(document, edits.unseen(directory, document))


def create_plan(
    video: str,
    blank: bool = False,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VideoPlan:
    """Give a video that has no plan one, which says what is on its timeline now, and return it.

    It has a section for each scene, which is a marker with a length, or else for each clip at the bottom of the
    picture. Raises with reason `has-plan` when there is a plan already.

    Args:
        video: The id of the video.
        blank: Whether to leave out what is on the timeline. It is blank as well when nothing is.
        author: Who made it; an agent when None.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    document = read_video(video, workspace).document
    if document.meta.get(PLAN) is not None:
        raise VideoProductionError(
            "The video has a plan already. `video-production read-plan` prints it, and it is changed in `meta.plan` of "
            "the document.",
            "has-plan",
        )
    available = list_components(video, workspace).components
    plan = planning.new_plan() if blank else planning.plan_from_timeline(document, available)
    planned = document.model_copy(update={"meta": {**document.meta, PLAN: plan_data(plan)}})
    save_video(video, planned, document, workspace, author)
    return plan


def read_changes(video: str, workspace: Path | None = None) -> VideoChanges:
    """What tells which parts of a video changed on disk: each value changes when that part does. Cheap enough to ask
    for every second."""
    directory = video_directory(video, workspace)
    return VideoChanges(
        document=document_revision(directory),
        assets=assets_module.assets_revision(directory),
        references=assets_module.references_revision(directory),
        components=components.components_revision(video, workspace),
        versions=versions.versions_revision(directory),
        chats=feedback.chats_revision(directory),
        runs=run_store.runs_revision(directory / DATA_FOLDER),
        plan=edits.edits_revision(directory),
    )


def list_assets(video: str, workspace: Path | None = None) -> AssetListing:
    """Every file in a video's `assets`, whoever put it there, with its duration, size, and rate, and every folder.

    A picture's or a video's size is the one it is shown at, so footage a phone took upright is upright. Only files
    that are new or changed since the last listing are read, so listing again is fast.
    """
    return assets_module.list_assets(video, workspace)


def import_assets(
    video: str, paths: list[Path], folder: str | None = None, workspace: Path | None = None
) -> AssetImports:
    """Copy files, and folders of them, from anywhere on the machine into a video's assets.

    Args:
        video: The id of the video.
        paths: The files and folders. A folder comes in under its own name with everything in it that is not hidden.
        folder: The folder in `assets` to put them in, which is made when it is not there; its top when None. One that
            starts with `.references` is among the video's references.
        workspace: The top-level directory of the user's project; the working directory when None.

    Returns:
        The path of each new file in the video's folder, as a clip names it. A name that is taken is numbered. What
        could not come in is in `refused` with why.
    """
    return asset_files.import_assets(video, paths, folder, workspace)


def list_references(video: str, workspace: Path | None = None) -> ReferenceListing:
    """Every reference of a video: what it is to be like or to draw on, which is in `.references` in its folder and is not
    part of it.

    Also what is in the folders elsewhere on the machine that are linked, up to 1000 files of each. `where` of the listing
    says where a file is on disk. The functions for assets take the paths of references too.
    """
    return assets_module.list_references(video, workspace)


def add_references(video: str, paths: list[Path], link: bool = False, workspace: Path | None = None) -> AssetImports:
    """Copy files, and folders of them, from anywhere on the machine into a video's references.

    Args:
        video: The id of the video.
        paths: The files and folders.
        link: Whether to leave the folders where they are, and only have them among the references. A file is refused.
        workspace: The top-level directory of the user's project; the working directory when None.

    Returns:
        The path of each new file, or of each folder that was linked, in the video's folder. A name that is taken is
        numbered. What could not come in is in `refused` with why.
    """
    if link:
        return asset_files.link_folders(video, paths, workspace)
    return asset_files.import_assets(video, paths, REFERENCES_FOLDER, workspace)


def create_asset_folder(video: str, path: str, workspace: Path | None = None) -> str:
    """Make a folder in a video's assets, such as `assets/interviews`, or its references, and return its path."""
    return asset_files.create_asset_folder(video, path, workspace)


def move_asset(
    video: str,
    path: str,
    to: str,
    numbered: bool = False,
    workspace: Path | None = None,
    author: Author | None = None,
) -> str:
    """Rename or move a file or a folder of a video's assets or references, and have everything in its document that names
    it follow. What the document names cannot move to the references. A linked folder can only be renamed.

    Args:
        video: The id of the video.
        path: Its path in the video's folder, such as `assets/city.mp4`.
        to: The path to give it. A file keeps its extension, which can be left out. One that ends in a slash is a
            folder to move it into.
        numbered: When `to` is taken, use the next free path like it, such as `assets/city (2).mp4`; refused otherwise.
        workspace: The top-level directory of the user's project; the working directory when None.
        author: Who moved it; an agent when None.

    Returns:
        The path it has now.
    """
    moved = asset_files.move_asset(video, path, to, numbered, workspace)
    directory = video_directory(video, workspace)
    versions.after_write(directory, document_revision(directory), author or AGENT)
    return moved


def copy_asset(video: str, path: str, to: str, numbered: bool = False, workspace: Path | None = None) -> str:
    """Copy a file or a folder of a video's assets or references, taking the arguments of `move_asset`.

    The document stays as it is, so the clips that play it go on playing the one it was copied from. What is hidden in a
    folder is left out.

    Returns:
        The path of the copy.
    """
    return asset_files.copy_asset(video, path, to, numbered, workspace)


def delete_asset(video: str, path: str, workspace: Path | None = None) -> None:
    """Move a file or a folder of a video's assets or references to the system's trash. The clips that play it stay, and
    are listed as problems until they play something else. A linked folder is only taken off the references."""
    asset_files.delete_asset(video, path, workspace)


def read_filmstrip(video: str, path: str, workspace: Path | None = None) -> Filmstrip:
    """Frames of one of a video's files, evenly spaced and side by side in one picture, which is `file` in
    `.agents/cache` in the video's folder. It is made once, and again when the file changes."""
    return pictures.read_filmstrip(video, path, workspace)


def read_thumbnail(video: str, path: str, at: float = 0, height: int = 72, workspace: Path | None = None) -> Path:
    """The frame at `at` seconds in one of a video's files, or a picture, at most `height` pixels high, as a file. It is
    made once, and again when the file changes."""
    return pictures.read_thumbnail(video, path, at, height, workspace)


def read_peaks(video: str, path: str, workspace: Path | None = None) -> Peaks:
    """How loud one of a video's files is over time: `rate` values a second, each from 0 to 1. Raises with reason
    `no-sound` for a file without any."""
    return pictures.read_peaks(video, path, workspace)


def read_sound(
    video: str, path: str, start: float, length: float, workspace: Path | None = None, speed: float = 1
) -> bytes:
    """`length` seconds of the sound of one of a video's files, from its second `start` on, as a WAV. At another `speed`
    than 1 it is as a clip plays it at that: shorter or longer, with the same pitch. Raises with reason `no-sound` for a
    file without any."""
    return pictures.read_sound(video, path, start, length, workspace, speed)


async def produce_video(
    video: str,
    prompt: str,
    references: list[Reference] | None = None,
    files: list[Path] | None = None,
    chat: str | None = None,
    new_chat: bool = False,
    new_session: bool = False,
    model: str | None = None,
    reasoning_effort: ReasoningEffort | None = None,
    timeout_seconds: float | None = None,
    export: bool | None = None,
    author: Author | None = None,
    detach: bool = False,
    intelligence: Intelligence | None = None,
    workspace: Path | None = None,
) -> Run:
    """Have an agent do what `prompt` asks for in a video, and return its run once it is going.

    The request is a message in a chat about the video, and goes on in the session of the one before it there, so the
    agent remembers that. It is told what changed in the video since. Agents in different chats work at once, and one at a
    time changes the same video.

    The agent changes the video's document and its own components as an agent from outside does, so an open app shows its
    work as it goes, and can look at what it made. What was in no version is kept as an automatic one before it starts,
    and what it changed as one named after the request, by the model, however the run ends. Once it says it is done, the
    video is checked and exported, and the agent is told, once, of what that finds.

    `Run.events` has what happens as it happens, `Run.steer` sends the agent a message meanwhile, `Run.cancel` stops it,
    and `Run.result` waits for its end. It is in the video's `.agents/runs`. Raises with reason `already-running` while
    the agent of the chat is at work, `not-installed` without an agent provider, `no-such-chat`, `no-such-file`, and
    `bad-arguments`. What goes wrong later ends the run with `RunResult.error`.

    Args:
        video: The id of the video whose chat it is in. The agent can change others of the workspace too, when the
            request asks for it.
        prompt: What to do.
        references: What in the video it is about, such as clips and marked frames.
        files: Files for the agent to look at, such as a style to follow. They do not go in the video's assets.
        chat: The id of the chat, as `read_chats` returns it; the one written in last when None.
        new_chat: Whether to start a new chat.
        new_session: Whether to start a new session in the chat, whose agent is told what was said in it.
        model: The model the agent runs on, one of `list_intelligence_models`; when None, the one the chat ran on last, or
            the first there is. One of another agent provider than the chat ran on starts a new session.
        reasoning_effort: How much it reasons, of what the model takes; as before in the chat, or the model's own default,
            when None.
        timeout_seconds: How long it may take; no limit when None.
        export: Whether to export the video once it is done, to `<title>-latest.mp4` in its `exports`, in place of the
            last one; as the app's settings have it when None. It is done on a computer that `export_video`
            runs on.
        author: Who asks; an agent when None.
        detach: Whether to run it in a process of its own, which goes on when this one ends.
        intelligence: What runs the agent; the one for the model when None. A detached run takes none.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    request = ProduceVideoRequest(
        video=video,
        prompt=prompt,
        references=references or [],
        files=files or [],
        chat=chat,
        new_chat=new_chat,
        new_session=new_session,
        model=model,
        reasoning_effort=reasoning_effort,
        timeout_seconds=timeout_seconds,
        export=export,
        author=author or AGENT,
        workspace=resolve_workspace(workspace),
    )
    tools = _produce_tools(video, workspace)
    if detach:
        return await produce.detached(request, tools)
    return await produce.start(request, tools, intelligence)


def preview_prompt(
    video: str,
    prompt: str,
    references: list[Reference] | None = None,
    files: list[Path] | None = None,
    chat: str | None = None,
    new_chat: bool = False,
    new_session: bool = False,
    model: str | None = None,
    export: bool | None = None,
    workspace: Path | None = None,
) -> Prompt:
    """What the agent of `produce_video` would be told with the same arguments, without starting it."""
    request = ProduceVideoRequest(
        video=video,
        prompt=prompt,
        references=references or [],
        files=files or [],
        chat=chat,
        new_chat=new_chat,
        new_session=new_session,
        model=model,
        export=export,
        workspace=resolve_workspace(workspace),
    )
    return Prompt(text=produce.preview_prompt(request, _produce_tools(video, workspace)))


def steer_video(
    video: str,
    message: str,
    chat: str | None = None,
    references: list[Reference] | None = None,
    files: list[Path] | None = None,
    author: Author | None = None,
    workspace: Path | None = None,
) -> RunRecord:
    """Send a message to an agent that is at work, from any process, and return its run. The agent takes it in as soon as
    it can, and goes on.

    Raises with reason `not-running` when none is at work in the chat, or it is done by then.

    Args:
        video: The id of the video whose chat it is in.
        message: What it says.
        chat: The id of the chat; that of the only agent at work on the video when None.
        references: What in the video it is about.
        files: Files for the agent to look at.
        author: Who wrote it; an agent when None.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    tools = _produce_tools(video, workspace)
    return chats.steer(tools, video, message, author or AGENT, chat, references or [], files or [])


def cancel_video(video: str, chat: str | None = None, workspace: Path | None = None) -> RunRecord:
    """Ask an agent that is at work, from any process, to stop, and return its run, which ends a moment later. What it
    changed until then is kept as a version. With no `chat` it is the only agent at work on the video."""
    return chats.cancel(video_directory(video, workspace) / DATA_FOLDER, chat)


def read_video_activity(video: str, after: str | None = None, workspace: Path | None = None) -> VideoActivity:
    """What the agents of a video's chats did: every run, and what happened in each. With `after`, the cursor of an
    earlier call, only what happened since."""
    return activity.read_activity(video_directory(video, workspace) / DATA_FOLDER, after)


def name_version(name: str, workspace: Path | None = None) -> str:
    """Name the version that the changes of the agent that runs this are saved as once it is done, and return the name.

    Named again, it has the last one. Raises with reason `no-run` outside of a run of `produce_video`.
    """
    run = naming.own_run()
    return naming.name_version(run_store.run_folder(video_directory(run.video, workspace) / DATA_FOLDER, run.id), name)


def list_agent_providers() -> AgentProviders:
    """Each agent provider that can run the agents of `produce_video`, whether it is installed, and whether and how it is
    signed in.

    The runtime of each that is installed is started and asked, which takes a second or two. Whose account it is is left
    out.
    """
    return agent_providers.list_agent_providers()


def list_intelligence_models() -> IntelligenceModels:
    """The models `produce_video` can run an agent on here, and how to install an agent provider when there are none."""
    models = installed_models()
    return IntelligenceModels(models=models, problem=None if models else str(not_installed()))


def list_media_models(checked: bool = True) -> MediaModels:
    """The models agents of `produce_video` can make pictures and sound effects with, which are those of Image Design and
    Audio Production, and the one of each kind they use until the person picks one in the app's settings.

    Args:
        checked: Whether to look which of them are set up here, which takes a few seconds.
    """
    return media_models.list_media_models(checked)


def list_exports(video: str, workspace: Path | None = None) -> ExportListing:
    """The files that were exported of a video, and what `export_video` calls the next."""
    return exporting.list_exports(read_video(video, workspace))


def export_video(
    video: str,
    name: str | None = None,
    replace: bool = True,
    size: int | None = None,
    fps: float | None = None,
    quality: RecordingQuality = "high",
    start: float = 0,
    end: float | None = None,
    on_progress: Callable[[float], None] | None = None,
    on_download: Callable[[ToolName], None] | None = None,
    workspace: Path | None = None,
) -> ExportedVideo:
    """Make an MP4 of a video, just as the app plays it, and return it once it is in the video's `exports` folder.

    Every frame is drawn by a hidden browser, with the code that draws it in the app. It is of the video as it is on disk
    when it starts, and may be edited meanwhile. Raises with reason `video-has-problems` when `check_video` finds any or
    something cannot be drawn, `empty-video` when there is nothing in it, `in-use` when the file to replace is open in
    another program, `bad-name`, `bad-arguments`, `export-failed`, or what `setup_tools` raises.

    Args:
        video: The id of the video.
        name: What to call the file; the video's title when None.
        replace: Whether it takes the place of the last export of that name, which stays until this one is done. The
            next free name like it is used when False, and when another program opened that one meanwhile.
        size: How many pixels the shorter side has, such as 2160 for 4K; that of the canvas when None. Text and whatever
            else is drawn is as sharp as that allows, also when it is larger than the canvas. The longer side has at most
            4096.
        fps: The frames a second; the video's own when None.
        quality: How much of the picture is kept, as in `start_recording`.
        start: The second of the video to start at.
        end: The second to end at; the end of the video when None.
        on_progress: Called with how much is done, from 0 to 1, again and again, and first once all that was asked for is
            known to be possible. What it raises ends the export, and nothing is left of it.
        on_download: Called with `agent-browser`, which has the hidden browser, before it is downloaded.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    return exporting.export_video(
        read_video(video, workspace),
        list_components(video, workspace).components,
        list_assets(video, workspace).assets,
        _drawing_page(workspace, on_download),
        name=name,
        replace=replace,
        size=size,
        fps=fps,
        quality=quality,
        start=start,
        end=end,
        on_progress=on_progress,
    )


def view_video(
    video: str,
    at: list[float] | None = None,
    start: float = 0,
    end: float | None = None,
    fps: float | None = None,
    clip: str | None = None,
    cuts: bool = False,
    size: int | None = None,
    separate: bool = False,
    version: str | None = None,
    on_download: Callable[[ToolName], None] | None = None,
    workspace: Path | None = None,
) -> VideoPictures:
    """Draw frames of a video just as the app and an export show them, as pictures in its cache, and return where they
    are.

    By default it is one sheet with a frame from the middle of each clip, and more from long ones, 24 in all at most.
    A video with a problem is drawn around it, and the problem is in `VideoPictures.problems`. Raises with reason
    `empty-video` when there is nothing in it, `bad-arguments`, `view-failed`, or what `setup_tools` raises.

    Args:
        video: The id of the video.
        at: The seconds to draw the frames of, in place of everything below up to `size`.
        start: The second to start at.
        end: The second to end at; the end of the video when None.
        fps: How many frames a second to draw, such as 6 to judge how something moves. At most 96 are drawn at once.
        clip: The id of a clip, for 8 frames spread over it, or `fps`, in place of `start` and `end`.
        cuts: Whether to draw the frames on both sides of each moment a clip starts or ends at.
        size: How many pixels the shorter side of each frame has; as large as fits on one sheet when None.
        separate: Whether each frame is a file of its own, with nothing written under it.
        version: The id of the version to draw; the video as it is now when None. The files in its assets are those of
            now.
        on_download: Called with `agent-browser`, which has the hidden browser, before it is downloaded.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    read, own = read_video(video, workspace), None
    if version is not None:
        folder = versions.unpack_version(video, version, workspace)
        document = versions.read_version(video, version, workspace).document
        own = folder / COMPONENTS_FOLDER
        read.document, read.problems = document, _problems(document, read.directory, workspace, own)
    return viewing.view_video(
        read,
        components.list_components(video, workspace, own).components,
        list_assets(video, workspace).assets,
        _drawing_page(workspace, on_download),
        at=at,
        start=start,
        end=end,
        fps=fps,
        clip=clip,
        cuts=cuts,
        size=size,
        separate=separate,
        own=None if own is None else f"{own.parent.name}/{own.name}",
    )


def view_assets(
    video: str,
    paths: list[str],
    at: list[float] | None = None,
    start: float = 0,
    end: float | None = None,
    fps: float | None = None,
    size: int | None = None,
    separate: bool = False,
    workspace: Path | None = None,
) -> VideoPictures:
    """Take frames of files in a video's assets or references, footage and pictures, as `view_video` does of the video, and
    return where they are. A file outside of them, such as one attached to a message, goes by its whole path.

    By default it is one sheet with up to 24 frames spread evenly over the files, at least 3 of each that is footage. Raises
    with reason `no-picture` for a file that has none, and `bad-arguments`.

    Args:
        video: The id of the video.
        paths: The files, such as `assets/city.mp4`.
        at: The seconds in each to take the frames of, in place of the next three.
        start: The second in each to start at.
        end: The second in each to end at; its end when None.
        fps: How many frames a second to take. At most 96 are taken at once.
        size: How many pixels the shorter side of each frame has; as large as fits on one sheet when None.
        separate: Whether each frame is a file of its own, with nothing written under it.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    directory = video_directory(video, workspace)
    return viewing.view_assets(
        directory,
        [assets_module.asset(assets_module.asset_named(path, directory, anywhere=True), directory) for path in paths],
        lambda path, moment, height: pictures.read_thumbnail(video, path, moment, height, workspace, anywhere=True),
        at=at,
        start=start,
        end=end,
        fps=fps,
        size=size,
        separate=separate,
    )


def list_recording_sources() -> RecordingSources:
    """The windows, monitors, microphones, and cameras of this computer that `start_recording` can record. Raises with
    reason `cannot-record-here` on a computer it cannot record."""
    return recording.list_recording_sources()


def read_recording_picture(window: str | None = None, monitor: int | None = None) -> bytes | None:
    """What a window, by its id, or a monitor, by its number, shows now, as a PNG at most 320 by 180 pixels; None when it
    cannot be drawn, as when it is minimized."""
    return recording.read_recording_picture(window, monitor)


def open_recording_window(window: str) -> None:
    """Open a window that is minimized, named as for `start_recording`, behind all others and without focus, so it has a
    picture. `start_recording` does so by itself. Raises with reason `window-minimized` when it does not open."""
    recording.open_recording_window(window)


def open_recording_camera(camera: str) -> RecordingCamera:
    """Turn a camera on, named as for `start_recording`, so it can be seen before it is recorded and a recording with it
    starts sooner. Nothing is recorded yet.

    Returns at once. `RecordingCamera.picture` has what it shows, as a JPEG at most 320 by 180 pixels, and is None until
    it is on; it raises with reason `camera-unavailable` when it does not work. Pass the camera to `start_recording` to
    record it, or turn it off with `RecordingCamera.close`. It goes off as well when the program that turned it on ends.
    """
    return recording.open_recording_camera(camera)


def open_recording_microphone(microphone: str) -> RecordingMicrophone:
    """Listen to a microphone, named as for `start_recording`, so how loud it is can be seen before it is recorded.
    Nothing it hears is kept.

    `RecordingMicrophone.level` has the loudest it was since that was last asked, from 0 to 1 as in
    `RecordingProgress`, until `RecordingMicrophone.close`. It can be recorded meanwhile. Raises with reason
    `microphone-unavailable` when it does not work, here and in `level`.
    """
    return recording.open_recording_microphone(microphone)


def start_recording(
    video: str,
    windows: list[str] | None = None,
    monitors: list[int] | None = None,
    name: str | None = None,
    sound: bool = True,
    microphone: str | None = None,
    camera: str | RecordingCamera | None = None,
    duration_seconds: float | None = None,
    quality: RecordingQuality = "high",
    fps: RecordingFps = 60,
    size: int | None = None,
    shrink: bool = False,
    detach: bool = False,
    workspace: Path | None = None,
    web: str | None = None,
    pointer: bool = True,
) -> Recording:
    """Start recording windows, monitors, a camera, and a microphone, any of them or all together, or a page of a hidden
    browser, and return the recording once it is going.

    `Recording.stop` ends it, and returns its files once they are in the video's `assets/recordings`: an MP4 for each
    window, monitor, and camera, and a FLAC for a microphone, which all start at the same moment. The document stays as
    it is. `Recording.progress` has how far it has come. Closing a window ends its file, while the others go on. A
    recording is saved as well when every window and monitor in it has ended, and when the program that started it ends,
    unless it is detached.

    Args:
        video: The id of the video.
        windows: The windows to record, each by its id as `list_recording_sources` has it, or by its title, its
            program's name, or a part of either that no other window has. Others may cover them. One that is
            minimized is opened behind the others, and is black in its file while it is minimized later.
        monitors: The monitors to record, by their numbers, with or without windows.
        name: What to call the file; `recording` when None. Several go in a folder of that name, each called after what
            is in it, such as `monitor-1`. When it is taken, the next free one like it is used.
        sound: Whether to record sound: with a window what its program plays, and with the first monitor what every
            program does. It is recorded at full level, also while the computer is turned down or muted.
        microphone: The microphone to record, by its id as `list_recording_sources` has it, its name, or a part of that
            no other has; `default` for the system's default, and None for none.
        camera: The camera to record, named in the same way, or one that `open_recording_camera` turned on; `default`
            for the first there is, and None for none.
        duration_seconds: How long to record; until it is stopped when None.
        quality: How much of the picture is kept: `high` looks like the screen, `highest` also when it is enlarged
            later, at about twice the size, and `smaller` loses a little, at less than half of it.
        fps: The frames a second, 60 or 30.
        size: How many pixels the shorter side of each picture has at most, such as 1080, which makes a larger one
            smaller; its full size when None.
        shrink: Whether to make the files several times smaller once the recording is over, at a small loss that goes by
            `quality`. It takes a powerful computer about two thirds as long as a 4K recording was, and the files are
            not there until it is done.
        detach: Whether it goes on when the program that started it ends, until `stop_recording`. A video has one such
            recording at a time.
        workspace: The top-level directory of the user's project; the working directory when None.
        web: The session of `agent-browser` whose page to record, by itself: the tab it is on now. The video is twice as
            large as the page, up to 4096 pixels, and as sharp.
        pointer: Whether the mouse pointer is in the picture.
    """
    return recording.start_recording(
        video,
        windows,
        monitors,
        name,
        sound,
        microphone,
        camera,
        duration_seconds,
        quality,
        fps,
        size,
        shrink,
        detach,
        workspace,
        page=None if web is None else lambda: tools_module.open_page(web),
        pointer=pointer,
        run=os.environ.get(naming.RUN_VARIABLE, ""),
    )


def stop_recording(video: str, workspace: Path | None = None) -> RecordedFiles:
    """End the recording of a video that was started with `detach`, by any program, and return its files once they are
    saved, as `Recording.stop` does.

    One that has ended by itself gives its files too, and `ended_by` says why it did. Files are given once. Raises with
    reason `no-recording` when there are none to give.
    """
    return recording.stop_recording(video, workspace)


def record_terminal(
    video: str,
    tape: Path,
    name: str | None = None,
    on_download: Callable[[ToolName], None] | None = None,
    workspace: Path | None = None,
) -> RecordedFiles:
    """Record a terminal that nobody sees while it does what a script, called a tape, says, and return the file once it is
    in the video's `assets/recordings`, an MP4 without sound.

    It takes as long as the tape does, and a fraction of that to make the file. `skill("record-terminal")` says how to
    write one. VHS, which does it, is downloaded when it is not there yet. Raises with reason `tape-failed` when
    something in the tape is wrong, or did not come when it waited for it, and as `setup_tools` does.

    Args:
        video: The id of the video.
        tape: The script. Paths in it are relative to the working directory.
        name: What to call the file; as the tape when None. When it is taken, the next free one like it is used.
        on_download: Called with `vhs` before it is downloaded.
        workspace: The top-level directory of the user's project; the working directory when None.
    """

    def run_vhs(arguments: list[str], environment: dict[str, str]) -> ToolRun:
        return tools_module.run_tool("vhs", arguments, True, on_download, environment)

    return terminal.record_terminal(video, tape, run_vhs, name, workspace)


def send_input(window: str, steps: list[str], real: bool = False, idle_seconds: float = 20) -> SentInput:
    """Press keys and use the mouse in one window, such as that of a game, and return once all of it is done.

    By default the window may be covered, and the mouse and the keyboard stay the person's. What is pressed then stays
    down for that window until a later step, also of another call, lets go of it. Raises with reason `bad-arguments`
    before anything is done when a step is none, `no-such-window`, `window-closed`, or `window-refused` when its program
    runs as administrator. All is let go of when it raises.

    Args:
        window: The window, named as for `start_recording`. One that is minimized is opened behind the others.
        steps: What to do, one after the other: `down:<key>`, `up:<key>`, `tap:<key>`, `hold:<key>:<seconds>`, `click`,
            `click:<button>`, `move:<x>:<y>`, `move:<x>:<y>:<seconds>`, `scroll:<clicks>`, and `wait:<seconds>`. A place is
            a share of the window's width and height. `skill("send-input")` has the names of the keys.
        real: Whether to use the mouse and the keyboard of the computer, with the window in front. Nothing stays down
            afterwards. Raises with reason `interrupted` when somebody touches them or another window comes to the front.
        idle_seconds: How long nobody may have touched them before it starts with `real`, unless nobody has since an
            earlier call. Raises with reason `computer-in-use` when that did not come within another minute.
    """
    return input_module.send_input(window, steps, real, idle_seconds)


def setup_tools(
    tools: list[ToolName] | None = None, on_download: Callable[[ToolName], None] | None = None
) -> list[InstalledTool]:
    """Download the programs `run_tool` runs, unless they are there, and return them.

    `run_tool` does so by itself, so this only spares the wait then. Raises with reason `not-downloaded` when one cannot
    be downloaded, and `cannot-run-here` when one is named that this computer cannot run.

    Args:
        tools: The ones to download; when None, all that this computer can run.
        on_download: Called with the name of each before it is downloaded.
    """
    return tools_module.setup_tools(tools, on_download)


def run_tool(
    tool: ToolName,
    arguments: list[str],
    capture: bool = False,
    on_download: Callable[[ToolName], None] | None = None,
) -> ToolRun:
    """Run a program that operates what is to be recorded, and return its exit code once it is done: `agent-browser` for
    web pages, or `cua-driver` for the windows of desktop apps. `vhs` is what `record_terminal` runs.

    It is downloaded when it is not there yet. `skill`, with the name of the tool, says where its own guide is. Raises
    with reason `refused` when it is not run with something in `arguments`, and as `setup_tools` does.

    Args:
        tool: The one to run.
        arguments: What it is run with, as in a terminal.
        capture: Whether to return what it prints, instead of letting it print, and read, as this program does.
        on_download: Called with its name before it is downloaded.
    """
    return tools_module.run_tool(tool, arguments, capture, on_download)


def list_components(video: str | None = None, workspace: Path | None = None) -> ComponentLibrary:
    """The components a video can use: titles, scenes, effects, and transitions, each with what can be set on it.

    A component is a folder with a `component.json` and its code. Those with a ref that starts with `builtin/` come with
    the tool, `shared/` are in `.video-production/components` for every video in the workspace, and `local/` are in the
    video's own `components`. One that cannot be used is listed with why in `problem`.

    Args:
        video: The id of the video; only the components every video can use when None.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    return components.list_components(video, workspace)


def copy_component(video: str, ref: str, name: str | None = None, workspace: Path | None = None) -> Component:
    """Copy a component into a video as its own, titled `name`, to change without changing the one it came from. The
    clips that use the first still do."""
    return components.copy_component(video, ref, name, workspace)


def list_versions(video: str, workspace: Path | None = None) -> VersionHistory:
    """Every version of a video, oldest first, the forks they are on, the one being worked on, and whether the video has
    changes that are in no version."""
    return versions.list_versions(video, workspace)


def save_version(
    video: str,
    label: str = "",
    author: Author | None = None,
    workspace: Path | None = None,
    if_changed: bool = False,
) -> VersionHistory:
    """Keep a video as it is now, its document and its own components, as the newest version of the fork being worked
    on.

    The files in its assets are not kept with a version, so one that is deleted or replaced is missing or different in
    earlier versions too.

    Args:
        video: The id of the video.
        label: What the version is called; its number when empty.
        author: Who made it; an agent when None.
        workspace: The top-level directory of the user's project; the working directory when None.
        if_changed: Only save when the timeline, the video's own components, or its plan differs from the newest version
            of the current fork, and not for another title or moved asset links in the plan alone.
    """
    who = author or AGENT
    history = versions.save_version(video, label, who, workspace, if_changed=if_changed)
    # An agent names what it saves once it is done, and then the video is as the plan says.
    if who.kind == "agent" and label:
        edits.forget(video_directory(video, workspace))
    return history


def discard_changes(video: str, workspace: Path | None = None) -> VersionHistory:
    """Remove uncommitted changes to a video's timeline and its own components, returning to the newest version of the
    current fork without creating a new version. Its title and its plan stay as they are."""
    return versions.discard_changes(video, workspace)


def read_version(video: str, version: str, workspace: Path | None = None) -> VersionView:
    """A version of a video, by its id as `list_versions` returns it, with the document as it was."""
    return versions.read_version(video, version, workspace)


def restore_version(
    video: str, version: str, author: Author | None = None, workspace: Path | None = None
) -> VersionHistory:
    """Make a video what it was in a version, as a new version on top of the fork being worked on.

    No version is lost, and changes that are in none are kept as an automatic version first.
    """
    history = versions.restore_version(video, version, author or AGENT, workspace)
    edits.forget(video_directory(video, workspace))
    return history


def fork_version(
    video: str, name: str, version: str | None = None, author: Author | None = None, workspace: Path | None = None
) -> VersionHistory:
    """Start another fork of a video, to try a direction and be able to come back, and work on it.

    Args:
        video: The id of the video.
        name: What the fork is called.
        version: The version it starts from; the video as it is now when None. Changes that are in no version are kept
            as an automatic one first.
        author: Who made it; an agent when None.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    history = versions.fork_version(video, name, author or AGENT, version, workspace)
    if version is not None:
        edits.forget(video_directory(video, workspace))
    return history


def switch_fork(video: str, fork: str, author: Author | None = None, workspace: Path | None = None) -> VersionHistory:
    """Work on another fork of a video, by its id, with the video as it was in the newest version there. Changes that are
    in no version are kept as an automatic one on the fork they were made on first."""
    history = versions.switch_fork(video, fork, author or AGENT, workspace)
    edits.forget(video_directory(video, workspace))
    return history


def rename_fork(video: str, fork: str, name: str, workspace: Path | None = None) -> VersionHistory:
    """Call a fork of a video something else. Its id stays."""
    return versions.rename_fork(video, fork, name, workspace)


def read_chats(video: str, workspace: Path | None = None) -> Chats:
    """The chats about a video, the one written in last first. No version has them, so they stay when one is restored."""
    return feedback.read_chats(video, workspace)


def send_message(
    video: str,
    text: str,
    chat: str | None = None,
    references: list[Reference] | None = None,
    author: Author | None = None,
    workspace: Path | None = None,
) -> Chats:
    """Add a message to a chat about a video, without having an agent answer it, as `produce_video` does. `read_prompt`
    has it for one from outside.

    Args:
        video: The id of the video.
        text: What it says.
        chat: The id of the chat; a new one, titled after the message, when None.
        references: What in the video it is about.
        author: Who wrote it; an agent when None.
        workspace: The top-level directory of the user's project; the working directory when None.
    """
    feedback.send_message(video, text, author or AGENT, chat, references, workspace=workspace)
    return feedback.read_chats(video, workspace)


def rename_chat(name: str, video: str | None = None, chat: str | None = None, workspace: Path | None = None) -> Chat:
    """Give a chat about a video another name.

    Without `video` and `chat`, in a command that an agent of `produce_video` runs, it is the agent's own chat, which it
    names only when nobody has yet.
    """
    if video is not None and chat is not None:
        return feedback.rename_chat(video, chat, name, workspace=workspace)
    run = naming.own_run()
    folder = video_directory(run.video, workspace) / DATA_FOLDER
    own = next((each.chat for each in run_store.load_runs(folder) if each.id == run.id), None)
    return feedback.rename_chat(run.video, own or "", name, only_unnamed=True, workspace=workspace)


def delete_chat(video: str, chat: str, workspace: Path | None = None) -> Chats:
    """Delete a chat about a video, by its id, with what its agent did, and return those left. The video and its versions
    stay as they are. Raises with reason `already-running` while its agent is at work."""
    folder = data_directory(video_directory(video, workspace))
    if run_store.going(run_store.load_runs(folder), chat):
        raise VideoProductionError(
            "The agent of this chat is at work. Stop it with cancel_video (cancel-video) first.", "already-running"
        )
    left = feedback.delete_chat(video, chat, workspace)
    run_store.delete_runs(folder, chat)
    return left


def read_prompt(video: str, chat: str, message: str, workspace: Path | None = None) -> Prompt:
    """A message of a chat as text for an agent that sees neither the app nor the video: what it says, where the video
    is, and each thing it points at with its ids, its times in seconds and frames, what it plays, and what was drawn on
    the frame in words."""
    return prompt_module.read_prompt(video, chat, message, workspace)


def app_server(workspace: Path | None = None) -> AppServer:
    """The app: an editor for the videos of a workspace, in a browser page on this machine.

    `AppServer.open` serves it, and `AppServer.close` stops it. It shows the videos in `AppServer.workspace`, which the
    person switches in it, and first the one of them they had open last. What they do in it calls the functions of this
    library, and what others change on disk shows in it within a second or so. On Windows, the hotkey in its settings
    starts and stops a recording in any program while it is open.

    How the person set up the app, such as its theme and pane sizes, is theirs in every workspace, kept in
    `app-settings.json` in their config directory, with the workspaces opened in it in `app-workspaces.json` beside it.
    Where they left a video is kept in `.agents/view.json` in its folder, and the message they are writing about it in
    `.agents/draft.json`.

    Args:
        workspace: The top-level directory of the user's project, whose `.video-production` holds the videos. When
            omitted, the one opened last that is still a folder, or none until one is picked in the app.
    """
    library = Library(
        list_videos=list_videos,
        create_video=create_video,
        create_plan=create_plan,
        duplicate_video=duplicate_video,
        delete_video=delete_video,
        read_video=read_video,
        save_video=save_video,
        read_changes=read_changes,
        first_picture=videos_module.first_picture,
        list_assets=list_assets,
        list_references=list_references,
        add_references=add_references,
        import_assets=import_assets,
        incoming_asset=asset_files.incoming,
        read_asset=assets_module.asset,
        create_asset_folder=create_asset_folder,
        move_asset=move_asset,
        copy_asset=copy_asset,
        delete_asset=delete_asset,
        read_filmstrip=read_filmstrip,
        read_thumbnail=read_thumbnail,
        read_attachment_picture=functools.partial(pictures.read_thumbnail, anywhere=True),
        asset_kinds=assets_module.KINDS,
        read_peaks=read_peaks,
        read_sound=read_sound,
        list_exports=list_exports,
        export_video=export_video,
        list_recording_sources=list_recording_sources,
        read_recording_picture=read_recording_picture,
        open_recording_window=open_recording_window,
        open_recording_camera=open_recording_camera,
        open_recording_microphone=open_recording_microphone,
        start_recording=start_recording,
        list_components=list_components,
        copy_component=copy_component,
        builtin_components=components.LIBRARY,
        list_versions=list_versions,
        save_version=save_version,
        discard_changes=discard_changes,
        read_version=read_version,
        restore_version=restore_version,
        fork_version=fork_version,
        switch_fork=switch_fork,
        rename_fork=rename_fork,
        read_chats=read_chats,
        send_message=send_message,
        rename_chat=rename_chat,
        delete_chat=delete_chat,
        read_prompt=read_prompt,
        list_intelligence_models=list_intelligence_models,
        list_media_models=list_media_models,
        produce_video=produce_video,
        steer_video=steer_video,
        cancel_video=cancel_video,
        read_video_activity=read_video_activity,
    )
    windows = Windows(app_folders.choose_files, app_folders.choose_folder, app_folders.show_in_file_manager)
    return AppServer(
        Showing(
            workspace,
            library,
            windows,
            app_settings.settings_path(),
            app_workspaces.workspaces_path(),
            app_windows_app.take_address(),
        )
    )


def load_manifest() -> Manifest:
    """The tool's manifest as structured data, read from the SMART_TOOL.md shipped inside the package."""
    return manifest.load_manifest()


def skill(capability: str | None = None) -> str:
    """The tool's skill, or the named capability's own skill, wrapped so a reader knows where the tool's files are."""
    return skill_module.skill(capability)


def version() -> str:
    """The installed package's version, from its metadata."""
    return skill_module.version()


def _created(directory: Path, author: Author | None, workspace: Path | None) -> VideoSummary:
    versions.save_version(directory.name, versions.FIRST_LABEL, author or AGENT, workspace)
    return videos_module.summary_of(directory)


def _picked_commands() -> dict[MediaKind, str]:
    """The command for each kind of thing that the person picked a model for in the app."""
    picked = app_settings.read_app_settings(app_settings.settings_path()).media_models
    return {kind: media_models.command_for(kind, id) for kind, id in picked.items()}


def _produce_tools(video: str, workspace: Path | None) -> Tools:
    """What a run of an agent does with videos, and with the chats of the one it is for."""

    def draw_marks(references: list[Reference], folder: Path) -> list[Path]:
        read = read_video(video, workspace)

        def view(sequence: str, at: list[float]) -> VideoPictures:
            # A frame of a sequence is drawn as if that were the whole video.
            read.document.main = sequence
            available = list_components(video, workspace).components
            files = list_assets(video, workspace).assets
            return viewing.view_video(read, available, files, _drawing_page(workspace, None), at=at, separate=True)

        return marks.draw_marks(references, read.document.fps, view, folder)

    return Tools(
        workspace=resolve_workspace(workspace),
        on=lambda id: _on_video(id, workspace),
        list_videos=lambda: list_videos(workspace).videos,
        read_chats=lambda: read_chats(video, workspace),
        send_message=functools.partial(feedback.send_message, video, workspace=workspace),
        said_in=prompt_module.said_in,
        pointed_at=lambda references: prompt_module.pointed_at(references, video_directory(video, workspace)),
        draw_marks=draw_marks,
        exports=lambda: app_settings.read_app_settings(app_settings.settings_path()).export_when_done,
        makes_with=_picked_commands,
        close_abandoned_pages=tools_module.close_abandoned_pages,
    )


def _on_video(video: str, workspace: Path | None) -> OnVideo:
    """What a run of an agent does with one video."""
    directory = video_directory(video, workspace)
    id = directory.name
    drawing = Drawing(
        export=lambda name, on_progress: export_video(id, name=name, on_progress=on_progress, workspace=workspace),
        view=lambda: view_video(id, workspace=workspace),
    )
    return OnVideo(
        id=id,
        directory=directory,
        read=lambda: read_video(id, workspace),
        latest=lambda read: f"{exporting.list_exports(read).name}-latest",
        versions=lambda: list_versions(id, workspace),
        keep_before=lambda run: versions.keep_before_run(id, run, workspace),
        keep_after=lambda run, label, author: versions.keep_after_run(id, run, label, author, workspace),
        is_shared=lambda since: versions.is_shared(id, since, workspace),
        is_changed=lambda since: comparing.is_changed(id, since, workspace),
        is_redrawn=lambda since: comparing.is_redrawn(id, since, workspace),
        changes_since=lambda since, when: comparing.changes_since(id, since, when, workspace),
        unseen_in_plan=lambda: edits.unseen(directory, read_document(directory).document),
        take_unseen=lambda: edits.take(directory, read_document(directory).document),
        put_back_unseen=lambda known: edits.put_back(directory, known),
        end_recording_for=lambda run: recording.end_recording_for(run, directory),
        drawing=drawing if tools_module.runs_here() else None,
    )


def _drawing_page(workspace: Path | None, on_download: Callable[[ToolName], None] | None) -> OpenPage:
    """What opens the page that draws the workspace's videos, in a hidden browser."""

    @contextlib.contextmanager
    def open_page() -> Generator[tuple[str, WebPage]]:
        with (
            app_server(resolve_workspace(workspace)).stage() as stage,
            tools_module.hidden_page(f"{stage}/{PAGE}", on_download) as page,
        ):
            yield stage, page

    return open_page


def _problems(
    document: VideoDocument, directory: Path, workspace: Path | None, own: Path | None = None
) -> list[Problem]:
    available = components.list_components(directory.name, workspace, own).components
    around = Around({each.ref: each for each in available}, lambda path: (directory / path).is_file())
    return [*check_document(document, around), *planning.check_plan(document, around.has_file)]
