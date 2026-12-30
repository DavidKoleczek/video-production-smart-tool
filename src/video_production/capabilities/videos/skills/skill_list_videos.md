`list-videos` lists every video in a workspace, the one changed last first. A video is a folder in `.video-production`
with a `video.json`, and its id is the name of the folder.

```bash
video-production list-videos
video-production list-videos --workspace ~/projects/launch --json
```

```python
from video_production.lib import list_videos

for video in list_videos().videos:
    print(video.id, video.title, video.duration)
```

## Arguments

- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VideoListing` returned): the listing as JSON instead of text.

## Result

One line per video: its id, its title, its size, its rate, how long it is, and how many clips its main sequence has. A
video whose document cannot be read has what is wrong with it instead.

```
- city-tour: City tour, 1920x1080, 30 fps, 42.5 s, 18 clips
```
