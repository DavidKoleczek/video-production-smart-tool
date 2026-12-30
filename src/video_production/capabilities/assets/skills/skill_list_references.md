`list-references` lists what a video is to be like or to draw on: videos, pictures, and other files that the user or an
agent keeps for it. They are not part of the video, so no clip plays one.

```bash
video-production list-references --video city-tour
```

```python
from video_production.lib import list_references

listing = list_references(video="city-tour")
for reference in listing.assets:
    print(listing.where(reference.path), reference.kind)
```

They are in `.references` in the video's folder, which git ignores by default, or in a folder elsewhere on the machine that
is linked. Look at one with `view-assets`. To have one in the video, copy it in with `import-assets`. Both take the paths
printed here.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `ReferenceListing` returned): the listing as JSON instead of text, with each file by its path in
  the video's folder, and where each linked folder is.

## Result

One line per linked folder, then one per file: its whole path, and what it holds as `list-assets` says it. Up to 1000 files
of each linked folder are listed. Hidden files are left out.

```
- D:\films\noir: linked folder
- C:\project\.video-production\city-tour\.references\mood.png: image, 1600x900
- D:\films\noir\alley.mp4: video, 1920x1080, 24 fps, 42.5 s, with sound
```
