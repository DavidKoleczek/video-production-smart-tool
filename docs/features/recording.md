# Recording

Records windows and monitors of this computer, with their sound, a camera, a microphone, a web page, and a terminal into a video's assets. All operations are deterministic. It works on Windows only so far.

## What can be recorded

Any number of these at once:

- A window, with only the sound its program plays. Others may cover it while it is recorded, though Chrome and Edge can stop drawing a window that is covered completely, so leave a part of those in view. A minimized window is opened behind the others, without focus, since Windows does not draw it until then.
- A monitor, with the sound of every program.
- One camera, at the largest size it has at 24 frames a second or more.
- One microphone, or anything else that sound comes in by.

A camera and a microphone can be recorded with windows and monitors or without. Both can be turned on before a recording, a camera to see what it shows and to have the recording start sooner, and a microphone to see how loud it is. Listing them does not turn them on.

What programs play is recorded at full level, also while the computer is turned down or muted, and can be left out.

## A web page

`record --web` records the page that a session of [`agent-browser`](tools.md) is on, while that operates it. The browser is hidden and silent, and the page's sound is recorded all the same. It is recorded by itself, not together with others.

- The video is twice as large as the page, and as sharp as Chrome draws it on a screen of that size, so a page of 1920 by 1080 gives a 4K video. It is at most 4096 pixels on a side.
- The pointer is drawn into the page where the browser is operated, with a ring for each click, since a hidden browser has none. It stays where it was when the tab goes to another page, and is gone from the page once the recording ends. `--no-pointer` leaves it out. It is not drawn in a frame that shows another site.
- It is of the tab the session is on when it starts, for as long as that is open. Another tab that is opened is not recorded.

The tab is shared with a second one in the same browser, as in a video call, and that one encodes it. It is closed with the recording.

## A terminal

`record-terminal` records a terminal of its own that is never shown, while it does what a script says: type, press keys, wait for text, and hide what is not to be seen. The script is a tape of [VHS](https://github.com/charmbracelet/vhs), which is downloaded when it is first used (see [Tools for agents](tools.md#installing)). It has the size, font, theme, and frame of the terminal too.

It gives one MP4 without sound, at 60 frames a second or as many as the tape sets, named after the tape unless another name is given. VHS makes MP4s with 25, so it is made slower here, with every frame that was captured, and then sped up without encoding it again. It runs a few percent faster than the terminal did, since VHS captures a little fewer frames than it is set to. An `Output` in the tape is ignored.

## What a recording gives

An MP4 that plays anywhere for each window, monitor, camera, and page, and a FLAC for a microphone. They all start at the same frame, and those that were not ended early are equally long, so they line up when they are put at the same time.

- One is `assets/recordings/<name>.mp4`, or `.flac`. The name is `recording` unless another is given.
- Several go in a folder of their own, `assets/recordings/<name>/`. Each is called after the monitor's number, the window's program, `camera`, or `microphone`, such as `monitor-1.mp4`, `notepad.mp4`, and `microphone.flac`.
- When a name is taken, the next free one like it is used, such as `recording (2)`.

What is in them:

- Picture: H.264 at a constant 60 frames a second, or 30, in the size of the window, monitor, or camera, or in a smaller one that is asked for. One larger than 4096 pixels on a side is scaled down to that. A camera that is slower has its pictures repeated. A page can have fewer frames for a moment, when the computer does not keep up.
- Sound of programs: AAC at 320 kbit/s in stereo. What every program plays is only in the file of the first monitor, and what one program plays only in that of its first window.
- Microphone: lossless, in 24 bits and one channel, since many microphones have a voice in only the left of two.

A window's sound is also in the file of a monitor recorded with it, and in that of a window whose program started its own. Its file says so in `repeats_sound`, since hearing both would double it.

The library and the CLI leave the document as it is. In the app, a recording is also placed at the playhead as one step to undo. Each file is a clip with its picture, muted, on a track of its own, monitors below windows. Each sound is another clip on an audio track, placed once however many files have it. A camera goes on top, small in the bottom right corner, or over the whole picture when no window or monitor was recorded with it. The microphone goes on the track for voices.

## Quality

- `quality`: `high` looks like the screen, and is what is used unless another is given. `highest` also does when it is enlarged later, at about twice the size. `smaller` loses a little, at less than half of it.
- `fps`: 60 or 30.
- `size`: The most pixels the shorter side of each picture has, such as 1080. One that is larger is made smaller.
- `shrink`: Makes the files several times smaller once the recording is over, at a small loss that goes by `quality`. The files are there once it is done, which on a powerful computer takes about two thirds as long as a 4K recording was. One that would not get smaller stays as it is.

## How it ends

- By `stop`, `stop-recording`, `Ctrl+C`, the app's Stop button or [hotkey](app.md#recording), or the duration it was given.
- When every recorded window is closed, and no monitor is recorded, or when the page or its browser is. Closing one of several ends only its file, and the others go on, as they do when the camera or the microphone is unplugged. What was recorded until then is saved, and `ended_by` of its file says why it ended.
- When the program that started it ends, however it does. It is still saved, though not made any smaller. One that was started with `detach` goes on instead, until `stop-recording` or the duration it was given.

A window is black in its file while it is minimized. One that is resized is fitted in the size it had at first.

While it goes on, a recording is written to a folder in `.agents/cache/`. If its file cannot be made at the end, as when the disk is full, the error names that folder and what was recorded stays there.

## Requirements

Recording uses GStreamer, which comes with the tool on Windows for Python 3.13 on Intel and AMD computers. On others the tool installs without it, and recording raises `cannot-record-here`. When uv picks another Python, install the tool with `--python 3.13`:

```bash
uv tool install --python 3.13 git+https://github.com/DavidKoleczek/video-production-smart-tool
```

The video encoder is the one of an NVIDIA or AMD graphics card, or else the one that comes with Windows.

A web page needs a recent Chrome or Edge, tried with 159, which encodes it on the graphics card. Without an encoder there, it is as large as the page instead of twice that.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace` and `VideoProductionError`):

```python
def list_recording_sources() -> RecordingSources: ...
def read_recording_picture(window: str | None = None, monitor: int | None = None) -> bytes | None: ...
def open_recording_window(window: str) -> None: ...
def open_recording_camera(camera: str) -> RecordingCamera: ...
def open_recording_microphone(microphone: str) -> RecordingMicrophone: ...
def start_recording(
    video: str,
    windows: list[str] | None = None,
    monitors: list[int] | None = None,
    name: str | None = None,
    sound: bool = True,
    microphone: str | None = None,
    camera: str | RecordingCamera | None = None,
    duration_seconds: float | None = None,
    quality: RecordingQuality = "high",
    fps: RecordingFps = 60,
    size: int | None = None,
    shrink: bool = False,
    detach: bool = False,
    workspace: Path | None = None,
    web: str | None = None,
    pointer: bool = True,
) -> Recording: ...
def stop_recording(video: str, workspace: Path | None = None) -> RecordedFiles: ...
def record_terminal(
    video: str,
    tape: Path,
    name: str | None = None,
    on_download: Callable[[ToolName], None] | None = None,
    workspace: Path | None = None,
) -> RecordedFiles: ...


class RecordingCamera:
    id: str

    def picture(self) -> bytes | None: ...
    def close(self) -> None: ...


class RecordingMicrophone:
    id: str

    def level(self) -> float: ...
    def close(self) -> None: ...


class Recording:
    def progress(self) -> RecordingProgress: ...
    def wait(self, seconds: float | None = None) -> bool: ...
    def stop(self) -> RecordedFiles: ...
    def close(self) -> None: ...
```

- `list_recording_sources` returns `RecordingSources`: `windows` of `RecordingWindow` (`id`, `title`, `program`, `width`, `height`, `is_minimized`), the one in front first, `monitors` of `RecordingMonitor` (`number`, `width`, `height`, `is_main`), and `microphones` and `cameras` of `RecordingDevice` (`id`, `name`), the system's default microphone first.
- `read_recording_picture` returns a PNG at most 320 by 180 pixels of what a window or a monitor shows now, or `None` when it cannot be drawn.
- `open_recording_window` opens a minimized window behind the others, without focus, so that it has a picture. `start_recording` does so by itself. Raises `no-such-window`, or `window-minimized` when it does not open, as when its program runs as administrator.
- `open_recording_camera` turns a camera on, and returns at once. `RecordingCamera.picture` returns a JPEG at most 320 by 180 pixels of what it shows now, or `None` until it is on, which takes a few seconds. It raises `camera-unavailable` when the camera gives nothing. The camera is on until `close`, or until the program ends. Given to `start_recording`, it belongs to the recording, and goes off with it.
- `open_recording_microphone` listens to a microphone until `close`, and keeps nothing it hears. `RecordingMicrophone.level` returns the loudest it was since it was last asked, from 0 to 1 as in `RecordingProgress`. Both raise `microphone-unavailable` when it does not work. It can be recorded meanwhile.
- `start_recording` returns once the recording is going, which takes a second or so, and a few with a camera that is not on yet. It takes windows, monitors, a camera, a microphone, or any of them together, or `web` alone, a session of `agent-browser`. A window is an id, or a title, a program, or a part of either that no other window has. A camera and a microphone are an id, a name, a part of a name, or `default`, which is the system's default microphone and the first camera. A camera can also be one that is on. `name` is what to call the file, or the folder of several, without folders. Raises `no-such-window`, `window-minimized`, `no-such-monitor`, `no-such-microphone`, `no-such-camera`, `no-such-page`, `bad-name`, `cannot-record-here`, `already-recording` when the video has a detached recording and another is started with `detach`, or `recording-failed`, and `microphone-unavailable` or `camera-unavailable` when one gives nothing, as while another program uses it.
- `stop_recording` ends the recording of a video that was started with `detach`, by any program, and returns its files as `Recording.stop` does. One that ended by itself gives its files too. They are given once, and `no-recording` is raised when there are none.
- `record_terminal` returns once the tape is done and its file, of kind `terminal`, is saved. `on_download` is called with `vhs` before that is downloaded. Raises `no-such-tape`, `bad-name`, `recording-not-saved`, what `setup_tools` raises, or `tape-failed`, with what VHS says, when something in the tape is wrong or did not come in time.
- `Recording.progress` returns `RecordingProgress`: `seconds`, `level` (how loud what programs play is now, from 0 to 1), `microphone_level`, `is_saving`, `shrunk` (how much of making the files smaller is done, from 0 to 1), and `has_ended`.
- `Recording.wait` waits until it is over and saved, and returns whether it is.
- `Recording.close` ends it, unless it already is, and returns once it is saved, without making its files any smaller.
- `Recording.stop` ends it, unless it already is, and returns `RecordedFiles` once it is saved: `files`, and the `duration` of the longest. Each is a `RecordedFile` (`path`, `kind`, `duration`, `repeats_sound`, `ended_by`), the monitors by number, then the windows as they were named, and then the camera and the microphone. `kind` is `monitor`, `window`, `camera`, `microphone`, or `web`, and `terminal` for `record_terminal`. Raises `recording-not-saved` or `recording-failed`.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `list-recording-sources`

Lists the monitors, by the number `record --monitor` takes, the open windows, by the id `record --window` takes, and the microphones and cameras by name.

```bash
video-production list-recording-sources [--json]
```

### `record`

Records until `Ctrl+C`, or for `--duration-seconds`, and prints the path of each file.

```bash
video-production record --video <id> [--window <window>]... [--monitor <n>]... [--camera <camera>] [--microphone <microphone>] [--web <session>] [--name <name>] [--no-sound] [--no-pointer] [--duration-seconds <s>] [--quality <quality>] [--fps <fps>] [--size <pixels>] [--shrink] [--detach] [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--window`: A window's id, title, or program, or a part of either. Repeatable.
- `--monitor`: A monitor's number. Repeatable.
- `--camera`, `--microphone`: Its name, a part of it, its id, or `default`. One of these, `--window`, `--monitor`, or `--web` is needed.
- `--web`: The session of `agent-browser` whose page to record, by itself.
- `--name`: What to call the file, or the folder of several. Defaults to `recording`.
- `--sound/--no-sound`: Whether to record what programs play. Defaults to recording it.
- `--pointer/--no-pointer`: Whether the mouse pointer is in the picture. Defaults to having it.
- `--quality`: `highest`, `high`, or `smaller`. Defaults to `high`.
- `--fps`: 60 or 30. Defaults to 60.
- `--size`: The most pixels the shorter side has, such as 1080. Defaults to the full size.
- `--shrink`: Make the files smaller once it is over.
- `--detach`: Return once it is recording, and print no files. `stop-recording` ends it.
- `--duration-seconds`: How long to record.

### `stop-recording`

Ends the recording that `record --detach` started, and prints the path of each file once all are saved.

```bash
video-production stop-recording --video <id> [--workspace <dir>] [--json]
```

### `record-terminal`

Does what a tape says in a terminal, records it, and prints the path of the file.

```bash
video-production record-terminal --video <id> [--name <name>] [--workspace <dir>] [--json] <tape>
```
