`record` records windows and monitors, with their sound, a camera, and a microphone into a video's assets, each into a
file of its own, or a web page that `agent-browser` operates. It works on Windows only so far.

```bash
video-production record --video city-tour --window Notepad --duration-seconds 20
video-production record --video city-tour --monitor 1 --monitor 2 --window Notepad --name "first take"
video-production record --video city-tour --monitor 1 --camera default --microphone headset
video-production record --video city-tour --window Notepad --detach
video-production record --video city-tour --web demo --detach
```

```python
from video_production.lib import start_recording

recording = start_recording(video="city-tour", windows=["Notepad"], monitors=[1])
# Do what is to be seen, then:
for file in recording.stop().files:
    print(file.path, file.duration)
```

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--window` (library: `windows`): A window to record: its id, which `list-recording-sources` prints, or its title, its
  program, or a part of either that no other window has. Repeat it for several.
- `--monitor` (library: `monitors`): The number of a monitor to record, with or without windows. Repeat it for several.
- `--microphone`: A microphone to record: its name, which `list-recording-sources` prints, a part of it that no other
  has, its id, or `default` for the system's default. Only record one, or a camera, when the user wants that.
- `--camera`: A camera to record, named in the same way. `default` is the first one. In the library it can also be one
  that `open_recording_camera` turned on, which can be seen before and starts sooner.
- `--web`: The session of `agent-browser` whose page to record, by itself. See below.
- `--name`: What to call the file, or the folder of several, without folders. Defaults to `recording`. When it is taken,
  the next free one like it is used, such as `recording (2)`.
- `--sound/--no-sound`: Whether to record what programs play: with a window what its program does, and with the first
  monitor what every one does. It is recorded at full level, also while the computer is turned down or muted. Defaults
  to recording it.
- `--pointer/--no-pointer`: Whether the mouse pointer is in the picture. Defaults to having it.
- `--quality`: How much of the picture is kept. `high`, the default, looks like the screen. `highest` also does when it is
  enlarged later, at about twice the size, and `smaller` loses a little, at less than half of it.
- `--fps`: The frames a second: 60, the default, or 30.
- `--size`: The most pixels the shorter side of each picture has, such as 1080, which makes a larger one smaller. Defaults
  to its full size.
- `--shrink`: Make the files several times smaller once the recording is over, at a small loss that goes by `--quality`.
  It can take about as long as the recording did, and the command returns once it is done. By default the files stay as
  they were recorded.
- `--detach`: Return once it is recording, so you can do what is to be seen, however long that takes. End it with
  `stop-recording`, which prints the files. A video has one such recording at a time.
- `--duration-seconds`: How long to record. When it is left out, it records until Ctrl+C, or with `--detach` until
  `stop-recording`, however long that takes. With `--detach`, pass the most it can need when you know it, so that it ends
  even if you do not get to stop it.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `RecordedFiles` returned): the files, each with what is in it, how long it is, whether its
  sound is in another of them too, and what ended it early, as JSON.

## A web page

Open the page, record it, do what is to be seen, and stop:

```bash
video-production agent-browser --session demo --smooth-scrolling open http://localhost:5173
video-production agent-browser --session demo set viewport 1920 1080
video-production record --video city-tour --web demo --detach
video-production agent-browser --session demo click --human "#start"
video-production agent-browser --session demo eval "scrollBy({top: 800, behavior: 'smooth'})"
video-production stop-recording --video city-tour
```

The video is twice as large as the page, so this one is in 4K. Nobody sees or hears the page. Set the viewport before
recording, and leave it as it is meanwhile. It records the tab the session is on when it starts, through every page that
one goes to, and not others it opens. The new tab named Recorder is what records: leave it, and it closes at the end.

`--human` has the pointer move to what it clicks instead of jumping there. To have a page glide when it scrolls, scroll it
as above, with `--smooth-scrolling` at the first `open`. `scroll` and `mouse wheel` jump.

## Result

The path of each file, as a clip names it in `content.asset`, once all are saved: MP4s for the monitors by number, the
windows as they were named, the camera, and the page, and a FLAC for the microphone. The video's document stays as it is, so put
them on the timeline yourself. To edit the sound apart from the picture, put two clips of the file with the same `start`
and `source_in` on it: one on a visual track with `sound.muted`, and one on an audio track.

```
assets/recordings/first take/monitor-1.mp4
assets/recordings/first take/monitor-2.mp4
assets/recordings/first take/notepad.mp4
```

One thing alone has no folder, such as `assets/recordings/recording.mp4`. The camera and the microphone are called
`camera.mp4` and `microphone.flac`. Those recorded together start at the same frame, so clips of them with the same
`start` line up. With `repeats_sound`, the sound of a file is in another of them too: mute one, or it is heard twice.

A minimized window is opened behind the others, without focus. A window can be covered by others while it is recorded,
though Chrome and Edge can stop drawing one that is covered completely. It is black while it is minimized, and one that is
resized is fitted in the size it had at first. Closing one ends its file, which is still saved, and the recording once
no other window or monitor is left. A camera or microphone that is unplugged ends only its own file.
