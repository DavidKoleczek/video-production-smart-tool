# Versions

Version history captures immutable snapshots of a video and supports forks for experimenting with alternate cuts without losing earlier work. All operations are deterministic.

## What a version stores

Each version snapshots two things:

- `video.json`, normalized to canonical formatting so whitespace-only differences do not create duplicate changes.
- All non-hidden files under the video's `components/` directory (`local/` components).

Files are compressed with zlib and stored by SHA-256 content hash under `<video-id>/.agents/versions/objects/`, so unchanged files are stored once across all versions and forks.

Assets and chats are intentionally excluded from versions:

- Files in `assets/` are large and rarely edited in place. Deleting or replacing an asset affects older versions that reference that path (missing assets appear as validation problems). Adding an updated media file under a new name keeps earlier versions intact.
- Chats live beside versions in `.agents/chats.json`, so feedback threads persist across restores and fork switches.

## What a version is saved for

The tool, and `save_version` with `if_changed=True` (`--if-changed`), only save a version when the timeline, a `local/` component, or what the [plan](planning.md) says changed since the active fork's `head`. The title, and the file paths linked to existing plan assets, go into the next version.

## Versions and forks

- Every newly created or duplicated video starts with version `v1`, labelled `Created`, on a fork named `Main` (`main`).
- Version numbers (`v1`, `v2`, `v3`, ...) increment monotonically across all forks in save order. Each version records its `parent` version ID, `fork` ID, ISO 8601 timestamp, `author`, `label`, `automatic` flag, sequence `duration`, and file hash map.
- A fork is a named pointer (`id`, `name`, `head`) tracking the newest version on one line of work.
- Uncommitted edits sit on disk on top of the active fork's `head` (`unsaved: true` in `VersionHistory`, with what they are in as `unsaved_parts`).

## Saving, discarding, and restoring

- Saving a version (`save_version`) snapshots the current state onto the active fork.
- Discarding changes (`discard_changes`) returns the timeline and `components/` to the active fork's `head` without creating a new version. The title and the plan stay. Raises `no-versions` if the video has no saved version yet.
- Restoring a version (`restore_version`) applies the files from any version (on the current fork or another fork) and saves a new version on top of the active fork. No history is erased.
- Reading a version (`read_version`) parses and returns its `Version` metadata and `VideoDocument` without modifying files on disk.

## Forking, switching, and renaming

- `fork_version` creates a new fork starting from a named `version` (or from the current state when `version` is omitted) and switches to it.
- `switch_fork` checks out the `head` version of another fork and makes that fork active.
- `rename_fork` changes a fork's display `name` while keeping its `id` stable.

## Automatic snapshots

Before any operation that could overwrite or mix uncommitted work, Video Production saves the uncommitted state as an `automatic` version so no edits are lost:

- Before `restore_version`, `fork_version`, or `switch_fork` when uncommitted changes exist on the active fork.
- Before an agent of [`produce-video`](producing.md) works on the video, when they are worth a version.
- Inside `save_video` when they are, and came from the other author kind (`person` vs `agent`), tracked via `.agents/working.json`. Not while such an agent works.

The version with what such an agent changed has the ID of its run in `run`. How the agent found the video is kept outside the history, so all it did can be taken back.

## Comparing versions in the app

Clicking the version indicator in the top bar (or pressing `H`) opens the Version history panel, where each version summarizes what changed and selecting a version expands its changes inline and enters comparison mode:

- A compare bar appears between the monitor and timeline showing the active side, number of changes, and buttons to step from one change to the next.
- Inside the expanded version card, switch between `vs Current` and `In v<n>` to see either the diff against the current video or what changed in that snapshot relative to its parent. It lists what changed on the timeline, then in the plan, and clicking a change opens the view that has it.
- Pressing `` ` `` toggles the monitor and timeline between the current video and the compared version.
- Both the compare bar and the expanded card provide actions to restore the compared version, fork from it, or discard uncommitted changes when reviewing edits against the active fork's head. Pressing `Escape` exits comparison mode.

In the Plan view, the two [plans](planning.md) are beside each other, the older on the left, or for a version of another fork, Current:

- Each section is one row across both, matched by its `id`. The words only the left has are struck through, and those only the right has are underlined. Sections that are the same are folded.
- Where there is no room for two, one shows, and `` ` `` toggles to the other.
- Both are read-only. `Escape` goes back to editing at the same section.

Comparing opens the Plan view when only the plan differs. Otherwise a dot marks the Plan or Timeline view when it has changes too.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace`, `author`, and `VideoProductionError`):

```python
def list_versions(video: str, workspace: Path | None = None) -> VersionHistory: ...
def save_version(
    video: str,
    label: str = "",
    author: Author | None = None,
    workspace: Path | None = None,
    if_changed: bool = False,
) -> VersionHistory: ...
def discard_changes(video: str, workspace: Path | None = None) -> VersionHistory: ...
def read_version(video: str, version: str, workspace: Path | None = None) -> VersionView: ...
def restore_version(
    video: str,
    version: str,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VersionHistory: ...
def fork_version(
    video: str,
    name: str,
    version: str | None = None,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VersionHistory: ...
def switch_fork(
    video: str,
    fork: str,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VersionHistory: ...
def rename_fork(
    video: str,
    fork: str,
    name: str,
    workspace: Path | None = None,
) -> VersionHistory: ...
```

- All history mutators and `list_versions` return `VersionHistory` (`versions` oldest first, `forks`, `current` fork ID, and `unsaved` boolean).
- `read_version` returns `VersionView` (`version` and `document`).
- Error reasons: `no-versions`, `no-such-version`, `no-such-fork`, `no-name` (blank fork name), and `bad-versions` (corrupt index or missing object).

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `list-versions`

Lists every version (oldest first), every fork with its head, and whether the video has uncommitted changes.

```bash
video-production list-versions --video <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.

### `save-version`

Saves the current document and local components as a new version on the active fork.

```bash
video-production save-version --video <id> [--label <text>] [--if-changed] [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--label`: Label for the version; defaults to `Version <n>`.
- `--if-changed`: Skip saving when nothing changed since the active fork's head.

### `discard-changes`

Removes uncommitted changes to the timeline and local `components/`, returning to the newest version on the active fork without creating a new version.

```bash
video-production discard-changes --video <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.

### `restore-version`

Restores a video to an earlier version (or a version from another fork) as a new version on top of the active fork, saving any uncommitted changes automatically first.

```bash
video-production restore-version --video <id> --version <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--version`: Version ID to restore, such as `v2`. Required.

### `fork-version`

Creates a new fork and switches to it, saving any uncommitted changes automatically first.

```bash
video-production fork-version --video <id> --name <text> [--version <id>] [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--name`: Display name for the new fork. Required.
- `--version`: Version ID to branch from; defaults to the current video state.
