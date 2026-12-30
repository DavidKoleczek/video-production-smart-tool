"""A workspace on disk: the videos in it, and in each one the folder where the tool keeps its own files."""

from pathlib import Path

from video_production.schemas import VIDEO_FOLDER, VideoProductionError

DOCUMENT = "video.json"
ASSETS_FOLDER = "assets"
REFERENCES_FOLDER = ".references"
COMPONENTS_FOLDER = "components"
EXPORTS_FOLDER = "exports"
DATA_FOLDER = ".agents"
CACHE_FOLDER = "cache"
GITIGNORE = Path(__file__).with_name("workspace.gitignore")


def resolve_workspace(workspace: Path | None) -> Path:
    """The workspace as an absolute path, the working directory when None, refusing one that is not a folder.

    A `.video-production` given in its place stands for its workspace, the folder that holds it.
    """
    resolved = (workspace or Path.cwd()).resolve()
    if resolved.name == VIDEO_FOLDER:
        resolved = resolved.parent
    if not resolved.is_dir():
        raise VideoProductionError(
            f"{resolved} is not a folder, so it cannot be the workspace. Pass the project's top-level directory as "
            "--workspace.",
            "no-such-workspace",
        )
    return resolved


def videos_directory(workspace: Path | None) -> Path:
    """The workspace's `.video-production`, whether or not it is there yet."""
    return resolve_workspace(workspace) / VIDEO_FOLDER


def make_videos_directory(workspace: Path | None) -> Path:
    """The workspace's `.video-production`, made when it is missing, with a .gitignore that leaves out what a project does
    not need. That is only written when there is none, so a project can change what it keeps."""
    root = videos_directory(workspace)
    root.mkdir(exist_ok=True)
    gitignore = root / ".gitignore"
    if not gitignore.exists():
        gitignore.write_text(GITIGNORE.read_text(encoding="utf-8"), encoding="utf-8")
    return root


def video_ids(workspace: Path | None) -> list[str]:
    """The videos of the workspace, by the names of their folders. A folder is a video when it has a document."""
    root = videos_directory(workspace)
    if not root.is_dir():
        return []
    return sorted(each.name for each in root.iterdir() if is_video(each))


def is_video(directory: Path) -> bool:
    return not directory.name.startswith(".") and (directory / DOCUMENT).is_file()


def video_directory(video: str, workspace: Path | None) -> Path:
    """The folder of the video named `video`, refusing a name the workspace has no video by."""
    root = videos_directory(workspace)
    ids = video_ids(workspace)
    # As the folder is named, since Windows and macOS find it whatever the case.
    named = next((each for each in ids if each.casefold() == video.casefold()), None)
    if named is None:
        raise VideoProductionError(
            f"There is no video named {video!r} in {root}. The videos there: {', '.join(ids) or 'none'}. Name one of "
            "them, or pass the --workspace it is in.",
            "no-such-video",
        )
    return root / named


def data_directory(directory: Path) -> Path:
    """Where the tool keeps its own files for the video in `directory`, made when it is missing."""
    data = directory / DATA_FOLDER
    # Not with what it is in, which would make the folder of a video deleted meanwhile again.
    data.mkdir(exist_ok=True)
    return data


def references_directory(directory: Path) -> Path:
    """Where the references of the video in `directory` are kept, made when it is missing."""
    references = directory / REFERENCES_FOLDER
    references.mkdir(exist_ok=True)
    return references


def cache_directory(directory: Path) -> Path:
    """Where what can be made again is kept for the video in `directory`."""
    cache = data_directory(directory) / CACHE_FOLDER
    cache.mkdir(exist_ok=True)
    return cache
