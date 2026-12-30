"""The tools the app's page calls, each at `POST /api/<name>`.

Each row of `VIEW_TOOLS` is one tool: its name, what it takes, what it returns, and what it does. The server answers
the tools from the table, and `build-app.py` writes the page's TypeScript types from it, so neither side can name a
tool, an argument, or a result the other does not have.
"""

import asyncio
from base64 import b64encode
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast
from urllib.parse import quote

from pydantic import BaseModel, Field, ValidationError

from video_production.capabilities.app import windows_app
from video_production.capabilities.app.settings import (
    last_viewed,
    read_app_settings,
    read_drafts,
    read_view,
    save_app_settings,
    save_draft,
    save_marked,
    save_view,
)
from video_production.capabilities.app.showing import Showing
from video_production.capabilities.app.workspaces import default_folder, make_workspace
from video_production.schemas import (
    AgentProvider,
    AppExport,
    AppHotkey,
    AppRecording,
    AppSettings,
    AppWorkspaces,
    AskedAgent,
    AssetImports,
    AssetListing,
    AssetPath,
    AttachableFiles,
    AttachableFolder,
    Author,
    Chat,
    Chats,
    ChosenFiles,
    ChosenFolder,
    Component,
    ComponentLibrary,
    Done,
    Draft,
    ExportListing,
    Filmstrip,
    IntelligenceModels,
    MediaModels,
    MicrophoneLevel,
    OpenVideo,
    Peaks,
    Prompt,
    ReasoningEffort,
    RecordingFps,
    RecordingQuality,
    RecordingSources,
    Reference,
    ReferenceListing,
    SavedVideo,
    SkillAgents,
    SkillMode,
    SourcePicture,
    TakenRecording,
    VersionHistory,
    VersionView,
    VideoActivity,
    VideoChanges,
    VideoDocument,
    VideoListing,
    VideoPlan,
    VideoProductionError,
    VideoSummary,
    VideoViewState,
    WindowsApp,
)
from video_production.shared.names import within
from video_production.shared.runs import store as run_store
from video_production.shared.runs.runs import Run
from video_production.shared.store import (
    ASSETS_FOLDER,
    DATA_FOLDER,
    EXPORTS_FOLDER,
    REFERENCES_FOLDER,
    references_directory,
    video_directory,
)

CHOOSE_WORKSPACE_TITLE = "Choose a workspace, your project's top-level folder"
NEW_WORKSPACE_TITLE = "Choose or make a folder for the new workspace"
CHOOSE_ASSETS_TITLE = "Choose files to import"
CHOOSE_ASSETS_FOLDER_TITLE = "Choose a folder to import"
CHOOSE_LINKED_FOLDER_TITLE = "Choose a folder to link"
CHOOSE_ATTACHMENTS_TITLE = "Choose files to attach"
CHOOSE_ATTACHMENTS_FOLDER_TITLE = "Choose a folder to attach files from"
# What to do when a dialog cannot show.
WORKSPACE_INSTEAD = "start the app on the folder instead, with `video-production app --workspace <folder>`"
ASSETS_INSTEAD = "bring the files in with `video-production import-assets` instead"
LINKED_INSTEAD = "link the folder with `video-production add-references --link` instead"
ATTACHMENTS_INSTEAD = "drop the files on the chat instead"
POSTER_HEIGHT = 270
# Whoever is at the app is a person. An agent has the library and the command line.
PERSON = Author(kind="person")
FOR_WINDOWS_APP = "Fails with reason `no-windows-app` unless the Windows app started this server."


@dataclass(frozen=True)
class ViewTool:
    """One tool the page calls."""

    name: str
    description: str
    arguments: type[BaseModel]
    result: type[BaseModel]
    # Takes what the page sent, and returns the tool's result.
    call: Callable[[Showing, dict[str, Any]], BaseModel]


def _anywhere[Arguments: BaseModel, Result: BaseModel](
    name: str,
    description: str,
    arguments: type[Arguments],
    result: type[Result],
    handler: Callable[[Showing, Arguments], Result],
) -> ViewTool:
    """A tool that works in no workspace, so is never refused for one."""

    def call(showing: Showing, sent: dict[str, Any]) -> BaseModel:
        return handler(showing, _taken(name, arguments, sent))

    return ViewTool(name, description, arguments, result, call)


def _in_workspace[Arguments: BaseModel, Result: BaseModel](
    name: str,
    description: str,
    arguments: type[Arguments],
    result: type[Result],
    handler: Callable[[Showing, Path, Arguments], Result],
) -> ViewTool:
    """A tool that works in the workspace the app shows as the call arrives, to its end, so a switch partway through
    does not move it to another. The page names the workspace it shows as `workspace`, and a call sent for another is
    refused."""

    def call(showing: Showing, sent: dict[str, Any]) -> BaseModel:
        workspace = showing.for_call(sent.get("workspace"))
        return handler(showing, workspace, _taken(name, arguments, sent))

    return ViewTool(name, description, arguments, result, call)


def _taken[Arguments: BaseModel](name: str, arguments: type[Arguments], sent: dict[str, Any]) -> Arguments:
    try:
        return arguments.model_validate(sent)
    except ValidationError as error:
        problem = error.errors()[0]
        field = ".".join(str(part) for part in problem["loc"]) or "its arguments"
        raise VideoProductionError(
            f"`{name}` was sent {field} that is not valid: {problem['msg']}. Send what `{arguments.__name__}` in "
            "view_tools.py describes.",
            "bad-arguments",
        ) from None


class NoArguments(BaseModel):
    """What a tool that takes nothing takes."""


class SaveSettingsArguments(BaseModel):
    settings: AppSettings = Field(description="What `read_app_settings` returns, changed")


class AgentProviderArguments(BaseModel):
    agent_provider: AgentProvider


class StartedBy(BaseModel):
    """What started this server."""

    windows_app: WindowsApp | None = Field(description="None when it was not the Windows app")


class ChangeWindowsAppArguments(BaseModel):
    start_at_sign_in: bool | None = Field(
        default=None, description="Whether it starts when the person signs in to Windows; None to leave it"
    )


class InstallSkillArguments(BaseModel):
    agents: list[str] = Field(
        description="Ids from `list_skill_agents`; those that read the shared folder have it anyway"
    )
    mode: SkillMode = Field(
        description="How an agent with a folder of its own gets it: a link to the shared copy, or a copy"
    )


class WorkspaceArguments(BaseModel):
    path: Path = Field(description="The project's top-level directory; its .video-production opens the project too")


class ChooseWorkspaceArguments(BaseModel):
    is_new: bool = Field(
        default=False,
        description="True to ask for a new workspace's folder: one they pick or make in the dialog, or name there, "
        "which is then made",
    )


class CreateVideoArguments(BaseModel):
    title: str
    width: int = Field(default=1920, description="The canvas's, in pixels, as is `height`")
    height: int = 1080
    fps: float = 30
    plan: bool = Field(default=False, description="Whether to start it with a blank plan")


class VideoArguments(BaseModel):
    video: str = Field(description="As `list_videos` names it in `id`")


class CreatePlanArguments(VideoArguments):
    blank: bool = Field(default=False, description="Whether to leave out what is on the timeline")


class SaveVideoArguments(VideoArguments):
    document: VideoDocument
    base: VideoDocument | None = Field(
        default=None, description="The document it was edited from, so what others changed meanwhile is kept"
    )


class SaveViewArguments(VideoArguments):
    view: VideoViewState


class SaveDraftArguments(VideoArguments):
    chat: str | None = Field(default=None, description="The id of the chat it is for; None for one not started yet")
    draft: Draft


class SaveMarkedArguments(VideoArguments):
    frames: list[Reference]


class ChooseAssetsArguments(BaseModel):
    folders: bool = Field(default=False, description="True to ask for a folder of files")


class ImportAssetsArguments(VideoArguments):
    paths: list[Path] = Field(description="Files and folders on this machine, as `choose_assets` returns them")
    folder: str | None = Field(
        default=None, description="The folder in `assets` or `.references` to put them in; None for the top of `assets`"
    )


class LinkFolderArguments(VideoArguments):
    folder: Path = Field(description="A folder on this machine, as `choose_linked_folder` returns it")


class AssetArguments(VideoArguments):
    path: str = Field(description="Its path in the video's folder, such as assets/city.mp4 or .references/mood.png")


class ShowAssetArguments(VideoArguments):
    path: str | None = Field(
        default=None, description="A file's or a folder's path, or `.references`; None for `assets` itself"
    )


class PlaceAssetArguments(AssetArguments):
    to: str = Field(description="The path to give it, or its copy; when it is taken, the next free one like it is used")


class SourceArguments(BaseModel):
    window: str | None = Field(default=None, description="As `list_recording_sources` names it in `id`")
    monitor: int | None = Field(default=None, description="Its number, in place of a window")


class SeeCameraArguments(BaseModel):
    camera: str | None = Field(description="As `list_recording_sources` names it in `id`; None to turn it off")


class HearMicrophoneArguments(BaseModel):
    microphone: str | None = Field(
        description="As `list_recording_sources` names it in `id`; None to stop listening to it"
    )


class OpenWindowArguments(BaseModel):
    window: str = Field(description="As `list_recording_sources` names it in `id`")


class StartRecordingArguments(VideoArguments):
    windows: list[str] = Field(default=[], description="As `list_recording_sources` names them in `id`")
    monitors: list[int] = Field(default=[], description="Their numbers")
    name: str | None = Field(default=None, description="What to call the file")
    sound: bool
    pointer: bool = Field(default=True, description="Whether the mouse pointer is in the picture")
    microphone: str | None = Field(default=None, description="As `list_recording_sources` names it in `id`")
    camera: str | None = Field(default=None, description="As `list_recording_sources` names it in `id`")
    quality: RecordingQuality = "high"
    fps: RecordingFps = 60
    size: int | None = Field(default=None, description="The most pixels the shorter side of a picture has")
    shrink: bool = Field(default=False, description="Make the files smaller once it is over")


class StartExportArguments(VideoArguments):
    name: str | None = Field(default=None, description="What to call the file; None for the video's title")
    replace: bool = Field(default=True, description="Whether it takes the place of the last export of that name")
    size: int | None = Field(default=None, description="The pixels of the shorter side; None for the canvas's")
    quality: RecordingQuality = "high"
    start: float = Field(default=0, description="The second of the video to start at")
    end: float | None = Field(default=None, description="The second to end at; None for the video's end")


class ReadHotkeyArguments(BaseModel):
    hold: bool = Field(
        default=False,
        description="Let go of the hotkey for the next 2 seconds, so the person can type its keys in the app",
    )


class CopyComponentArguments(VideoArguments):
    ref: str = Field(description="The component to copy, such as builtin/title")
    name: str = Field(description="What to call the copy")


class ShowComponentArguments(VideoArguments):
    ref: str = Field(description="As `list_components` names it in `ref`")


class SaveVersionArguments(VideoArguments):
    label: str = Field(description="What it is called; empty for its number")


class VersionArguments(VideoArguments):
    version: str = Field(description="As `list_versions` names it in `id`")


class ForkVersionArguments(VideoArguments):
    name: str = Field(description="What to call the new fork")
    version: str | None = Field(default=None, description="The version it starts from; None for the video as it is now")


class ForkArguments(VideoArguments):
    fork: str = Field(description="As `list_versions` names it in `id`")


class RenameForkArguments(ForkArguments):
    name: str


class SendMessageArguments(VideoArguments):
    text: str
    chat: str | None = Field(default=None, description="The chat's id; None to start one")
    references: list[Reference] = Field(default_factory=list, description="What it points at")


class AskAgentArguments(SendMessageArguments):
    files: list[Path] = Field(default_factory=list, description="What is attached, of what the app offers")
    model: str | None = Field(default=None, description="As `list_intelligence_models` names it in `id`")
    reasoning_effort: ReasoningEffort | None = None


class ListMediaModelsArguments(BaseModel):
    checked: bool = Field(description="Whether to look which are set up, which takes a few seconds")


class ReadActivityArguments(VideoArguments):
    after: str | None = Field(default=None, description="The `cursor` of the last answer; None to read all")


class ChatArguments(VideoArguments):
    chat: str = Field(description="As `read_chats` names it in `id`")


class RenameChatArguments(ChatArguments):
    name: str


class PinArguments(BaseModel):
    path: Path = Field(description="A file, or a folder to attach files from")
    is_pinned: bool = Field(description="False to take it out")


class FolderArguments(BaseModel):
    folder: Path = Field(description="As `list_attachable` has it in `folders`")


class ReadPromptArguments(ChatArguments):
    message: str = Field(description="The id of the message in it")


def _read_settings(showing: Showing, arguments: NoArguments) -> AppSettings:
    return read_app_settings(showing.settings_path)


def _save_settings(showing: Showing, arguments: SaveSettingsArguments) -> AppSettings:
    saved = save_app_settings(arguments.settings, showing.settings_path)
    showing.hotkey.follow_settings()
    return saved


def _read_hotkey(showing: Showing, arguments: ReadHotkeyArguments) -> AppHotkey:
    return showing.hotkey.read(arguments.hold)


def _read_workspaces(showing: Showing, arguments: NoArguments) -> AppWorkspaces:
    return showing.workspaces()


def _open_workspace(showing: Showing, arguments: WorkspaceArguments) -> AppWorkspaces:
    showing.switch(arguments.path)
    showing.record()
    return showing.workspaces()


def _choose_workspace(showing: Showing, arguments: ChooseWorkspaceArguments) -> ChosenFolder:
    opened = default_folder(showing.workspace, showing.workspaces_path)
    title = NEW_WORKSPACE_TITLE if arguments.is_new else CHOOSE_WORKSPACE_TITLE
    with showing.asking():
        folder = showing.windows.choose_folder(opened, title, WORKSPACE_INSTEAD, not arguments.is_new)
    if folder is None:
        return ChosenFolder(path=None)
    if arguments.is_new:
        make_workspace(folder)
    return ChosenFolder(path=folder.resolve())


def _forget_workspace(showing: Showing, arguments: WorkspaceArguments) -> AppWorkspaces:
    return showing.forget(arguments.path)


def _list_videos(showing: Showing, workspace: Path, arguments: NoArguments) -> VideoListing:
    listing = showing.library.list_videos(workspace=workspace)
    videos = [_as_listed(showing, video, listing.directory) for video in listing.videos]
    last = last_viewed([listing.directory / video.id for video in videos])
    return listing.model_copy(update={"videos": videos, "last": last and last.name})


def _create_video(showing: Showing, workspace: Path, arguments: CreateVideoArguments) -> VideoSummary:
    video = showing.library.create_video(**arguments.model_dump(), workspace=workspace)
    return _as_listed(showing, video, video_directory(video.id, workspace).parent)


def _duplicate_video(showing: Showing, workspace: Path, arguments: VideoArguments) -> VideoSummary:
    video = showing.library.duplicate_video(video=arguments.video, workspace=workspace)
    return _as_listed(showing, video, video_directory(video.id, workspace).parent)


def _as_listed(showing: Showing, video: VideoSummary, root: Path) -> VideoSummary:
    """The video with whether an agent is at work in it, and a picture of it: the first there is among its clips, where
    that starts."""
    try:
        is_worked_on = bool(run_store.going(run_store.load_runs(root / video.id / DATA_FOLDER)))
    except VideoProductionError:
        is_worked_on = False
    video = video.model_copy(update={"is_worked_on": is_worked_on})
    picture = showing.library.first_picture(root / video.id)
    if picture is None:
        return video
    path, at = picture
    url = f"{showing.media_url(video.id)}/thumbs/{quote(path)}?at={at:g}&height={POSTER_HEIGHT}"
    return video.model_copy(update={"poster": url})


def _delete_video(showing: Showing, workspace: Path, arguments: VideoArguments) -> Done:
    showing.library.delete_video(video=arguments.video, workspace=workspace)
    return Done()


def _show_video(showing: Showing, workspace: Path, arguments: VideoArguments) -> Done:
    showing.windows.show_in_file_manager(video_directory(arguments.video, workspace))
    return Done()


def _open_video(showing: Showing, workspace: Path, arguments: VideoArguments) -> OpenVideo:
    video = showing.library.read_video(video=arguments.video, workspace=workspace)
    media = showing.media_url(video.id)
    drafts = read_drafts(video.directory)
    attachments = showing.attachments(workspace)
    for draft in (drafts, *drafts.chats.values()):
        # One chosen in the file dialog of an app that was closed since is not offered any more.
        draft.files = [path for path in draft.files if attachments.is_offered(path, showing.chosen_files)]
    return OpenVideo(
        video=video,
        view=read_view(video.directory),
        drafts=drafts,
        stage=f"{showing.stage_url}/stage.html",
        files=f"{media}/files",
        media=media,
    )


def _save_video(showing: Showing, workspace: Path, arguments: SaveVideoArguments) -> SavedVideo:
    return showing.library.save_video(
        video=arguments.video, document=arguments.document, base=arguments.base, workspace=workspace, author=PERSON
    )


def _create_plan(showing: Showing, workspace: Path, arguments: CreatePlanArguments) -> VideoPlan:
    return showing.library.create_plan(**arguments.model_dump(), author=PERSON, workspace=workspace)


def _read_changes(showing: Showing, workspace: Path, arguments: VideoArguments) -> VideoChanges:
    # A page asks this all the time about the video it has open, and only while the person can see it.
    showing.seen = (workspace, arguments.video)
    return showing.library.read_changes(video=arguments.video, workspace=workspace)


def _save_view(showing: Showing, workspace: Path, arguments: SaveViewArguments) -> VideoViewState:
    return save_view(arguments.view, video_directory(arguments.video, workspace))


def _save_draft(showing: Showing, workspace: Path, arguments: SaveDraftArguments) -> Done:
    save_draft(arguments.draft, arguments.chat, video_directory(arguments.video, workspace))
    return Done()


def _save_marked(showing: Showing, workspace: Path, arguments: SaveMarkedArguments) -> Done:
    save_marked(arguments.frames, video_directory(arguments.video, workspace))
    return Done()


def _list_assets(showing: Showing, workspace: Path, arguments: VideoArguments) -> AssetListing:
    return showing.library.list_assets(video=arguments.video, workspace=workspace)


def _list_references(showing: Showing, workspace: Path, arguments: VideoArguments) -> ReferenceListing:
    return showing.library.list_references(video=arguments.video, workspace=workspace)


def _choose_linked_folder(showing: Showing, workspace: Path, arguments: NoArguments) -> ChosenFolder:
    return _asked_for_folder(showing, workspace, CHOOSE_LINKED_FOLDER_TITLE, LINKED_INSTEAD)


def _link_folder(showing: Showing, workspace: Path, arguments: LinkFolderArguments) -> AssetPath:
    linked = showing.library.add_references(
        video=arguments.video, paths=[arguments.folder], link=True, workspace=workspace
    )
    for refusal in linked.refused:
        raise VideoProductionError(refusal.message, refusal.reason)
    return AssetPath(path=linked.assets[0])


def _choose_assets(showing: Showing, workspace: Path, arguments: ChooseAssetsArguments) -> ChosenFiles:
    if not arguments.folders:
        return _asked_for_files(showing, workspace, CHOOSE_ASSETS_TITLE, ASSETS_INSTEAD)
    folder = _asked_for_folder(showing, workspace, CHOOSE_ASSETS_FOLDER_TITLE, ASSETS_INSTEAD).path
    return ChosenFiles(paths=[] if folder is None else [folder])


def _asked_for_files(showing: Showing, workspace: Path, title: str, instead: str) -> ChosenFiles:
    with showing.asking():
        chosen = showing.windows.choose_files(_where_to_ask(showing, workspace), title, instead)
    if chosen:
        showing.chosen_folder = chosen[0].parent
    return ChosenFiles(paths=chosen)


def _asked_for_folder(showing: Showing, workspace: Path, title: str, instead: str) -> ChosenFolder:
    with showing.asking():
        folder = showing.windows.choose_folder(_where_to_ask(showing, workspace), title, instead, True)
    if folder is not None:
        showing.chosen_folder = folder.parent
    return ChosenFolder(path=folder)


def _where_to_ask(showing: Showing, workspace: Path) -> Path:
    last = showing.chosen_folder
    return last if last is not None and last.is_dir() else workspace


def _import_assets(showing: Showing, workspace: Path, arguments: ImportAssetsArguments) -> AssetImports:
    return showing.library.import_assets(
        video=arguments.video, paths=arguments.paths, folder=arguments.folder, workspace=workspace
    )


def _create_asset_folder(showing: Showing, workspace: Path, arguments: AssetArguments) -> AssetPath:
    return AssetPath(
        path=showing.library.create_asset_folder(video=arguments.video, path=arguments.path, workspace=workspace)
    )


def _move_asset(showing: Showing, workspace: Path, arguments: PlaceAssetArguments) -> AssetPath:
    return AssetPath(
        path=showing.library.move_asset(
            video=arguments.video,
            path=arguments.path,
            to=arguments.to,
            numbered=True,
            workspace=workspace,
            author=PERSON,
        )
    )


def _copy_asset(showing: Showing, workspace: Path, arguments: PlaceAssetArguments) -> AssetPath:
    return AssetPath(
        path=showing.library.copy_asset(
            video=arguments.video, path=arguments.path, to=arguments.to, numbered=True, workspace=workspace
        )
    )


def _delete_asset(showing: Showing, workspace: Path, arguments: AssetArguments) -> Done:
    showing.library.delete_asset(video=arguments.video, path=arguments.path, workspace=workspace)
    return Done()


def _show_asset(showing: Showing, workspace: Path, arguments: ShowAssetArguments) -> Done:
    path = arguments.path or ASSETS_FOLDER
    is_reference = within(path, REFERENCES_FOLDER)
    read = showing.library.list_references if is_reference else showing.library.list_assets
    listing = read(video=arguments.video, workspace=workspace)
    if path == REFERENCES_FOLDER:
        # A video that was made before there were references has no folder for them yet.
        references_directory(listing.directory)
    there = [ASSETS_FOLDER, REFERENCES_FOLDER, *(asset.path for asset in listing.assets), *listing.folders]
    where = listing.where(path)
    if path not in there or not where.exists():
        raise VideoProductionError(f"There is no {where}.", "no-such-asset")
    showing.windows.show_in_file_manager(where)
    return Done()


def _read_filmstrip(showing: Showing, workspace: Path, arguments: AssetArguments) -> Filmstrip:
    return showing.library.read_filmstrip(video=arguments.video, path=arguments.path, workspace=workspace)


def _read_peaks(showing: Showing, workspace: Path, arguments: AssetArguments) -> Peaks:
    return showing.library.read_peaks(video=arguments.video, path=arguments.path, workspace=workspace)


def _list_recording_sources(showing: Showing, arguments: NoArguments) -> RecordingSources:
    return showing.library.list_recording_sources()


def _read_recording_picture(showing: Showing, arguments: SourceArguments) -> SourcePicture:
    picture = showing.library.read_recording_picture(window=arguments.window, monitor=arguments.monitor)
    return SourcePicture(picture=picture and f"data:image/png;base64,{b64encode(picture).decode()}")


def _see_recording_camera(showing: Showing, arguments: SeeCameraArguments) -> SourcePicture:
    picture = showing.camera.read(arguments.camera, lambda camera: camera.picture())
    return SourcePicture(picture=picture and f"data:image/jpeg;base64,{b64encode(picture).decode()}")


def _hear_recording_microphone(showing: Showing, arguments: HearMicrophoneArguments) -> MicrophoneLevel:
    return MicrophoneLevel(level=showing.microphone.read(arguments.microphone, lambda microphone: microphone.level()))


def _open_recording_window(showing: Showing, arguments: OpenWindowArguments) -> Done:
    showing.library.open_recording_window(arguments.window)
    return Done()


def _start_recording(showing: Showing, workspace: Path, arguments: StartRecordingArguments) -> AppRecording:
    showing.start_recording(**arguments.model_dump(), workspace=workspace)
    return _read_recording(showing, NoArguments())


def _read_recording(showing: Showing, arguments: NoArguments) -> AppRecording:
    read = AppRecording(hotkey_failure=showing.hotkey_failure)
    for recording in showing.recordings:
        progress = recording.progress()
        if progress.has_ended:
            read.waiting.append(recording.directory)
        else:
            read.video, read.progress = recording.video, progress
    return read


def _stop_recording(showing: Showing, arguments: NoArguments) -> AppRecording:
    showing.stop_recording()
    return _read_recording(showing, NoArguments())


def _take_recording(showing: Showing, workspace: Path, arguments: VideoArguments) -> TakenRecording:
    return TakenRecording(recorded=showing.take_recording(video_directory(arguments.video, workspace)))


def _list_exports(showing: Showing, workspace: Path, arguments: VideoArguments) -> ExportListing:
    return showing.library.list_exports(video=arguments.video, workspace=workspace)


def _show_exports(showing: Showing, workspace: Path, arguments: VideoArguments) -> Done:
    folder = video_directory(arguments.video, workspace) / EXPORTS_FOLDER
    if not folder.is_dir():
        raise VideoProductionError(f"There is no {folder}. Export the video first.", "no-such-file")
    showing.windows.show_in_file_manager(folder)
    return Done()


def _start_export(showing: Showing, workspace: Path, arguments: StartExportArguments) -> AppExport:
    showing.start_export(**arguments.model_dump(), workspace=workspace)
    return _read_export(showing, NoArguments())


def _read_export(showing: Showing, arguments: NoArguments) -> AppExport:
    return AppExport() if showing.export is None else showing.export.state()


def _end_export(showing: Showing, arguments: NoArguments) -> AppExport:
    showing.end_export()
    return AppExport()


def _show_export(showing: Showing, arguments: NoArguments) -> Done:
    exported = _read_export(showing, arguments).exported
    if exported is None or not exported.file.exists():
        raise VideoProductionError("The file that was exported is not there anymore. Export it again.", "no-such-file")
    showing.windows.show_in_file_manager(exported.file)
    return Done()


def _list_components(showing: Showing, workspace: Path, arguments: VideoArguments) -> ComponentLibrary:
    return showing.library.list_components(video=arguments.video, workspace=workspace)


def _copy_component(showing: Showing, workspace: Path, arguments: CopyComponentArguments) -> Component:
    return showing.library.copy_component(
        video=arguments.video, ref=arguments.ref, name=arguments.name, workspace=workspace
    )


def _show_component(showing: Showing, workspace: Path, arguments: ShowComponentArguments) -> Done:
    components = showing.library.list_components(video=arguments.video, workspace=workspace).components
    folder = next((each.directory for each in components if each.ref == arguments.ref), None)
    if folder is None:
        raise VideoProductionError(f"There is no component {arguments.ref!r} any more.", "no-such-component")
    showing.windows.show_in_file_manager(folder)
    return Done()


def _list_versions(showing: Showing, workspace: Path, arguments: VideoArguments) -> VersionHistory:
    return showing.library.list_versions(video=arguments.video, workspace=workspace)


def _save_version(showing: Showing, workspace: Path, arguments: SaveVersionArguments) -> VersionHistory:
    return showing.library.save_version(
        video=arguments.video, label=arguments.label, author=PERSON, workspace=workspace
    )


def _discard_changes(showing: Showing, workspace: Path, arguments: VideoArguments) -> VersionHistory:
    return showing.library.discard_changes(video=arguments.video, workspace=workspace)


def _read_version(showing: Showing, workspace: Path, arguments: VersionArguments) -> VersionView:
    return showing.library.read_version(video=arguments.video, version=arguments.version, workspace=workspace)


def _restore_version(showing: Showing, workspace: Path, arguments: VersionArguments) -> VersionHistory:
    return showing.library.restore_version(
        video=arguments.video, version=arguments.version, author=PERSON, workspace=workspace
    )


def _fork_version(showing: Showing, workspace: Path, arguments: ForkVersionArguments) -> VersionHistory:
    return showing.library.fork_version(
        video=arguments.video, name=arguments.name, version=arguments.version, author=PERSON, workspace=workspace
    )


def _switch_fork(showing: Showing, workspace: Path, arguments: ForkArguments) -> VersionHistory:
    return showing.library.switch_fork(video=arguments.video, fork=arguments.fork, author=PERSON, workspace=workspace)


def _rename_fork(showing: Showing, workspace: Path, arguments: RenameForkArguments) -> VersionHistory:
    return showing.library.rename_fork(
        video=arguments.video, fork=arguments.fork, name=arguments.name, workspace=workspace
    )


def _read_chats(showing: Showing, workspace: Path, arguments: VideoArguments) -> Chats:
    return showing.library.read_chats(video=arguments.video, workspace=workspace)


def _send_message(showing: Showing, workspace: Path, arguments: SendMessageArguments) -> Chats:
    return showing.library.send_message(
        video=arguments.video,
        text=arguments.text,
        chat=arguments.chat,
        references=arguments.references,
        author=PERSON,
        workspace=workspace,
    )


def _ask_agent(showing: Showing, workspace: Path, arguments: AskAgentArguments) -> AskedAgent:
    attachments = showing.attachments(workspace)
    said: dict[str, Any] = {
        "video": arguments.video,
        "chat": arguments.chat,
        "references": arguments.references,
        "files": [attachments.require_offered(path, showing.chosen_files) for path in arguments.files],
        "author": PERSON,
        "workspace": workspace,
    }
    run = _steered(showing, arguments, said) if arguments.chat is not None else None
    if run is None:
        starting = showing.library.produce_video(
            **said,
            prompt=arguments.text,
            new_chat=arguments.chat is None,
            model=arguments.model,
            reasoning_effort=arguments.reasoning_effort,
            # It goes on when the app is closed.
            detach=True,
        )
        started = asyncio.run(cast(Coroutine[Any, Any, Run], starting))
        run = started.run_id, started.chat
    chats = showing.library.read_chats(video=arguments.video, workspace=workspace)
    return AskedAgent(chats=chats, run=run[0], chat=run[1])


def _steered(showing: Showing, arguments: AskAgentArguments, said: dict[str, Any]) -> tuple[str, str] | None:
    """The run the message went to, and its chat; None when no agent is at work in the chat."""
    try:
        run = showing.library.steer_video(**said, message=arguments.text)
    except VideoProductionError as error:
        if error.reason != "not-running":
            raise
        return None
    return run.id, run.chat or ""


def _stop_agent(showing: Showing, workspace: Path, arguments: ChatArguments) -> Done:
    showing.library.cancel_video(video=arguments.video, chat=arguments.chat, workspace=workspace)
    return Done()


def _read_activity(showing: Showing, workspace: Path, arguments: ReadActivityArguments) -> VideoActivity:
    return showing.library.read_video_activity(video=arguments.video, after=arguments.after, workspace=workspace)


def _list_media_models(showing: Showing, arguments: ListMediaModelsArguments) -> MediaModels:
    return showing.library.list_media_models(arguments.checked)


def _list_models(showing: Showing, arguments: NoArguments) -> IntelligenceModels:
    return showing.library.list_intelligence_models()


def _rename_chat(showing: Showing, workspace: Path, arguments: RenameChatArguments) -> Chat:
    return showing.library.rename_chat(
        name=arguments.name, video=arguments.video, chat=arguments.chat, workspace=workspace
    )


def _delete_chat(showing: Showing, workspace: Path, arguments: ChatArguments) -> Chats:
    left = showing.library.delete_chat(video=arguments.video, chat=arguments.chat, workspace=workspace)
    save_draft(Draft(), arguments.chat, video_directory(arguments.video, workspace))
    return left


def _list_attachable(showing: Showing, workspace: Path, arguments: VideoArguments) -> AttachableFiles:
    chats = showing.library.read_chats(video=arguments.video, workspace=workspace)
    return showing.attachments(workspace).offered(video_directory(arguments.video, workspace), chats)


def _list_attachable_folder(showing: Showing, workspace: Path, arguments: FolderArguments) -> AttachableFolder:
    return showing.attachments(workspace).list_folder(arguments.folder)


def _choose_attachments(showing: Showing, workspace: Path, arguments: NoArguments) -> ChosenFiles:
    chosen = _asked_for_files(showing, workspace, CHOOSE_ATTACHMENTS_TITLE, ATTACHMENTS_INSTEAD)
    showing.chosen_files |= set(chosen.paths)
    return chosen


def _add_attachment_folder(showing: Showing, workspace: Path, arguments: NoArguments) -> ChosenFolder:
    chosen = _asked_for_folder(showing, workspace, CHOOSE_ATTACHMENTS_FOLDER_TITLE, ATTACHMENTS_INSTEAD)
    if chosen.path is not None:
        showing.attachments(workspace).pin(chosen.path, True)
    return chosen


def _pin_attachment(showing: Showing, workspace: Path, arguments: PinArguments) -> Done:
    showing.attachments(workspace).pin(arguments.path, arguments.is_pinned)
    return Done()


def _read_prompt(showing: Showing, workspace: Path, arguments: ReadPromptArguments) -> Prompt:
    return showing.library.read_prompt(
        video=arguments.video, chat=arguments.chat, message=arguments.message, workspace=workspace
    )


def _read_windows_app(showing: Showing, arguments: NoArguments) -> StartedBy:
    return StartedBy(windows_app=windows_app.state(showing.windows_app))


def _change_windows_app(showing: Showing, arguments: ChangeWindowsAppArguments) -> WindowsApp:
    return windows_app.change(showing.windows_app, arguments.start_at_sign_in)


def _check_for_update(showing: Showing, arguments: NoArguments) -> WindowsApp:
    return windows_app.check_for_update(showing.windows_app)


def _install_update(showing: Showing, arguments: NoArguments) -> WindowsApp:
    return windows_app.install_update(showing.windows_app)


def _install_agent_provider(showing: Showing, arguments: AgentProviderArguments) -> WindowsApp:
    return windows_app.install_agent_provider(showing.windows_app, arguments.agent_provider)


def _list_skill_agents(showing: Showing, arguments: NoArguments) -> SkillAgents:
    return windows_app.list_agents(showing.windows_app)


def _install_skill(showing: Showing, arguments: InstallSkillArguments) -> WindowsApp:
    return windows_app.install_skill(showing.windows_app, arguments.agents, arguments.mode)


def _remove_skill(showing: Showing, arguments: NoArguments) -> WindowsApp:
    return windows_app.remove_skill(showing.windows_app)


VIEW_TOOLS: tuple[ViewTool, ...] = (
    _anywhere(
        name="read_app_settings",
        description="The person's settings for the app, the same in every workspace.",
        arguments=NoArguments,
        result=AppSettings,
        handler=_read_settings,
    ),
    _anywhere(
        name="save_app_settings",
        description="Keep the person's settings for the app.",
        arguments=SaveSettingsArguments,
        result=AppSettings,
        handler=_save_settings,
    ),
    _anywhere(
        name="read_app_hotkey",
        description="Whether the hotkey in the settings works, which starts and stops a recording whatever program is in "
        "front, and why not.",
        arguments=ReadHotkeyArguments,
        result=AppHotkey,
        handler=_read_hotkey,
    ),
    _anywhere(
        name="read_app_workspaces",
        description="The workspace the app shows, and those opened in it before.",
        arguments=NoArguments,
        result=AppWorkspaces,
        handler=_read_workspaces,
    ),
    _anywhere(
        name="open_app_workspace",
        description="Show another workspace in the app.",
        arguments=WorkspaceArguments,
        result=AppWorkspaces,
        handler=_open_workspace,
    ),
    _anywhere(
        name="choose_app_workspace",
        description="Ask the person for a workspace, in their platform's folder dialog, without opening it.",
        arguments=ChooseWorkspaceArguments,
        result=ChosenFolder,
        handler=_choose_workspace,
    ),
    _anywhere(
        name="forget_app_workspace",
        description="Take a workspace off those the app offers, leaving its folder as it is.",
        arguments=WorkspaceArguments,
        result=AppWorkspaces,
        handler=_forget_workspace,
    ),
    _in_workspace(
        name="list_videos",
        description="Every video in the workspace, the one changed last first, and which was open last.",
        arguments=NoArguments,
        result=VideoListing,
        handler=_list_videos,
    ),
    _in_workspace(
        name="create_video",
        description="Make a blank video.",
        arguments=CreateVideoArguments,
        result=VideoSummary,
        handler=_create_video,
    ),
    _in_workspace(
        name="duplicate_video",
        description="Copy a video with its files. The copy has versions and chats of its own.",
        arguments=VideoArguments,
        result=VideoSummary,
        handler=_duplicate_video,
    ),
    _in_workspace(
        name="delete_video",
        description="Move a video to the trash.",
        arguments=VideoArguments,
        result=Done,
        handler=_delete_video,
    ),
    _in_workspace(
        name="show_video",
        description="Show a video's folder in the platform's file manager.",
        arguments=VideoArguments,
        result=Done,
        handler=_show_video,
    ),
    _in_workspace(
        name="open_video",
        description="A video's document, where the person left it, and where the stage reads it from.",
        arguments=VideoArguments,
        result=OpenVideo,
        handler=_open_video,
    ),
    _in_workspace(
        name="save_video",
        description="Keep a video's document, merged with what others changed in it since `base`.",
        arguments=SaveVideoArguments,
        result=SavedVideo,
        handler=_save_video,
    ),
    _in_workspace(
        name="create_plan",
        description="Give a video that has no plan one, from what is on its timeline or blank.",
        arguments=CreatePlanArguments,
        result=VideoPlan,
        handler=_create_plan,
    ),
    _in_workspace(
        name="read_changes",
        description="What tells which parts of a video changed on disk.",
        arguments=VideoArguments,
        result=VideoChanges,
        handler=_read_changes,
    ),
    _in_workspace(
        name="save_view",
        description="Keep where the person is in a video.",
        arguments=SaveViewArguments,
        result=VideoViewState,
        handler=_save_view,
    ),
    _in_workspace(
        name="save_draft",
        description="Keep the message the person is writing in a chat about a video, which `open_video` gives back.",
        arguments=SaveDraftArguments,
        result=Done,
        handler=_save_draft,
    ),
    _in_workspace(
        name="save_marked",
        description="Keep the frames the person marked in a video and has not sent, which `open_video` gives back.",
        arguments=SaveMarkedArguments,
        result=Done,
        handler=_save_marked,
    ),
    _in_workspace(
        name="list_assets",
        description="Every file in the video's assets, with what it holds, and every folder.",
        arguments=VideoArguments,
        result=AssetListing,
        handler=_list_assets,
    ),
    _in_workspace(
        name="list_references",
        description="Every reference of the video, with what is in the linked folders, and every folder.",
        arguments=VideoArguments,
        result=ReferenceListing,
        handler=_list_references,
    ),
    _in_workspace(
        name="choose_linked_folder",
        description="Ask the person for a folder to link, in their platform's dialog, without linking it.",
        arguments=NoArguments,
        result=ChosenFolder,
        handler=_choose_linked_folder,
    ),
    _in_workspace(
        name="link_folder",
        description="Have a folder of this machine among the video's references, while it stays where it is.",
        arguments=LinkFolderArguments,
        result=AssetPath,
        handler=_link_folder,
    ),
    _in_workspace(
        name="choose_assets",
        description="Ask the person for files, or a folder of them, in their platform's dialog, without bringing them in.",
        arguments=ChooseAssetsArguments,
        result=ChosenFiles,
        handler=_choose_assets,
    ),
    _in_workspace(
        name="import_assets",
        description="Copy files and folders from this machine into the video's assets or references.",
        arguments=ImportAssetsArguments,
        result=AssetImports,
        handler=_import_assets,
    ),
    _in_workspace(
        name="create_asset_folder",
        description="Make a folder in the video's assets or references.",
        arguments=AssetArguments,
        result=AssetPath,
        handler=_create_asset_folder,
    ),
    _in_workspace(
        name="move_asset",
        description="Rename or move a file or a folder of the video's assets or references, with the clips that play it. "
        "A linked folder is only renamed.",
        arguments=PlaceAssetArguments,
        result=AssetPath,
        handler=_move_asset,
    ),
    _in_workspace(
        name="copy_asset",
        description="Copy a file or a folder of the video's assets or references, leaving the clips that play it as "
        "they are.",
        arguments=PlaceAssetArguments,
        result=AssetPath,
        handler=_copy_asset,
    ),
    _in_workspace(
        name="delete_asset",
        description="Move a file or a folder of the video's assets or references to the trash. A linked folder is only "
        "taken off the references.",
        arguments=AssetArguments,
        result=Done,
        handler=_delete_asset,
    ),
    _in_workspace(
        name="show_asset",
        description="Show a file or a folder of the video's assets or references in the platform's file manager.",
        arguments=ShowAssetArguments,
        result=Done,
        handler=_show_asset,
    ),
    _in_workspace(
        name="read_filmstrip",
        description="Frames of a file side by side in one picture, made the first time it is asked for.",
        arguments=AssetArguments,
        result=Filmstrip,
        handler=_read_filmstrip,
    ),
    _in_workspace(
        name="read_peaks",
        description="How loud a file is over time.",
        arguments=AssetArguments,
        result=Peaks,
        handler=_read_peaks,
    ),
    _anywhere(
        name="list_recording_sources",
        description="The windows, monitors, microphones, and cameras of this computer that can be recorded.",
        arguments=NoArguments,
        result=RecordingSources,
        handler=_list_recording_sources,
    ),
    _anywhere(
        name="read_recording_picture",
        description="A small picture of what a window or a monitor shows now.",
        arguments=SourceArguments,
        result=SourcePicture,
        handler=_read_recording_picture,
    ),
    _anywhere(
        name="see_recording_camera",
        description="What a camera shows now, before it is recorded. It is on from the first time until this is not "
        "called for 3 seconds, or for another or for none.",
        arguments=SeeCameraArguments,
        result=SourcePicture,
        handler=_see_recording_camera,
    ),
    _anywhere(
        name="hear_recording_microphone",
        description="How loud a microphone is, before it is recorded. It is listened to from the first time until this "
        "is not called for 3 seconds, or for another or for none.",
        arguments=HearMicrophoneArguments,
        result=MicrophoneLevel,
        handler=_hear_recording_microphone,
    ),
    _anywhere(
        name="open_recording_window",
        description="Open a minimized window behind the others, so it has a picture.",
        arguments=OpenWindowArguments,
        result=Done,
        handler=_open_recording_window,
    ),
    _in_workspace(
        name="start_recording",
        description="Record windows, monitors, a camera, and a microphone into the video's assets, until "
        "`stop_recording`.",
        arguments=StartRecordingArguments,
        result=AppRecording,
        handler=_start_recording,
    ),
    _anywhere(
        name="read_recording",
        description="The recording the app makes, whichever video it is for, and how far it has come. Also which videos "
        "have some that are over, and why the last thing the hotkey was pressed for was not done.",
        arguments=NoArguments,
        result=AppRecording,
        handler=_read_recording,
    ),
    _anywhere(
        name="stop_recording",
        description="Stop the recording, and return once it is saved.",
        arguments=NoArguments,
        result=AppRecording,
        handler=_stop_recording,
    ),
    _in_workspace(
        name="take_recording",
        description="The files of a recording of the video that is over, the oldest first, each given once.",
        arguments=VideoArguments,
        result=TakenRecording,
        handler=_take_recording,
    ),
    _in_workspace(
        name="list_exports",
        description="The files that were exported of a video, and what the next is called.",
        arguments=VideoArguments,
        result=ExportListing,
        handler=_list_exports,
    ),
    _in_workspace(
        name="show_exports",
        description="Open the folder with what was exported of a video in the file manager.",
        arguments=VideoArguments,
        result=Done,
        handler=_show_exports,
    ),
    _in_workspace(
        name="start_export",
        description="Export a video while the app goes on. Returns once it is known to be possible.",
        arguments=StartExportArguments,
        result=AppExport,
        handler=_start_export,
    ),
    _anywhere(
        name="read_export",
        description="The export the app makes, or the last one it made, whichever video it is of.",
        arguments=NoArguments,
        result=AppExport,
        handler=_read_export,
    ),
    _anywhere(
        name="end_export",
        description="Cancel the export under way, or forget the one that is over.",
        arguments=NoArguments,
        result=AppExport,
        handler=_end_export,
    ),
    _anywhere(
        name="show_export",
        description="Show the file the app exported last in the file manager.",
        arguments=NoArguments,
        result=Done,
        handler=_show_export,
    ),
    _in_workspace(
        name="list_components",
        description="Every component the video can use, those that cannot be used with why.",
        arguments=VideoArguments,
        result=ComponentLibrary,
        handler=_list_components,
    ),
    _in_workspace(
        name="copy_component",
        description="Copy a component into the video as its own, to change.",
        arguments=CopyComponentArguments,
        result=Component,
        handler=_copy_component,
    ),
    _in_workspace(
        name="show_component",
        description="Show a component's folder in the platform's file manager.",
        arguments=ShowComponentArguments,
        result=Done,
        handler=_show_component,
    ),
    _in_workspace(
        name="list_versions",
        description="Every version of the video, its forks, and whether it has changes in none of them.",
        arguments=VideoArguments,
        result=VersionHistory,
        handler=_list_versions,
    ),
    _in_workspace(
        name="save_version",
        description="Keep the video as it is now as a version.",
        arguments=SaveVersionArguments,
        result=VersionHistory,
        handler=_save_version,
    ),
    _in_workspace(
        name="discard_changes",
        description="Remove uncommitted changes and return to the newest version of the current fork.",
        arguments=VideoArguments,
        result=VersionHistory,
        handler=_discard_changes,
    ),
    _in_workspace(
        name="read_version",
        description="The document of one version.",
        arguments=VersionArguments,
        result=VersionView,
        handler=_read_version,
    ),
    _in_workspace(
        name="restore_version",
        description="Make the video what it was in a version, as a new version, keeping unsaved work as one first.",
        arguments=VersionArguments,
        result=VersionHistory,
        handler=_restore_version,
    ),
    _in_workspace(
        name="fork_version",
        description="Start another fork from a version and work on it, keeping unsaved work as a version first.",
        arguments=ForkVersionArguments,
        result=VersionHistory,
        handler=_fork_version,
    ),
    _in_workspace(
        name="switch_fork",
        description="Work on another fork, keeping unsaved work as a version first.",
        arguments=ForkArguments,
        result=VersionHistory,
        handler=_switch_fork,
    ),
    _in_workspace(
        name="rename_fork",
        description="Call a fork something else.",
        arguments=RenameForkArguments,
        result=VersionHistory,
        handler=_rename_fork,
    ),
    _in_workspace(
        name="read_chats",
        description="The chats about the video, the one written in last first.",
        arguments=VideoArguments,
        result=Chats,
        handler=_read_chats,
    ),
    _in_workspace(
        name="send_message",
        description="Add the person's message to a chat about the video, or to a new one, with no agent to answer it.",
        arguments=SendMessageArguments,
        result=Chats,
        handler=_send_message,
    ),
    _in_workspace(
        name="ask_agent",
        description="Send the person's message to the agent at work in the chat, or have one start on it, which goes on "
        "when the app is closed.",
        arguments=AskAgentArguments,
        result=AskedAgent,
        handler=_ask_agent,
    ),
    _in_workspace(
        name="stop_agent",
        description="Stop the agent at work in a chat, which ends a moment later.",
        arguments=ChatArguments,
        result=Done,
        handler=_stop_agent,
    ),
    _in_workspace(
        name="read_activity",
        description="What the agents of the video's chats did, or only what they did since the last time.",
        arguments=ReadActivityArguments,
        result=VideoActivity,
        handler=_read_activity,
    ),
    _anywhere(
        name="list_intelligence_models",
        description="The models an agent can run on here, or what to do when there are none.",
        arguments=NoArguments,
        result=IntelligenceModels,
        handler=_list_models,
    ),
    _anywhere(
        name="list_media_models",
        description="The models agents can make pictures and sound effects with, and which are set up here.",
        arguments=ListMediaModelsArguments,
        result=MediaModels,
        handler=_list_media_models,
    ),
    _in_workspace(
        name="list_attachable",
        description="The files to attach to a message besides those of the video.",
        arguments=VideoArguments,
        result=AttachableFiles,
        handler=_list_attachable,
    ),
    _in_workspace(
        name="list_attachable_folder",
        description="The files in a folder the person added to attach files from.",
        arguments=FolderArguments,
        result=AttachableFolder,
        handler=_list_attachable_folder,
    ),
    _in_workspace(
        name="choose_attachments",
        description="Ask the person for files to attach, in their platform's dialog.",
        arguments=NoArguments,
        result=ChosenFiles,
        handler=_choose_attachments,
    ),
    _in_workspace(
        name="add_attachment_folder",
        description="Ask the person for a folder, and keep it as one to attach files from.",
        arguments=NoArguments,
        result=ChosenFolder,
        handler=_add_attachment_folder,
    ),
    _in_workspace(
        name="pin_attachment",
        description="Pin a file to find it again, or take a file or a folder out.",
        arguments=PinArguments,
        result=Done,
        handler=_pin_attachment,
    ),
    _in_workspace(
        name="rename_chat",
        description="Give a chat another name.",
        arguments=RenameChatArguments,
        result=Chat,
        handler=_rename_chat,
    ),
    _in_workspace(
        name="delete_chat",
        description="Delete a chat about the video.",
        arguments=ChatArguments,
        result=Chats,
        handler=_delete_chat,
    ),
    _in_workspace(
        name="read_prompt",
        description="A message with everything it points at written out, to give to an agent.",
        arguments=ReadPromptArguments,
        result=Prompt,
        handler=_read_prompt,
    ),
    _anywhere(
        name="read_windows_app",
        description="What the Windows app that started this server is like: its version, a newer one to update to, "
        "whether it starts when the person signs in, and who its Agent Skill is installed for; null when the server "
        "was started any other way.",
        arguments=NoArguments,
        result=StartedBy,
        handler=_read_windows_app,
    ),
    _anywhere(
        name="change_windows_app",
        description="Change the settings given of the Windows app, leaving the others, and return what it is like "
        f"after. {FOR_WINDOWS_APP}",
        arguments=ChangeWindowsAppArguments,
        result=WindowsApp,
        handler=_change_windows_app,
    ),
    _anywhere(
        name="check_for_update",
        description="Have the Windows app look for a newer version now, and return what it is like after, with the "
        f"version in `update`. {FOR_WINDOWS_APP}",
        arguments=NoArguments,
        result=WindowsApp,
        handler=_check_for_update,
    ),
    _anywhere(
        name="install_update",
        description="Have the Windows app download the newer version and install it, which ends this server once it "
        "has answered, and starts the new one on the same port when done. Refused while something is being recorded or exported. "
        f"{FOR_WINDOWS_APP}",
        arguments=NoArguments,
        result=WindowsApp,
        handler=_install_update,
    ),
    _anywhere(
        name="install_agent_provider",
        description="Have the Windows app install the tool again with an agent provider it lacks, in a window of its "
        "own that asks about anything running from the tool first, which ends this server once it has answered, and "
        "starts it again on the same port when done. Refused while something is being recorded or exported. "
        f"{FOR_WINDOWS_APP}",
        arguments=AgentProviderArguments,
        result=WindowsApp,
        handler=_install_agent_provider,
    ),
    _anywhere(
        name="list_skill_agents",
        description="The agents the Windows app's Agent Skill can be installed for, as the skills CLI lists them, with "
        "those on this computer that have it. The first call gets the skills CLI ready, which can take minutes. "
        f"{FOR_WINDOWS_APP}",
        arguments=NoArguments,
        result=SkillAgents,
        handler=_list_skill_agents,
    ),
    _anywhere(
        name="install_skill",
        description="Have the Windows app install its Agent Skill in the shared folder and for these agents, and take "
        f"it from the others. {FOR_WINDOWS_APP}",
        arguments=InstallSkillArguments,
        result=WindowsApp,
        handler=_install_skill,
    ),
    _anywhere(
        name="remove_skill",
        description=f"Have the Windows app remove its Agent Skill from every agent. {FOR_WINDOWS_APP}",
        arguments=NoArguments,
        result=WindowsApp,
        handler=_remove_skill,
    ),
)
