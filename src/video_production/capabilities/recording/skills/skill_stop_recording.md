`stop-recording` ends the recording of a video that `record --detach` started, and returns once its files are saved.

```bash
video-production record --video city-tour --window Notepad --detach
# Do what is to be seen, then:
video-production stop-recording --video city-tour
```

```python
from video_production.lib import stop_recording

files = stop_recording(video="city-tour").files
```

## Arguments

- `--video`: The id of the video.
- `--workspace`: The one `record` was given. Defaults to the working directory.
- `--json` (library: the `RecordedFiles` returned): the files, as `record --json` has them.

## Result

The path of each file, as `record` prints them. One that ended early, as when its window was closed or its time was up, is
there too, and why it did is on stderr. The files are given once.

After `record --shrink` it takes about as long as the recording did. If your shell gives up on it before that, run it
again, and it goes on waiting.
