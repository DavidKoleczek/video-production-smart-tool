"""The versions of a video, and the forks they are on: save one, look at one, go back to one, and try another direction
from one."""

from collections.abc import Generator
import contextlib
from datetime import UTC, datetime
import hashlib
from pathlib import Path

from video_production.capabilities.versions.parts import NOT_DRAWN, changed_parts
from video_production.capabilities.versions.store import (
    FOLDER,
    Index,
    Working,
    clear_working,
    content,
    files_now,
    hashes,
    keep,
    put_back,
    read_index,
    read_working,
    write_index,
    write_working,
)
from video_production.schemas import (
    Author,
    Fork,
    KeptVideo,
    Version,
    VersionHistory,
    VersionView,
    VideoPart,
    VideoProductionError,
)
from video_production.shared.documents import changing, document_revision, document_text, length_of, parse_document
from video_production.shared.files import locked, write_atomically, writing
from video_production.shared.names import free_slug, slug
from video_production.shared.runs import store as run_store
from video_production.shared.store import DATA_FOLDER, DOCUMENT, cache_directory, data_directory, video_directory

FIRST_FORK = "Main"
FIRST_LABEL = "Created"
BEFORE_AGENT = "Before agent changes"


def list_versions(video: str, workspace: Path | None = None) -> VersionHistory:
    """Every version of the video, oldest first, its forks, and whether it changed since the newest of the current
    one."""
    directory = video_directory(video, workspace)
    return _history(directory, read_index(directory))


def save_version(
    video: str,
    label: str,
    author: Author,
    workspace: Path | None = None,
    if_changed: bool = False,
) -> VersionHistory:
    """Keep the video as it is now, as the newest version of the fork being worked on.

    With `if_changed`, only when a part of it is not as in the newest version of that fork.
    """
    with _changing(video, workspace) as (directory, index):
        if not if_changed or _unsaved_parts(directory, index):
            _save(directory, index, label, author, automatic=False)
        clear_working(directory)
    return _history(directory, index)


def keep_before_run(video: str, run: str, workspace: Path | None = None) -> KeptVideo:
    """Keep the video as the agent of `run` finds it, so all it does can be taken back. What is worth a version and in
    none yet is saved as an automatic one, by whoever made it."""
    with _changing(video, workspace) as (directory, index):
        working = read_working(directory)
        author = Author(kind="agent") if working is None else working.author
        head = index.head()
        if head is None or _unsaved_parts(directory, index):
            head = _save(directory, index, BEFORE_AGENT, author, automatic=True)
        # Also when `head` has the same, since going back to a version leaves a new one and this need not.
        state = _keep_state(directory, index, f"{run}-start", head, author)
        clear_working(directory)
    return KeptVideo(id=state.id, version=head.id)


def keep_after_run(video: str, run: str, label: str, author: Author, workspace: Path | None = None) -> KeptVideo:
    """Keep the video as the agent of `run` leaves it, as a version called `label` when it is worth one."""
    with _changing(video, workspace) as (directory, index):
        head = index.head()
        if head is None or _unsaved_parts(directory, index):
            kept = head = _save(directory, index, label, author, automatic=False, run=run)
        else:
            kept = _keep_state(directory, index, f"{run}-end", head, author) if _unsaved(directory, index) else head
        clear_working(directory)
    return KeptVideo(id=kept.id, version=head.id)


def discard_changes(video: str, workspace: Path | None = None) -> VersionHistory:
    """Return the timeline and the video's own components to the newest version of the current fork without creating a
    new version. The title and the plan stay as they are."""
    with _changing(video, workspace) as (directory, index):
        head = index.head()
        if head is None:
            raise VideoProductionError(
                "This video has no saved version to return to yet. Save a version first.", "no-versions"
            )
        if {"timeline", "components"} & set(_unsaved_parts(directory, index)):
            put_back(directory, head, _with_title_and_plan(content(directory, head, DOCUMENT), files_now(directory)))
        working = read_working(directory)
        if working is None or not _unsaved(directory, index):
            clear_working(directory)
        else:
            write_working(directory, working.model_copy(update={"revision": document_revision(directory)}))
    return _history(directory, index)


def read_version(video: str, version: str, workspace: Path | None = None) -> VersionView:
    """A version, and the document as it was in it."""
    directory = video_directory(video, workspace)
    found = read_index(directory).version_or_state(version)
    text = content(directory, found, DOCUMENT).decode("utf-8", errors="replace")
    return VersionView(version=found, document=parse_document(text, f"{DOCUMENT} of version {found.number}"))


def unpack_version(video: str, version: str, workspace: Path | None = None) -> Path:
    """The files of a version, the document and the video's own components, in a folder of the video's cache."""
    directory = video_directory(video, workspace)
    found = read_index(directory).version(version)
    # By what is in it, which a number says only as long as nobody starts over with no versions.
    name = hashlib.sha256(repr(sorted(found.files.items())).encode("utf-8")).hexdigest()[:16]
    folder = cache_directory(directory) / f"version-{name}"
    for path in found.files:
        target = folder / path
        if not target.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            write_atomically(target, content(directory, found, path))
    return folder


def restore_version(video: str, version: str, author: Author, workspace: Path | None = None) -> VersionHistory:
    """Make the video what it was in `version`, as a new version on top of the fork being worked on.

    `version` can also be how an agent found the video, in which case a new version is only saved when it is worth one.
    """
    with _changing(video, workspace) as (directory, index):
        found = index.version_or_state(version)
        if found in index.run_states:
            _take_back(directory, index, found, author)
            return _history(directory, index)
        head = _kept_head(directory, index, f"Before going back to version {found.number}", author)
        if head.files != found.files:
            put_back(directory, found)
            # One from another fork is taken up, as a suggestion is, rather than gone back to.
            how = "Went back to" if found.fork == index.current else "Took"
            _save(directory, index, f"{how} version {found.number}, {found.label}", author, automatic=False)
        clear_working(directory)
    return _history(directory, index)


def fork_version(
    video: str, name: str, author: Author, version: str | None = None, workspace: Path | None = None
) -> VersionHistory:
    """Start another fork called `name` from `version`, or from the video as it is now when None, and work on it."""
    name = _named(name)
    with _changing(video, workspace) as (directory, index):
        found = None if version is None else index.version(version)
        head = _kept_head(directory, index, f"Before trying {name}", author)
        start = found or head
        if head.files != start.files:
            put_back(directory, start)
        fork = Fork(id=_fork_id(name, index), name=name, head=start.id)
        index.forks.append(fork)
        index.current = fork.id
        clear_working(directory)
    return _history(directory, index)


def switch_fork(video: str, fork: str, author: Author, workspace: Path | None = None) -> VersionHistory:
    """Work on another fork, with the video as it was in the newest version there."""
    with _changing(video, workspace) as (directory, index):
        found = index.fork(fork)
        if found.id != index.current:
            _kept_head(directory, index, f"Before switching to {found.name}", author)
            put_back(directory, index.version(found.head))
            index.current = found.id
            clear_working(directory)
    return _history(directory, index)


def rename_fork(video: str, fork: str, name: str, workspace: Path | None = None) -> VersionHistory:
    """Call a fork something else."""
    with _changing(video, workspace) as (directory, index):
        index.fork(fork).name = _named(name)
    return _history(directory, index)


def is_shared(video: str, since: str, workspace: Path | None = None) -> bool:
    """Whether a person changed the video after its version `since`, in a version or in what is in none yet."""
    directory = video_directory(video, workspace)
    index = read_index(directory)
    after = index.version_or_state(since).number
    working = read_working(directory)
    return (working is not None and (working.has_person or working.author.kind == "person")) or any(
        each.author.kind == "person" for each in index.versions if each.number > after
    )


def before_write(directory: Path, kept_revision: str, author: Author) -> None:
    """Keep an automatic snapshot when edits cross between the person and an agent, so neither side's uncommitted work
    is folded into the other's. Caller holds `changing(directory)`.

    None is kept while an agent of the tool is at work, since what it and the person change meanwhile is saved together
    once it is done, and how the video was before is kept already.
    """
    kept = data_directory(directory) / FOLDER
    kept.mkdir(exist_ok=True)
    with locked(kept / "index"), writing(directory):
        index = read_index(directory)
        if (
            index.head() is None
            or run_store.going(run_store.load_runs(directory / DATA_FOLDER))
            or not _unsaved_parts(directory, index)
        ):
            return
        working = read_working(directory)
        if author.kind == "agent":
            if working is not None and working.author.kind == "person":
                _save(directory, index, BEFORE_AGENT, working.author, automatic=True)
                write_index(directory, index)
                clear_working(directory)
        elif working is None or working.author.kind != "person" or working.revision != kept_revision:
            who = working.author if working is not None and working.author.kind == "agent" else Author(kind="agent")
            _save(directory, index, "Agent changes", who, automatic=True)
            write_index(directory, index)
            clear_working(directory)


def after_write(directory: Path, new_revision: str, author: Author) -> None:
    """Record who made the current uncommitted edit on disk, or clear it once the video matches its newest version.
    Caller holds `changing(directory)` when called from a save."""
    kept = data_directory(directory) / FOLDER
    kept.mkdir(exist_ok=True)
    with locked(kept / "index"), writing(directory):
        index = read_index(directory)
        if _unsaved(directory, index):
            before = read_working(directory)
            has_person = (
                author.kind == "agent" and before is not None and (before.has_person or before.author.kind == "person")
            )
            write_working(directory, Working(author=author, revision=new_revision, has_person=has_person))
        else:
            clear_working(directory)


def versions_revision(directory: Path) -> str:
    """Changes whenever the versions of the video in `directory` do, and when it comes to have unsaved changes."""
    index = read_index(directory)
    said = f"{index.model_dump_json()} {_unsaved(directory, index)} {_unsaved_parts(directory, index)}"
    return hashlib.sha256(said.encode("utf-8")).hexdigest()[:16]


@contextlib.contextmanager
def _changing(video: str, workspace: Path | None) -> Generator[tuple[Path, Index]]:
    """The versions of the video for the block to change, which are kept when it ends without a failure. Nothing else
    changes them or the document meanwhile."""
    directory = video_directory(video, workspace)
    kept = data_directory(directory) / FOLDER
    kept.mkdir(exist_ok=True)
    with changing(directory), locked(kept / "index"), writing(directory):
        index = read_index(directory)
        yield directory, index
        write_index(directory, index)


def _history(directory: Path, index: Index) -> VersionHistory:
    return VersionHistory(
        versions=index.versions,
        forks=index.forks,
        current=index.current,
        unsaved=_unsaved(directory, index),
        unsaved_parts=_unsaved_parts(directory, index),
    )


def _unsaved(directory: Path, index: Index) -> bool:
    head = index.head()
    return head is None or head.files != hashes(files_now(directory))


def _unsaved_parts(directory: Path, index: Index) -> list[VideoPart]:
    """The parts that make the video worth a version."""
    head = index.head()
    return ["timeline"] if head is None else changed_parts(directory, head, files_now(directory))


def _keep_state(directory: Path, index: Index, id: str, head: Version, author: Author) -> Version:
    """Keep the video as it is among the `run_states`. `head` is the newest version."""
    kept = {"files": keep(directory, files_now(directory)), "parent": head.id, "at": _now(), "author": author}
    state = head.model_copy(update={"id": id, "automatic": True, **kept})
    index.run_states.append(state)
    return state


def _take_back(directory: Path, index: Index, state: Version, author: Author) -> None:
    """Make the video what it was in one of the `run_states`."""
    now = hashes(files_now(directory))
    if not any(now == each.files for each in index.run_states):
        _kept_head(directory, index, "Before taking back agent changes", author)
    if now != state.files:
        put_back(directory, state)
        if _unsaved_parts(directory, index):
            _save(directory, index, "Took back agent changes", author, automatic=False)
    clear_working(directory)


def _with_title_and_plan(document: bytes, files: dict[str, bytes]) -> bytes:
    """`document`, with the title and the plan of the one in `files`, unless either cannot be read."""
    try:
        kept = parse_document(document.decode("utf-8"), DOCUMENT)
        now = parse_document(files[DOCUMENT].decode("utf-8"), DOCUMENT)
    except (UnicodeDecodeError, VideoProductionError):
        return document
    return document_text(kept.model_copy(update={name: getattr(now, name) for name in NOT_DRAWN})).encode("utf-8")


def _kept_head(directory: Path, index: Index, label: str, author: Author) -> Version:
    """The newest version of the fork being worked on, once what is in no version yet is saved as it, so the change about
    to be made loses nothing."""
    head = index.head()
    if head is None or _unsaved(directory, index):
        head = _save(directory, index, label, author, automatic=True)
        # What follows can fail, and this is worth keeping when it does.
        write_index(directory, index)
    return head


def _save(
    directory: Path, index: Index, label: str, author: Author, automatic: bool, run: str | None = None
) -> Version:
    files = files_now(directory)
    head = index.head()
    number = max((each.number for each in index.versions), default=0) + 1
    if index.current is None:
        fork = Fork(id=slug(FIRST_FORK, "fork"), name=FIRST_FORK, head="")
        index.forks.append(fork)
        index.current = fork.id
    version = Version(
        id=f"v{number}",
        number=number,
        parent=None if head is None else head.id,
        fork=index.current,
        at=_now(),
        author=author,
        label=" ".join(label.split()) or f"Version {number}",
        automatic=automatic,
        run=run,
        duration=_duration(files[DOCUMENT]),
        files=keep(directory, files),
    )
    index.versions.append(version)
    index.fork(index.current).head = version.id
    return version


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _duration(document: bytes) -> float:
    try:
        parsed = parse_document(document.decode("utf-8"), DOCUMENT)
    except (UnicodeDecodeError, VideoProductionError):
        return 0
    return length_of(parsed.sequences.get(parsed.main))


def _fork_id(name: str, index: Index) -> str:
    return free_slug(slug(name, "fork"), lambda each: any(fork.id == each for fork in index.forks))


def _named(name: str) -> str:
    named = " ".join(name.split())
    if not named:
        raise VideoProductionError("A fork needs a name, such as 'Shorter'. Pass one.", "no-name")
    return named
