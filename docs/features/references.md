# References

References are what a video is to be like or to draw on, such as prior work of the user, a mood board, or brand's guidelines.

## Where they are

References live under `<video-id>/.references/`, and are identified by forward-slash paths relative to the video folder, such as `.references/mood.png`.

- The folder is made with the video, or with the first reference of a video that has none.
- The [`.gitignore` of the workspace](workspaces.md#directory-layout) leaves them out of the project. Take `**/.references/` out of it to keep them.
- Files placed directly into `.references/` outside the tool are discovered automatically. Kinds, probing, and hidden files work as they do for [assets](assets.md#paths-classification-and-probing).
- Duplicating a video copies its references and its links. Versions do not include them.

## Linked folders

A folder elsewhere on the machine can be linked instead of copied. What is in it is then listed under the name of the link, such as `.references/films/alley.mp4` for `D:\films\alley.mp4`.

- Links are kept in `.references/.folders.json`, by their whole paths. They are not links of the file system, so nothing that copies or deletes the video's folder goes into them.
- Nothing in a linked folder is ever changed. Moving, renaming, or deleting what is in one, or putting something in it, raises `is-linked`.
- The link itself can be renamed, and deleting it only takes it off the references.
- Up to 1000 files of each are listed. Hidden files, `node_modules`, and `__pycache__` are left out.
- A folder that is not there, as when its drive is not connected, stays linked and is listed as missing.
- `read_changes` does not look into linked folders. The app reads them again when the references are opened, and when the user comes back to its window.

## Using them

The functions for [assets](assets.md) take the paths of references too, such as `move_asset`, `copy_asset`, `read_thumbnail`, and `view_assets`.

- To have a reference in the video, copy it into `assets/`. `check_video` reports a clip that plays one from `.references/`.
- A file moves from `assets/` to `.references/` only when the document does not name it, and raises `is-used` otherwise.
- Agents are told that a video may have references and how to list them. An agent that goes on in a chat is told which came since its last turn. One the user points at in a message is given by its whole path.

In the app they are in the Refs tab of the left pane, which works as the Files tab does. Clicking one shows it in the monitor and points the chat at it. Files are cut, copied, and pasted between the two tabs, and Copy to Files in the menu of a reference copies it into the video.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace` and `VideoProductionError`):

```python
def list_references(video: str, workspace: Path | None = None) -> ReferenceListing: ...
def add_references(
    video: str,
    paths: list[Path],
    link: bool = False,
    workspace: Path | None = None,
) -> AssetImports: ...
```

- `list_references` returns `ReferenceListing`: the fields of `AssetListing`, and `linked` with a `LinkedFolder` (`path`, `folder`, `is_missing`, `is_cut`) for each link. `ReferenceListing.where(path)` is where a reference is on disk.
- `add_references` returns `AssetImports`, with the paths of the new files, or with `link` those of the linked folders. A folder that is linked already keeps its name. With `link`, a file is refused with `no-such-folder`.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `list-references`

Lists the linked folders, and every reference by its whole path with what it holds.

```bash
video-production list-references --video <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.

### `add-references`

Copies files and folders into a video's references, or links folders. Prints the new paths to stdout and refusals to stderr, or `AssetImports` with `--json`. Exits `1` when nothing came in.

```bash
video-production add-references <path>... --video <id> [--link] [--workspace <dir>] [--json]
```

- `<path>...`: One or more file or folder paths on the machine. Required.
- `--video`: Video ID. Required.
- `--link`: Leave the folders where they are.
