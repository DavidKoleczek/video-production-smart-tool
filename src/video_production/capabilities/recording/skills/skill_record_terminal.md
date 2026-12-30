`record-terminal` records a terminal into a video's assets while it does what a script says. Nobody sees the terminal, and
nothing else is recorded. The script is a tape of [VHS](https://github.com/charmbracelet/vhs), which does it, on Windows only
so far.

```bash
video-production record-terminal --video city-tour status.tape
```

```python
from pathlib import Path

from video_production.lib import record_terminal

[file] = record_terminal(video="city-tour", tape=Path("status.tape")).files
```

## The tape

One command a line, with every `Set` at the top:

```
Set Shell powershell
Set Width 1920
Set Height 1080
Set FontSize 32

Hide
Type "cd C:/projects/demo; cls"
Enter
Wait
Show

Type "git status"
Sleep 500ms
Enter
Wait+Screen /nothing to commit/
Sleep 2s
```

- `Set`: also `Theme "Dracula"`, `Padding`, `TypingSpeed 80ms`, `WindowBar Colorful`, `BorderRadius`, `Margin`,
  `MarginFill "#334455"`, and `Framerate`, which is 60 when it is left out. The shell can also be `pwsh`, `bash`, or
  `cmd`, the default.
- `Type "..."`: in `"`, `'`, or backticks, whichever the text does not have. `Type@20ms` types faster.
- Keys: `Enter`, `Tab`, `Space`, `Backspace`, `Escape`, `Up`, `Down`, `Left`, `Right`, `Ctrl+C`. `Down 3` presses it 3
  times.
- `Wait`: until the prompt is back. `Wait+Screen /.../` waits for text that matches. Both give up after 15 seconds, or
  after as long as `Wait@60s` says, and then nothing is saved. Prefer them to a `Sleep` for whatever takes a while.
- `Hide` and `Show`: leave out what is between them.

An `Output` is not needed, and is ignored. The
[VHS reference](https://github.com/charmbracelet/vhs#vhs-command-reference) has the rest.

## Arguments

- `TAPE` (library: `tape`): The script. Paths in it are relative to the working directory.
- `--video`: The id of the video.
- `--name`: What to call the file, without folders. Defaults to the tape's. When it is taken, the next free one like it is
  used, such as `status (2)`.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.
- `--json` (library: the `RecordedFiles` returned): the file, with how long it is, as JSON.

## Result

The path of the MP4, which has no sound, as a clip names it in `content.asset`:

```
assets/recordings/status.mp4
```

It takes as long as the tape does, and then about a quarter of that again to make the file at 1080p, or all of it at 4K.
The commands in the tape are really run.
