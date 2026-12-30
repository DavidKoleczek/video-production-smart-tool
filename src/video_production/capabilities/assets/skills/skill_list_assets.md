`list-assets` lists every file in a video's `assets` folder, whoever put it there, with what it holds. A clip plays one
by the path printed here.

```bash
video-production list-assets --video city-tour
```

```python
from video_production.lib import list_assets

for asset in list_assets(video="city-tour").assets:
    print(asset.path, asset.kind, asset.duration)
```

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `AssetListing` returned): the listing as JSON instead of text, with each file's size in bytes,
  and every folder.

## Result

One line per file: its path in the video's folder, whether it is a video, an image, audio, or something else, the size its
picture is shown at, its frames a second, and how long it is. A file whose facts are missing could not be read. Hidden
files are left out.

```
- assets/interview.mp4: video, 1920x1080, 29.97 fps, 84.2 s, with sound
- assets/logo.png: image, 800x800
- assets/bed.wav: audio, 61.5 s
```
