`restore-version` makes a video what it was in a version, as a new version on top. Nothing is lost: changes that are in no
version are saved as one first, and every other version stays.

```bash
video-production list-versions --video city-tour
video-production restore-version --video city-tour --version v2
```

```python
from video_production.lib import restore_version

history = restore_version(video="city-tour", version="v2")
```

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--version`: The id of the version, which `list-versions` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VersionHistory` returned): every version and fork as JSON instead of text.

## Result

The newest version, with the contents of the one asked for. When a file it plays was since deleted, `check-video` names
it.

```
v5 on main: Went back to version 2, First cut, 42.5 s, 2026-03-02T11:20:33+00:00, by agent
```
