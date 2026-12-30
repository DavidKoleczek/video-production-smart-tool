# Assets

Asset management covers listing, probing, importing, organizing, moving, copying, and deleting media files in a video's `assets/` directory, as well as generating timeline filmstrips, thumbnails, audio peaks, and WAV slices. All operations are deterministic.

## Paths, classification, and probing

Assets live under `<video-id>/assets/` and are identified by forward-slash paths relative to the video folder, such as `assets/city.mp4`.

- Library arguments accept paths with or without the leading `assets/` prefix. Lookups ignore case and return the file's actual casing on disk.
- Hidden files and folders (names starting with `.`), along with OS metadata files (`thumbs.db`, `desktop.ini`), are excluded from listings.
- Files placed directly into `assets/` outside the tool are discovered automatically.
- A path that starts with `.references/` is one of the video's [references](references.md), which every operation here but `list_assets` takes as well.

Each file is classified into one of four kinds by extension:

- `video`: `.mp4`, `.m4v`, `.mov`, `.webm`, `.mkv`, `.avi`, `.wmv`, `.mpg`, `.mpeg`, `.mts`, `.m2ts`, `.3gp`, `.ogv`. A container in this list that has audio but no video stream is reclassified as `audio`.
- `image`: `.png`, `.apng`, `.jpg`, `.jpeg`, `.jfif`, `.webp`, `.gif`, `.avif`, `.bmp`, `.svg`.
- `audio`: `.wav`, `.mp3`, `.flac`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.aiff`, `.aif`, `.wma`.
- `other`: Any other file type, such as fonts, JSON data, or custom files read by components.

Media files are probed with bundled ffmpeg for duration, display dimensions (applying pixel aspect ratio and phone rotation metadata so upright footage reports upright dimensions), frame rate, and audio presence. Only new or modified files are probed, and results are cached in `.agents/cache/probes.json`.

## Importing assets

Importing copies files and folders from anywhere on the machine into `assets/` (at the root or into a target subfolder).

- Colliding names are automatically numbered (`city (2).mp4`, `city (3).mp4`, and so on) so existing files are never overwritten.
- Imported folders preserve their directory structure under their own name (numbered if taken) and skip hidden entries.
- Files already located inside the video's `assets/` directory are returned at their existing path without duplicating them.
- Missing or unwritable inputs are reported in `refused` with a reason and message while all valid inputs still import.

## Organizing, moving, copying, and deleting

- Creating a folder creates missing parent directories as needed and succeeds if the folder already exists.
- Moving or renaming a file or folder updates every matching reference in `video.json` across clip `content`, clip and track `effects`, transition `params`, and the `asset` of the [plan](planning.md)'s beats, holding the document lock so concurrent edits cannot write the old path back. It also records the edit author for version tracking.
  - A file keeps its extension if omitted from `to`.
  - A `to` value ending in `/` moves the file or folder into that directory under its existing name.
  - Moving a folder into itself raises `bad-path`.
- Copying a file or folder follows the same path rules as moving, skips hidden entries inside folders, and leaves `video.json` untouched so existing clips keep playing the original file.
- Deleting a file or folder moves it to the system trash. Clips that reference the deleted path remain in the document and are flagged by `check_video`.
- When `to` already exists, `move_asset` and `copy_asset` raise `already-exists` unless `numbered=True`, which picks the next free numbered suffix. Files held open by another process raise `in-use`.

## Thumbnails, filmstrips, peaks, and sound

Derived media helpers render visual and audio summaries on demand and cache outputs in `.agents/cache/`, invalidating stale cache entries whenever a source asset's size or modification time changes:

- Filmstrip (`read_filmstrip`): Renders evenly spaced 72 px-tall frames side by side into one JPEG sheet (capped at 16,000 px wide, minimum 0.5 s interval; still images produce a single tile).
- Thumbnail (`read_thumbnail`): Renders one frame at `at` seconds (clamped slightly before EOF) or a scaled copy of an image, clamped to `16` to `2160` px tall and never upscaled. Transparent image formats (`.png`, `.apng`, `.webp`, `.gif`, `.avif`) output PNG; other formats output JPEG. SVGs are returned directly.
- Audio peaks (`read_peaks`): Decodes audio to 16 kHz mono and computes normalized peak amplitude values in `[0, 1]` at up to 100 values per second (capped at 60,000 total values for long files).
- Sound slice (`read_sound`): Extracts `length` seconds starting at `start` seconds as uncompressed 16-bit PCM WAV bytes, played at `speed` with its pitch kept.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace`, `author`, and `VideoProductionError`):

```python
def list_assets(video: str, workspace: Path | None = None) -> AssetListing: ...
def import_assets(
    video: str,
    paths: list[Path],
    folder: str | None = None,
    workspace: Path | None = None,
) -> AssetImports: ...
def create_asset_folder(video: str, path: str, workspace: Path | None = None) -> str: ...
def move_asset(
    video: str,
    path: str,
    to: str,
    numbered: bool = False,
    workspace: Path | None = None,
    author: Author | None = None,
) -> str: ...
def copy_asset(
    video: str,
    path: str,
    to: str,
    numbered: bool = False,
    workspace: Path | None = None,
) -> str: ...
def delete_asset(video: str, path: str, workspace: Path | None = None) -> None: ...
def read_filmstrip(video: str, path: str, workspace: Path | None = None) -> Filmstrip: ...
def read_thumbnail(
    video: str,
    path: str,
    at: float = 0,
    height: int = 72,
    workspace: Path | None = None,
) -> Path: ...
def read_peaks(video: str, path: str, workspace: Path | None = None) -> Peaks: ...
def read_sound(
    video: str,
    path: str,
    start: float,
    length: float,
    workspace: Path | None = None,
    speed: float = 1,
) -> bytes: ...
```

- `list_assets` returns `AssetListing` (`directory`, `assets` of `Asset`, and `folders`). Each `Asset` includes `path`, `kind`, `size_bytes`, `modified`, `duration`, `width`, `height`, `fps`, and `has_audio`.
- `import_assets` returns `AssetImports` (`assets` of imported paths, `refused` of `AssetRefusal` with `name`, `reason`, `message`).
- `create_asset_folder`, `move_asset`, and `copy_asset` return the resulting asset path inside the video folder.
- `read_filmstrip` returns `Filmstrip` (`file` cache filename, `count`, `interval`, `tile_width`, `tile_height`). Raises `no-picture` or `unreadable-media`.
- `read_thumbnail` returns the `Path` to the cached image (or original SVG). Raises `no-picture` or `unreadable-media`.
- `read_peaks` returns `Peaks` (`rate`, `peaks`). Raises `no-sound` or `unreadable-media`.
- `read_sound` returns WAV `bytes`. Raises `no-sound` or `unreadable-media`.
- Missing assets raise `no-such-asset`.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `list-assets`

Lists every file in a video's `assets/` folder with its kind, dimensions, frame rate, duration, and audio flag.

```bash
video-production list-assets --video <id> [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.

### `import-assets`

Copies files and folders into a video's `assets/` directory. Prints imported paths to stdout and refusals to stderr, or `AssetImports` with `--json`. Exits `1` when zero files were imported.

```bash
video-production import-assets <path>... --video <id> [--folder <folder>] [--workspace <dir>] [--json]
```

- `<path>...`: One or more file or folder paths on the machine. Required.
- `--video`: Video ID. Required.
- `--folder`: Target subfolder inside `assets/`; defaults to the top level of `assets/`.
