`view-video` draws frames of a video as pictures, for you to look at with your own tool for images. They are what the app
and an export show, drawn by the same code. It works on Windows only so far, with Chrome or Edge, and takes a few seconds.

```bash
video-production view-video --video city-tour
video-production view-video --video city-tour --clip title
video-production view-video --video city-tour --from 4 --to 6 --fps 6
video-production view-video --video city-tour --at 3.5 --at 12
video-production view-video --video city-tour --cuts --from 20 --to 40
```

```python
from video_production.lib import view_video

seen = view_video(video="city-tour", clip="title")
[picture.file for picture in seen.pictures], seen.problems
```

By default it is one sheet with a sample of the whole video: a frame from the middle of each clip on screen, and more from
long ones, 24 in all at most. Under each is its second in the video, and the clips on screen from the bottom to the top.
For a video with more clips than that, look at a part at a time with `--from` and `--to`.

Several can run at the same time.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--at`: A second to draw the frame of. Repeatable. The options after it up to `--cuts` do not go with it.
- `--from`, `--to`: The seconds to start and end at. Defaults to all of the video.
- `--fps`: How many frames a second to draw, such as 6 to judge how something moves. At most 96 are drawn at once.
- `--clip`: The id of a clip in the main sequence, for 8 frames spread over it, the first and the last included. With
  `--fps`, as many as that says.
- `--cuts`: The last frame before each moment a clip starts or ends, and the first after it.
- `--size`: The pixels of the shorter side of each frame. Defaults to as large as fits on one sheet, so fewer frames are
  larger. With one that does not fit, there are more sheets.
- `--separate`: Each frame is a PNG of its own, with nothing written under it, and 1080 pixels on its shorter side unless
  `--size` says so.
- `--version`: The id of a version to draw, which `list-versions` prints, to compare. Its files in `assets` are those of
  now.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VideoPictures` returned): the pictures, with what is in each, and the problems, as JSON.

## Result

The path of each picture, and under it the frames on it from left to right and then from the top down. The pictures are
gone after a day.

What `check-video` finds, and what could not be drawn in these frames, is on stderr. The rest is drawn around it.

```
C:\project\.video-production\city-tour\.agents\cache\views\1f0c9a3e\sheet-1.jpg
  2.25 s: interview, title
  6 s: skyline
```
