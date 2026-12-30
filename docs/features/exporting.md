# Exporting

Makes an MP4 of a video, just as the app plays it. It is deterministic. It works on Windows only so far, with Chrome or Edge.

## How it is made

A page in a hidden browser draws one frame after another with the code that draws the video in the app, waits until all of each is there, and has the graphics card encode it. A video whose frames take long to draw takes longer to export, and none is left out. The sound is mixed on the same page, through the same effects, gains, and fades. ffmpeg then puts both in one file.

- Drawing: `drawElementImage` draws the page into a canvas (see [HTML in Canvas](https://github.com/WICG/html-in-canvas)), at the size of the file, so text and whatever else is drawn is as sharp as that allows. It is new, and was tried with version 159 of Chrome and Edge. With one that does not have it, the export says to update it.
- Footage: MP4, MOV, WebM, and MKV clips are decoded sequentially through WebCodecs into video elements, with a fallback to the browser's own video element for other formats or rotated clips.
- Canvases: Chrome cuts off a canvas inside a page that is drawn this way by where it is. So each is shown by a video element in its place, which has its look and its transparency.
- Browser: sessions of [`agent-browser`](tools.md) with frame rate uncapped, downloaded when first used and closed at the end. Exports of 10 seconds or longer split across two browser sessions on keyframe boundaries.

The video is exported as it is on disk when the export starts. It can be edited meanwhile, but its files and components have to stay as they are.

## What is in the file

- Picture: H.264 at a constant rate, in BT.709 with limited range, which every player takes. The longer side has at most 4096 pixels. A frame that stands alone is there every second.
- Sound: AAC at 320 kbit/s in stereo, at 48 kHz. A video with nothing to hear has none. A clip at another speed keeps its pitch, by ffmpeg here and by the browser in the app, so it can sound slightly different.
- `quality`: `high`, `highest`, or `smaller`, as for a [recording](recording.md#quality).

## Where it goes

In the video's `exports` folder, under the video's title. The next export takes its place, so there is one file however often the video is exported. The last one stays until the next is whole.

- With another name it is a file of its own, which only an export of the same name replaces.
- [`produce-video`](producing.md#the-check) exports by itself, under the title with `-latest` after it.
- With `--no-replace` the last one stays, and this one is numbered, such as `City tour (2).mp4`.
- One that is open in another program cannot be replaced on Windows, which is said before anything is drawn. When it is opened during the export, the new one is numbered.

Duplicating a video leaves its exports out.

A video with a problem is not exported: neither one that `check_video` finds, nor one that only shows as a frame is drawn, such as a file that cannot be decoded or a component that throws. Nothing is left of an export that does not get to its end.

The whole mix is held in memory, about 23 MB for each minute, so a video of several hours can be too long.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace` and `VideoProductionError`):

```python
def list_exports(video: str, workspace: Path | None = None) -> ExportListing: ...


def export_video(
    video: str,
    name: str | None = None,
    replace: bool = True,
    size: int | None = None,
    fps: float | None = None,
    quality: RecordingQuality = "high",
    start: float = 0,
    end: float | None = None,
    on_progress: Callable[[float], None] | None = None,
    on_download: Callable[[ToolName], None] | None = None,
    workspace: Path | None = None,
) -> ExportedVideo: ...
```

- `list_exports` returns `ExportListing`: `name`, which the next export has unless it is given one, and `files`, the names of those there are.
- `name` is the video's title unless another is given, `replace` is as described above, `size` the pixels of the shorter side, and `fps` the video's own rate unless another is given.
- `on_progress` is called with how much is done, from 0 to 1, and first once all that was asked for is known to be possible. What it raises ends the export.
- Returns `ExportedVideo` (`file`, `duration`, `width`, `height`, `fps`). Raises `video-has-problems`, `empty-video`, `in-use`, `bad-name`, `bad-arguments`, `export-failed`, or what `setup_tools` raises.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `export`

Exports a video, and prints the path of the file. How much is done goes to standard error.

```bash
video-production export --video <id> [--name <name>] [--no-replace] [--size <pixels>] [--fps <fps>] [--quality <quality>] [--start <s>] [--end <s>] [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--name`: What to call the file. Defaults to the video's title.
- `--replace/--no-replace`: Whether it takes the place of the last export of that name. Defaults to doing so.
- `--size`: The pixels of the shorter side, such as 2160 for 4K. Defaults to the canvas's.
- `--fps`: The frames a second, from 1 to 240. Defaults to the video's.
- `--quality`: `highest`, `high`, or `smaller`. Defaults to `high`.
- `--start`, `--end`: The seconds to export. Defaults to all of the video.
