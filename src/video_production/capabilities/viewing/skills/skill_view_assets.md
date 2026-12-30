`view-assets` takes frames of the footage and the pictures in a video's assets, for you to look at with your own tool for
images. Use it to know what is in a file, and when, before you cut or place it.

```bash
video-production view-assets assets/interview.mp4 --video city-tour
video-production view-assets assets/skyline.mp4 assets/market.mp4 assets/map.png --video city-tour
video-production view-assets assets/interview.mp4 --video city-tour --from 60 --to 90 --fps 1
```

```python
from video_production.lib import view_assets

seen = view_assets(video="city-tour", paths=["assets/interview.mp4"])
[picture.file for picture in seen.pictures]
```

By default it is one sheet with 24 frames at most, spread evenly over the files. Under each is its second in the file,
which is what `source_in` of a clip goes by, and the file.

## Arguments

- `PATHS`: The files, as `list-assets` or `list-references` prints them, or any other by its whole path.
- `--video`: The id of the video, which `list-videos` prints.
- `--at`: A second to take the frame of. Repeatable. The next three do not go with it.
- `--from`, `--to`: The seconds in each file to start and end at. Defaults to all of it.
- `--fps`: How many frames a second to take. At most 96 are taken at once.
- `--size`: The pixels of the shorter side of each frame. Defaults to as large as fits on one sheet. With one that does
  not fit, there are more sheets.
- `--separate`: Each frame is a file of its own, with nothing written under it.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VideoPictures` returned): the pictures, with what is in each, as JSON.

## Result

The path of each picture, and under it the frames on it from left to right and then from the top down.

```
C:\project\.video-production\city-tour\.agents\cache\views\7be2d410\sheet-1.jpg
  0.438 s: assets/skyline.mp4
  1.312 s: assets/skyline.mp4
```
