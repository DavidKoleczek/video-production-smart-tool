Makes an MP4 of a video, just as the app plays it: every frame is drawn by a hidden browser with the same code, and the
sound goes through the same effects. It works on Windows only so far, with Chrome or Edge.

```bash
video-production export --video city-tour
video-production export --video city-tour --size 2160 --name "city tour 4K"
video-production export --video city-tour --start 12 --end 20 --size 720 --quality smaller
```

```python
from video_production.lib import export_video

export_video("city-tour", size=2160).file
```

## Arguments

- `--video` (required): The video's id.
- `--name`: What to call the file. Defaults to the video's title. Give one to keep it beside the others.
- `--replace/--no-replace`: Whether it takes the place of the last export of that name. Defaults to doing so. Otherwise it
  is numbered.
- `--size`: The pixels of the shorter side, such as 1080, or 2160 for 4K. Defaults to the canvas's. Text and whatever else
  is drawn gets sharper with it, also past the size of the canvas. The longer side has at most 4096.
- `--fps`: The frames a second. Defaults to the video's.
- `--quality`: `high`, the default, looks like the app. `highest` also does when it is enlarged later, and `smaller` loses
  a little, for a smaller file.
- `--start`, `--end`: The seconds of the video to export. Defaults to all of it.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `ExportedVideo` returned): the file, with its duration, size, and rate, as JSON.

It can take longer than the video plays, most of all in 4K with footage, so run it in the background for more than a few
seconds. How far it is goes to stderr. To see whether something looks right, use `view-video`, which draws single frames.

## Result

The path of the file, in the video's `exports` folder. It is of the video as it was when the export started, which can be
edited meanwhile. When something in it is missing or cannot be drawn, that is named, and there is no file.
