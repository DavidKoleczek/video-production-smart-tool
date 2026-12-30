# Viewing

Draws frames of a video, or of the files in its assets, as pictures. An agent that cannot watch a video sees what is in it this way. It is deterministic.

## Frames of a video

`view_video` draws with the page that [exports](exporting.md) in a hidden browser, so a frame is just what an export has. It works on Windows only so far, with Chrome or Edge.

Which frames:

- By default a sample of the whole video, 24 at most: one from the middle of each clip on screen, and more where more than 1.5 seconds go by without one. Clips of less than half a second, such as a flash, are only in it while there is room, and do not hide what is under them. A video with more clips has its frames spread over all of it.
- `at`: Those at the seconds named.
- `start`, `end`, `fps`: A part of the video, as a sample or at a rate.
- `clip`: 8 spread over one clip, or at a rate.
- `cuts`: Those on both sides of each moment a clip starts or ends at.
- `version`: Any of the above, of an older version. Its components are those it had, and its assets those of now.

At most 96 are drawn at once.

A problem does not keep the rest from being drawn. What `check_video` finds, and what could not be drawn in these frames, comes with the pictures.

## Frames of files

`view_assets` takes frames of footage and pictures with ffmpeg, on any system. By default there are up to 24, spread evenly over the files, and at least 3 of each that is footage. A file outside the video's assets, such as one attached to a message, goes by its whole path.

## Sheets

The frames are side by side on a sheet of at most 2000 by 2000 pixels, as large as fits. Under each is its second, and what it shows: the clips on screen from the bottom to the top, or the file. With `size` they are that large, on as many sheets as they take, and with `separate` each is a file of its own.

The pictures are in the video's cache, in `.agents/cache/views`, and are deleted after a day.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace` and `VideoProductionError`):

```python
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
) -> VideoPictures: ...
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
) -> VideoPictures: ...
```

- Both return `VideoPictures`: `pictures`, each with its `file` and `frames`, and `problems`. A `ViewedFrame` has its `time` and what it `shows`.
- `view_video` raises `empty-video`, `bad-arguments`, `view-failed`, `no-such-version`, or what `setup_tools` raises.
- `view_assets` raises `no-picture` for a file without one, `no-such-asset`, or `bad-arguments`.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes. Both print the path of each picture, and under it the frames on it.

### `view-video`

```bash
video-production view-video --video <id> [--at <s>]... [--from <s>] [--to <s>] [--fps <fps>] [--clip <clip>] [--cuts] [--size <pixels>] [--separate] [--version <version>] [--workspace <dir>] [--json]
```

### `view-assets`

```bash
video-production view-assets --video <id> [--at <s>]... [--from <s>] [--to <s>] [--fps <fps>] [--size <pixels>] [--separate] [--workspace <dir>] [--json] <path>...
```
