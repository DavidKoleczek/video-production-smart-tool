"""The videos of a workspace: list them, make one, copy one, and delete one."""

from collections.abc import Callable
import contextlib
from datetime import UTC, datetime
from pathlib import Path
import secrets
import shutil

from pydantic import ValidationError

from video_production.schemas import (
    DOCUMENT_FORMAT,
    Canvas,
    MediaContent,
    Sequence,
    SequenceContent,
    Track,
    VideoDocument,
    VideoListing,
    VideoPlan,
    VideoProductionError,
    VideoSummary,
)
from video_production.shared import trash
from video_production.shared.documents import length_of, read_document, write_document
from video_production.shared.files import rename
from video_production.shared.names import free_slug, slug
from video_production.shared.plans import PLAN, plan_data
from video_production.shared.store import (
    ASSETS_FOLDER,
    COMPONENTS_FOLDER,
    DATA_FOLDER,
    DOCUMENT,
    EXPORTS_FOLDER,
    data_directory,
    make_videos_directory,
    references_directory,
    video_directory,
    video_ids,
    videos_directory,
)

MAIN = "main"
# Visual tracks from the bottom of the picture to the top, then audio tracks from the first down.
BLANK_TRACKS = (
    Track(id="video-1", kind="visual", name="Video"),
    Track(id="overlay", kind="visual", name="Overlay"),
    Track(id="voice", kind="audio", name="Voice"),
    Track(id="music", kind="audio", name="Music"),
    Track(id="effects", kind="audio", name="Effects"),
)


def list_videos(workspace: Path | None = None) -> VideoListing:
    """Every video in the workspace, the one changed last first. A workspace with none yet lists as empty."""
    root = videos_directory(workspace)
    videos: list[VideoSummary] = []
    for id in video_ids(workspace):
        # A video deleted since the directory was read is left out.
        with contextlib.suppress(FileNotFoundError):
            videos.append(summary_of(root / id))
    videos.sort(key=lambda video: video.modified, reverse=True)
    return VideoListing(workspace=root.parent, directory=root, videos=videos)


def summary_of(directory: Path) -> VideoSummary:
    """The video in `directory`, as a list of them shows it."""
    modified = datetime.fromtimestamp((directory / DOCUMENT).stat().st_mtime, UTC).isoformat()
    try:
        document = read_document(directory).document
    except VideoProductionError as error:
        return VideoSummary(
            id=directory.name,
            title=directory.name,
            width=0,
            height=0,
            fps=0,
            duration=0,
            clips=0,
            modified=modified,
            problem=str(error),
        )
    main = document.sequences.get(document.main)
    return VideoSummary(
        id=directory.name,
        title=document.title,
        width=document.canvas.width,
        height=document.canvas.height,
        fps=document.fps,
        duration=length_of(main),
        clips=len(main.clips) if main is not None else 0,
        modified=modified,
    )


def create_video(
    title: str, width: int, height: int, fps: float, plan: VideoPlan | None = None, workspace: Path | None = None
) -> Path:
    """Make a blank video, and return its folder."""
    title = _titled(title)
    document = _blank(title, width, height, fps)
    if plan is not None:
        document.meta[PLAN] = plan_data(plan)
    return _made(title, workspace, lambda directory: write_document(directory, document))


def duplicate_video(video: str, title: str | None = None, workspace: Path | None = None) -> Path:
    """Copy a video with its files and its own components, and return the copy's folder. Its versions and chats stay
    with the first."""
    source = video_directory(video, workspace)
    named = _titled(title or f"{read_document(source).document.title} copy")
    return _made(named, workspace, lambda directory: _copy(source, directory, named))


def delete_video(video: str, workspace: Path | None = None) -> None:
    """Move a video, with everything in its folder, to the trash."""
    trash.send(video_directory(video, workspace))


def first_picture(directory: Path) -> tuple[str, float] | None:
    """The file of the first clip of footage or a picture in the video in `directory`, in the sequences it plays too,
    and where in it that clip starts; None when it has none."""
    try:
        document = read_document(directory).document
    except VideoProductionError:
        return None
    return _first_picture(document, document.main, directory, ())


def _first_picture(
    document: VideoDocument, id: str, directory: Path, inside: tuple[str, ...]
) -> tuple[str, float] | None:
    sequence = document.sequences.get(id)
    # One that plays itself is wrong, but its video is still listed.
    if sequence is None or id in inside:
        return None
    visual = {track.id for track in sequence.tracks if track.kind == "visual"}
    clips = [clip for clip in sequence.clips.values() if clip.track in visual and clip.enabled]
    for clip in sorted(clips, key=lambda clip: clip.start):
        content = clip.content
        if isinstance(content, MediaContent) and (directory / content.asset).is_file():
            return content.asset, content.source_in
        if isinstance(content, SequenceContent):
            found = _first_picture(document, content.sequence, directory, (*inside, id))
            if found is not None:
                return found
    return None


def _titled(title: str) -> str:
    title = " ".join(title.split())
    if not title:
        raise VideoProductionError("A video needs a title. Pass one, such as --title 'City tour'.", "no-title")
    return title


def _made(title: str, workspace: Path | None, fill: Callable[[Path], object]) -> Path:
    """Have `fill` make a video aside, and give it a folder of its own, named after `title`, once it is whole."""
    root = make_videos_directory(workspace)
    # Hidden, so a listing never has a video that is still being made.
    partial = root / f".{secrets.token_hex(6)}"
    try:
        partial.mkdir()
        fill(partial)
        (partial / ASSETS_FOLDER).mkdir(exist_ok=True)
        references_directory(partial)
        data_directory(partial)
        # The workspace's shared components have the folder of that name.
        id = free_slug(slug(title, "video"), lambda name: name == COMPONENTS_FOLDER or (root / name).exists())
        rename(partial, root / id)
    except OSError as error:
        raise VideoProductionError(
            f"The video could not be made in {root}: {error}. Check that the folder can be written and the disk has "
            "room."
        ) from None
    finally:
        shutil.rmtree(partial, ignore_errors=True)
    return root / id


def _blank(title: str, width: int, height: int, fps: float) -> VideoDocument:
    try:
        return VideoDocument(
            format=DOCUMENT_FORMAT,
            title=title,
            canvas=Canvas(width=width, height=height),
            fps=fps,
            main=MAIN,
            sequences={MAIN: Sequence(tracks=list(BLANK_TRACKS))},
        )
    except ValidationError as error:
        problem = error.errors()[0]
        raise VideoProductionError(
            f"{problem['input']} cannot be the {problem['loc'][-1]} of a video: {problem['msg']}.", "bad-size"
        ) from None


def _copy(source: Path, directory: Path, title: str) -> None:
    for each in source.iterdir():
        if each.name in (DATA_FOLDER, EXPORTS_FOLDER):
            continue
        if each.is_dir():
            shutil.copytree(each, directory / each.name, dirs_exist_ok=True)
        else:
            shutil.copyfile(each, directory / each.name)
    document = read_document(directory).document
    write_document(directory, document.model_copy(update={"title": title}))
