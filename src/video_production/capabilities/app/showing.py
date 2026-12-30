"""What one app shows while it runs: its workspace, which the person switches, and what its tools work with."""

from collections.abc import Awaitable, Callable, Generator
import contextlib
from dataclasses import dataclass
from pathlib import Path
import threading
from typing import Any, Protocol
from urllib.parse import quote

from video_production.capabilities.app.attachments import Attachments
from video_production.capabilities.app.exporting import Export
from video_production.capabilities.app.hotkey import RecordingHotkey
from video_production.capabilities.app.previews import Device, Preview
from video_production.capabilities.app.settings import read_app_settings
from video_production.capabilities.app.windows_app import Doing, WindowsAppAddress
from video_production.capabilities.app.workspaces import (
    forget_workspace,
    last_workspace,
    read_app_workspaces,
    record_workspace,
)
from video_production.schemas import (
    AppWorkspaces,
    Asset,
    AssetImports,
    AssetKind,
    AssetListing,
    Chat,
    Chats,
    Component,
    ComponentLibrary,
    ExportedVideo,
    ExportListing,
    Filmstrip,
    HotkeyFailure,
    IntelligenceModels,
    MediaModels,
    Peaks,
    Prompt,
    RecordedFiles,
    RecordingDevice,
    RecordingPick,
    RecordingProgress,
    RecordingSources,
    RecordingWindow,
    ReferenceListing,
    RunRecord,
    SavedVideo,
    VersionHistory,
    VersionView,
    Video,
    VideoActivity,
    VideoChanges,
    VideoListing,
    VideoPlan,
    VideoProductionError,
    VideoSummary,
)
from video_production.shared.runs.runs import Run
from video_production.shared.store import resolve_workspace


class Camera(Device, Protocol):
    """A camera that is on, as `lib.open_recording_camera` returns one."""

    def picture(self) -> bytes | None: ...


class Microphone(Device, Protocol):
    """A microphone that is listened to, as `lib.open_recording_microphone` returns one."""

    def level(self) -> float: ...


class Recording(Protocol):
    """A recording that goes on, as `lib.start_recording` returns one."""

    video: str
    directory: Path

    def progress(self) -> RecordingProgress: ...
    def stop(self) -> RecordedFiles: ...
    def close(self) -> None: ...


@dataclass(frozen=True)
class Library:
    """The capabilities the app's tools call, each as `lib` has it. They are passed in, so the app stays a surface."""

    list_videos: Callable[..., VideoListing]
    create_video: Callable[..., VideoSummary]
    create_plan: Callable[..., VideoPlan]
    duplicate_video: Callable[..., VideoSummary]
    delete_video: Callable[..., None]
    read_video: Callable[..., Video]
    save_video: Callable[..., SavedVideo]
    read_changes: Callable[..., VideoChanges]
    first_picture: Callable[[Path], tuple[str, float] | None]
    list_assets: Callable[..., AssetListing]
    list_references: Callable[..., ReferenceListing]
    add_references: Callable[..., AssetImports]
    import_assets: Callable[..., AssetImports]
    incoming_asset: Callable[[str, str | None, Path], contextlib.AbstractContextManager[tuple[Path, list[str]]]]
    read_asset: Callable[[str, Path], Asset]
    create_asset_folder: Callable[..., str]
    move_asset: Callable[..., str]
    copy_asset: Callable[..., str]
    delete_asset: Callable[..., None]
    read_filmstrip: Callable[..., Filmstrip]
    read_thumbnail: Callable[..., Path]
    read_attachment_picture: Callable[..., Path]
    asset_kinds: dict[str, AssetKind]
    read_peaks: Callable[..., Peaks]
    read_sound: Callable[..., bytes]
    list_exports: Callable[..., ExportListing]
    export_video: Callable[..., ExportedVideo]
    list_recording_sources: Callable[[], RecordingSources]
    read_recording_picture: Callable[..., bytes | None]
    open_recording_window: Callable[[str], None]
    open_recording_camera: Callable[[str], Camera]
    open_recording_microphone: Callable[[str], Microphone]
    start_recording: Callable[..., Recording]
    list_components: Callable[..., ComponentLibrary]
    copy_component: Callable[..., Component]
    builtin_components: Path
    list_versions: Callable[..., VersionHistory]
    save_version: Callable[..., VersionHistory]
    discard_changes: Callable[..., VersionHistory]
    read_version: Callable[..., VersionView]
    restore_version: Callable[..., VersionHistory]
    fork_version: Callable[..., VersionHistory]
    switch_fork: Callable[..., VersionHistory]
    rename_fork: Callable[..., VersionHistory]
    read_chats: Callable[..., Chats]
    send_message: Callable[..., Chats]
    rename_chat: Callable[..., Chat]
    delete_chat: Callable[..., Chats]
    read_prompt: Callable[..., Prompt]
    list_intelligence_models: Callable[[], IntelligenceModels]
    list_media_models: Callable[[bool], MediaModels]
    produce_video: Callable[..., Awaitable[Run]]
    steer_video: Callable[..., RunRecord]
    cancel_video: Callable[..., RunRecord]
    read_video_activity: Callable[..., VideoActivity]


@dataclass(frozen=True)
class Windows:
    """The windows of the person's own machine the app asks them in, and shows them files in."""

    choose_files: Callable[[Path, str, str], list[Path]]
    choose_folder: Callable[[Path, str, str, bool], Path | None]
    show_in_file_manager: Callable[[Path], None]


class Showing:
    """The workspace an app shows, and what goes with it: the capabilities its tools call, and where its settings and
    the workspaces opened in it are kept."""

    def __init__(
        self,
        workspace: Path | None,
        library: Library,
        windows: Windows,
        settings_path: Path,
        workspaces_path: Path,
        windows_app: WindowsAppAddress | None,
    ) -> None:
        # None until one is picked, when none was given and none opened before is still a folder.
        self.workspace = resolve_workspace(workspace) if workspace is not None else last_workspace(workspaces_path)
        self.library = library
        self.windows = windows
        self.settings_path = settings_path
        self.workspaces_path = workspaces_path
        # None when the Windows app is not what started this process.
        self.windows_app = windows_app
        # Where the stage's page and files are served, once they are, with the token in it and no slash at the end.
        self.stage_url = ""
        # Where the person last chose files from, which is where the next dialog opens.
        self.chosen_folder: Path | None = None
        # What they chose to attach, which the page may then read and send.
        self.chosen_files: set[Path] = set()
        # The video a page last showed to the person, with its workspace, which the hotkey records into.
        self.seen: tuple[Path, str] | None = None
        # Those that are over and not taken in by a page yet, and then the one under way.
        self.recordings: list[Recording] = []
        self.hotkey = RecordingHotkey(self.press_hotkey, settings_path)
        self.hotkey_failure: HotkeyFailure | None = None
        # Held while a recording is started, stopped, or taken in.
        self._recording_lock = threading.Lock()
        self.camera = Preview(library.open_recording_camera, self._is_recording)
        self.microphone = Preview(library.open_recording_microphone, self._is_recording)
        # The one under way, or the last that is over, until the person has seen it.
        self.export: Export | None = None
        # Held while an export is started or taken away.
        self._export_lock = threading.Lock()
        self._lock = threading.Lock()
        # Held while a dialog is showing, so a second click does not show another.
        self._asking = threading.Lock()

    def for_call(self, sent: str | None) -> Path:
        """The workspace the app shows as a call arrives, which the call works in to its end. Refuses a call sent for
        another, as one on its way while the app switched, and one that comes before a workspace is picked or once its
        folder is gone, which a write there would make again, empty."""
        current = self.workspace
        if sent is not None and (current is None or Path(sent) != current):
            raise VideoProductionError(
                f"The app now shows {current or 'no workspace'}, so this call, sent for {sent}, was not made. Read "
                "`read_app_workspaces`, and call again for the workspace it shows.",
                "workspace-changed",
            )
        if current is None:
            raise VideoProductionError(
                "The app shows no workspace yet. Pick one in it, or start it with --workspace naming the project's "
                "top-level directory.",
                "no-workspace",
            )
        if not current.is_dir():
            raise VideoProductionError(
                f"The workspace {current} is no longer a folder. Pick another in the app.", "no-such-workspace"
            )
        return current

    def switch(self, workspace: Path) -> None:
        """Show the videos in `workspace`, or in the workspace of the `.video-production` it names."""
        # Resolved first, so a path the app cannot show is refused before the app switches to it.
        self.workspace = resolve_workspace(workspace)

    def record(self) -> None:
        """Keep the workspace the app shows as the one opened last, for the next app to open on and to offer."""
        workspace = self.workspace
        if workspace is None:
            return
        # Losing it costs only an entry in what the app offers to switch to, so an app that cannot keep it still opens.
        with self._lock, contextlib.suppress(OSError):
            record_workspace(workspace, self.workspaces_path)

    def workspaces(self) -> AppWorkspaces:
        return read_app_workspaces(self.workspace, self.workspaces_path)

    def forget(self, workspace: Path) -> AppWorkspaces:
        try:
            with self._lock:
                forget_workspace(workspace.resolve(), self.workspaces_path)
        except OSError as error:
            raise VideoProductionError(
                f"Could not forget {workspace} in {self.workspaces_path}: {error}. Check that the folder can be "
                "written."
            ) from None
        return self.workspaces()

    def going(self) -> Recording | None:
        """The recording under way."""
        return next((each for each in self.recordings if not each.progress().has_ended), None)

    def _is_recording(self) -> bool:
        return self._recording_lock.locked() or self.going() is not None

    def start_recording(self, camera: str | None, **asked: Any) -> None:
        """Start a recording with what `lib.start_recording` takes, unless one is under way."""
        with self._recording_lock:
            going = self.going()
            if going is not None:
                raise VideoProductionError(
                    f"The app is already recording for {going.video}. Stop that first.", "already-recording"
                )
            seen = self.camera.take(camera)
            self.microphone.take(None)
            try:
                started = self.library.start_recording(**asked, camera=seen or camera)
            except VideoProductionError:
                if seen is not None:
                    seen.close()
                raise
            self.recordings = [*self.recordings, started]

    def stop_recording(self) -> None:
        """Stop the recording under way, and return once it is saved and can be taken in."""
        with self._recording_lock:
            going = self.going()
            if going is None:
                raise VideoProductionError("The app is not recording anything.", "not-recording")
            try:
                going.stop()
            except VideoProductionError:
                self.recordings = [each for each in self.recordings if each is not going]
                raise

    def end_recording(self) -> None:
        """Have the recording under way saved as it is, as the app closes."""
        going = self.going()
        if going is not None:
            # Without the lock, which whoever waits for it to be made smaller holds.
            going.close()
        with self._recording_lock:
            going = self.going()
            if going is not None:
                going.close()

    def take_recording(self, directory: Path) -> RecordedFiles | None:
        """The files of the oldest recording that is over and was for the video in `directory`, which only the first who
        asks gets; None when there is none."""
        with self._recording_lock:
            over = [each for each in self.recordings if each.directory == directory and each.progress().has_ended]
            if not over:
                return None
            self.recordings = [each for each in self.recordings if each is not over[0]]
        return over[0].stop()

    def press_hotkey(self) -> None:
        """Stop the recording under way, or else record what the person picked last into the video they last saw."""
        self._from_outside(self._record_as_picked if self.going() is None else self.stop_recording)

    def stop_from_outside(self) -> None:
        """Stop the recording under way, if there is one, for a person who may not see the app."""

        def stop() -> None:
            try:
                self.stop_recording()
            except VideoProductionError as error:
                # Asked twice, as while its files are made smaller, or as it ended by itself.
                if error.reason != "not-recording":
                    raise

        self._from_outside(stop)

    def doing(self) -> Doing:
        """What the app does that ending it cuts short."""
        export = self.export
        return Doing(recording=self.going() is not None, exporting=export is not None and export.is_going())

    def _from_outside(self, do: Callable[[], None]) -> None:
        _, video = self.seen or (None, None)
        try:
            do()
        except Exception as error:  # the next time still works, and the app says what went wrong
            number = self.hotkey_failure.number + 1 if self.hotkey_failure else 1
            reason = getattr(error, "reason", None)
            self.hotkey_failure = HotkeyFailure(number=number, video=video, message=str(error), reason=reason)

    def _record_as_picked(self) -> None:
        settings = read_app_settings(self.settings_path)
        workspace, video = self.seen or (None, None)
        picks = settings.record_picks
        wanted = picks or settings.record_microphone or settings.record_camera
        if video is None or workspace != self.workspace or not wanted:
            raise VideoProductionError("Open a video in the app, and pick what to record.", "nothing-picked")
        there = self.library.list_recording_sources()
        # Those that are left are recorded, since whoever pressed the keys may not see the app.
        monitors = [each.number for each in there.monitors if any(each.number == pick.monitor for pick in picks)]
        found = [_window_picked(pick, there.windows) for pick in picks if pick.window is not None]
        windows = list(dict.fromkeys(each for each in found if each is not None))
        microphone = _device_picked(settings.record_microphone, there.microphones)
        camera = _device_picked(settings.record_camera, there.cameras)
        # A camera or a microphone alone is only what they meant when they picked nothing else.
        if not monitors and not windows and (picks or not (microphone or camera)):
            raise VideoProductionError(
                "What was picked last is no longer open. Open it, or pick something else.", "pick-gone"
            )
        self.start_recording(
            video=video,
            windows=windows,
            monitors=monitors,
            sound=settings.record_sound,
            pointer=settings.record_pointer,
            microphone=microphone,
            camera=camera,
            quality=settings.record_quality,
            fps=settings.record_fps,
            size=settings.record_size,
            shrink=settings.record_shrink,
            workspace=workspace,
        )

    def start_export(self, video: str, **asked: Any) -> None:
        """Start an export with what `lib.export_video` takes, unless one is under way."""
        with self._export_lock:
            if self.export is not None and self.export.is_going():
                raise VideoProductionError(
                    f"The app is already exporting {self.export.video}. Wait for it, or cancel it.", "already-exporting"
                )
            started = Export(video, lambda follow: self.library.export_video(video=video, on_progress=follow, **asked))
            started.begin()
            self.export = started

    def end_export(self) -> None:
        """Cancel the export under way, or forget the one that is over."""
        with self._export_lock:
            if self.export is not None:
                self.export.cancel()
            self.export = None

    def attachments(self, workspace: Path) -> Attachments:
        """What there is to attach to a message about a video of the workspace."""
        return Attachments(workspace, self.library.asset_kinds)

    def media_url(self, video: str) -> str:
        """Where the stage's origin has what a video is made of, with no slash at the end."""
        return f"{self.stage_url}/videos/{quote(video, safe='')}"

    @contextlib.contextmanager
    def asking(self) -> Generator[None]:
        """Held while a window asks the person for something, one window at a time."""
        if not self._asking.acquire(blocking=False):
            raise VideoProductionError(
                "A window asking for something is already open. Answer it first; it may be behind another window.",
                "dialog-open",
            )
        try:
            yield
        finally:
            self._asking.release()


def _device_picked(pick: str | None, devices: list[RecordingDevice]) -> str | None:
    """The id of the microphone or camera to record: the one that was picked, or the default in its place while it is
    not connected; None when none is wanted, or there."""
    if pick is None or not devices:
        return None
    return pick if any(each.id == pick for each in devices) else devices[0].id


def _window_picked(pick: RecordingPick, windows: list[RecordingWindow]) -> str | None:
    """The id of the window that was picked, or of the only one its program has now; None when it is not open."""
    # Windows gives the id of a window that was closed to others later.
    same = [each for each in windows if each.program == pick.program]
    found = next((each for each in same if each.id == pick.window), same[0] if len(same) == 1 else None)
    return None if found is None else found.id
