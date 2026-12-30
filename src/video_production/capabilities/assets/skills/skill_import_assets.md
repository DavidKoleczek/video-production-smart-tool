`import-assets` copies files, and folders of them, from anywhere on the machine into a video's `assets` folder. The files
stay where they were as well.

```bash
video-production import-assets ~/Downloads/interview.mp4 ~/music/bed.wav --video city-tour
video-production import-assets ~/footage --video city-tour --folder assets/day-1
```

```python
from pathlib import Path

from video_production.lib import import_assets

imports = import_assets(video="city-tour", paths=[Path("interview.mp4")])
imports.assets, imports.refused
```

## Arguments

- `PATHS`: The files and folders to bring in. A folder comes in under its own name, with everything in it that is not
  hidden.
- `--video`: The id of the video, which `list-videos` prints.
- `--folder`: The folder in the video's assets to put them in, which is made when it is not there. Defaults to its top.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `AssetImports` returned): the new files, and what was refused with why, as JSON.

## Result

The path of each new file, as a clip names it in `content.asset`. A name that is taken is numbered. What was left out is on
stderr with why. Exits 1 when nothing came in.

```
assets/interview.mp4
assets/bed.wav
```
