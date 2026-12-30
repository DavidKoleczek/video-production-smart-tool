`add-references` copies files, and folders of them, into a video's references: what it is to be like or to draw on, such as
a film whose look to follow. With `--link` a folder stays where it is, and what is in it is listed among them.

```bash
video-production add-references ~/Downloads/mood.png ~/films/opening.mp4 --video city-tour
video-production add-references ~/films/noir --video city-tour --link
```

```python
from pathlib import Path

from video_production.lib import add_references

added = add_references(video="city-tour", paths=[Path("~/films/noir").expanduser()], link=True)
added.assets, added.refused
```

What goes in the video itself comes in with `import-assets` instead.

## Arguments

- `PATHS`: The files and folders. A folder is copied under its own name, with everything in it that is not hidden.
- `--video`: The id of the video, which `list-videos` prints.
- `--link`: Leave the folders where they are. Nothing in them is ever changed. A file cannot be linked.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `AssetImports` returned): the new files, and what was refused with why, as JSON.

## Result

The path of each new file, or of each linked folder, in the video's folder. A name that is taken is numbered. What was left
out is on stderr with why. Exits 1 when nothing came in.

```
.references/mood.png
.references/opening.mp4
```
