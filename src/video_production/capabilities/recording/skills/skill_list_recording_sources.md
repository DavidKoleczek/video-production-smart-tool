`list-recording-sources` lists the monitors, open windows, microphones, and cameras of this computer, for `record` to
record. It turns none of them on. It works on Windows only so far.

```bash
video-production list-recording-sources
```

```python
from video_production.lib import list_recording_sources

sources = list_recording_sources()
for window in sources.windows:
    print(window.id, window.title, window.program)
```

## Arguments

- `--json` (library: the `RecordingSources` returned): the listing as JSON instead of text.

## Result

One line per monitor, with the number `record --monitor` takes, then one per window, the one in front first, with the id
`record --window` takes, its title, its program, and its size. Sizes are in real pixels. The id of a window changes each
time it is opened. A minimized window is opened behind the others once it is recorded.

Then one line per microphone, the system's default first, and per camera, with the name `record --microphone` and
`record --camera` take. As JSON they have an `id` too, for two with the same name.

```
- monitor 1: 3840x2160, the main one
- monitor 2: 2560x1440
- window 460646: Budget - Notepad, Notepad, 1280x720
- window 1311872: Inbox, msedge, minimized
- microphone: Headset Microphone (USB Audio)
- camera: HD Webcam
```
