# Videos

Video management covers creating, listing, reading, saving, merging, validating, duplicating, deleting, and polling videos in a workspace. All operations are deterministic.

## Creating, listing, duplicating, and deleting

- Creating a video generates a blank document with five default tracks: two visual tracks (`video-1` and `overlay`) and three audio tracks (`voice`, `music`, and `effects`). It also records the initial `Created` version on the `Main` fork. With `plan=True` it starts with a blank [plan](planning.md).
- The video's folder name (its ID) is a lowercase hyphenated slug derived from its title, numbered automatically if that name is taken or reserved (`components`).
- Listing videos returns every video in `.video-production/`, sorted by `video.json` modification time (most recently modified first). Videos whose `video.json` cannot be parsed are still included, with the error message in `problem`.
- Duplicating a video copies its document (with the new title), `assets/`, and local `components/`, without its `exports/`. The copy starts with fresh version history (`Created` on `Main`) and no chats.
- Deleting a video moves its entire folder to the system trash (Recycle Bin on Windows).

## Reading, saving, and three-way merging

A video's timeline is stored in `<video-id>/video.json` with default-valued fields omitted. Editing `video.json` directly with text tools and calling `save_video` are both supported ways to modify a video.

- Reading a video parses `video.json`, returns a 16-character content hash as `revision`, and runs document validation to populate `problems`. A malformed file raises `bad-document` naming up to five schema errors and leaves the file untouched.
- Saving a video with `base=None` validates `document` and replaces `video.json` (still verifying that the existing file on disk is readable first so a broken manual edit is not silently overwritten).
- Saving a video with `base` (the document previously returned by `read_video`) performs a three-way merge when `video.json` changed on disk since `base`:
  - JSON objects (such as `clips`, `transitions`, `markers`, and per-clip fields) merge key by key.
  - Lists of objects with unique `id` fields (such as `tracks` and `effects`) merge by `id` while preserving reorders.
  - Incompatible object types (for example, changing a clip's content `type` or switching between a constant and `$keys`) are treated as atomic values.
  - When both sides modify the same field to different values, the caller's `document` wins and the field path is recorded in `conflicts`.
- When uncommitted changes on disk came from the other author kind (`person` vs `agent`), `save_video` automatically saves those changes as an `automatic` snapshot before writing, keeping person and agent edits separated in history.

## Validation

Document validation (`check_video`, also included in `read_video` and `save_video`) checks semantic consistency across the document without blocking opening or saving:

- `main` refers to an existing sequence.
- Track IDs are unique within a sequence, and visual tracks appear before audio tracks.
- `duck.under` references existing tracks (and not the track itself), and `into` routes only to existing audio tracks with no cycles.
- Every clip references an existing track, existing asset file (`media`), existing valid generator component (`generated`, on a visual track only), or existing sequence (`sequence`), with no circular sequence nesting.
- Clip and track `effects` have unique IDs and reference valid `effect` components; component `params` only name parameters declared in the component manifest.
- Clips on the same track do not overlap by frame.
- The [plan](planning.md) has the shape of one, unique section and item ids, and linked files that exist. Only this does not keep the video from being exported.
- Transitions name at least one side (`left` or `right`), reference existing clips, reference valid `transition` components, and (when both sides are set) join two clips that touch on the same track.

## Change polling

`read_changes` returns compact revision hashes for the parts of a video: `document`, `assets`, `components`, `versions`, `chats`, `runs`, what its agents do, and `plan`, which is empty unless the user [changed the plan](planning.md#what-the-user-changed) and no agent was told. Viewers such as the browser app poll it every second to refresh only what changed on disk.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace`, `author`, and `VideoProductionError`):

```python
def list_videos(workspace: Path | None = None) -> VideoListing: ...
def create_video(
    title: str,
    width: int = 1920,
    height: int = 1080,
    fps: float = 30,
    plan: bool = False,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VideoSummary: ...
def duplicate_video(
    video: str,
    title: str | None = None,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VideoSummary: ...
def delete_video(video: str, workspace: Path | None = None) -> None: ...
def read_video(video: str, workspace: Path | None = None) -> Video: ...
def save_video(
    video: str,
    document: VideoDocument,
    base: VideoDocument | None = None,
    workspace: Path | None = None,
    author: Author | None = None,
) -> SavedVideo: ...
def check_video(video: str, workspace: Path | None = None) -> list[Problem]: ...
def read_changes(video: str, workspace: Path | None = None) -> VideoChanges: ...
```

- `list_videos` returns `VideoListing` (`workspace`, `directory`, `videos` of `VideoSummary`, and `last`).
- `create_video` and `duplicate_video` return `VideoSummary` (`id`, `title`, `width`, `height`, `fps`, `duration`, `clips`, `modified`, `poster`, `problem`). Raises `no-title` for a blank title and `bad-size` for invalid dimensions or frame rate.
- `read_video` returns `Video` (`id`, `directory`, `revision`, `document`, `problems`). Raises `no-such-video` or `bad-document`.
- `save_video` returns `SavedVideo` (`revision`, `document`, `conflicts`, `problems`).
- `check_video` returns `list[Problem]`, each with `where` (dot-separated path) and `message`.
- `read_changes` returns `VideoChanges` (`document`, `assets`, `components`, `versions`, `chats`, `runs`, `plan`).

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `list-videos`

Lists every video in the workspace, most recently modified first.

```bash
video-production list-videos [--workspace <dir>] [--json]
```

### `create-video`

Creates a blank video and prints its ID (or `VideoSummary` with `--json`).

```bash
video-production create-video --title <text> [--width <n>] [--height <n>] [--fps <n>] [--plan] [--workspace <dir>] [--json]
```

- `--title`: Video title. Required.
- `--width`: Canvas width in pixels (`16` to `16384`, default `1920`).
- `--height`: Canvas height in pixels (`16` to `16384`, default `1080`).
- `--fps`: Frame rate (`1` to `240`, default `30`).
- `--plan`: Start it with a blank [plan](planning.md).

### `read-video`

Prints a video's `video.json` to stdout, with its file path and any validation problems printed to stderr so stdout can be piped or saved directly. With `--json`, prints the full `Video` model (including `revision`, `directory`, `document`, and `problems`).

```bash
video-production read-video --video <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.

### `save-video`

Saves a video document from a file or stdin, optionally three-way merged against `--base`.

```bash
video-production save-video --video <id> --document (<file> | -) [--base <file>] [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--document`: Path to a JSON document file, or `-` to read from stdin. Required.
- `--base`: Path to the JSON document the edit started from, used to preserve concurrent changes on disk.

### `check-video`

Validates a video's document and prints any problems. Exits `0` when valid and `1` when one or more problems are found.

```bash
video-production check-video --video <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
