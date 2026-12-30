`create-video` makes a blank video in a workspace, and saves it as its first version.

```bash
video-production create-video --title "City tour"
video-production create-video --title "City tour, upright" --width 1080 --height 1920 --fps 24
video-production create-video --title "App tour" --plan
```

```python
from video_production.lib import create_video

video = create_video(title="City tour")
video.id
```

It has two visual tracks, `video-1` with `overlay` above it, and three audio tracks, `voice`, `music`, and
`effects`. Bring files in with `import-assets`, then add clips to its document. `read-video --help` says how.

## Arguments

- `--title`: What the video is called. Its id is made from it, with a number when that is taken.
- `--width`, `--height`: The size of the canvas in pixels. Default to 1920 and 1080.
- `--fps`: Frames a second, from 1 to 240. Defaults to 30. 23.976, 29.97, 59.94, and 119.88 stand for the exact NTSC
  rates.
- `--plan` (library: `plan`): Start it with a blank plan. Without it there is no plan. `read-plan --help` says how to
  fill it in.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VideoSummary` returned): the video as JSON instead of its id.

## Result

The id of the video. Its folder is `.video-production/<id>` in the workspace.

```
city-tour
```
