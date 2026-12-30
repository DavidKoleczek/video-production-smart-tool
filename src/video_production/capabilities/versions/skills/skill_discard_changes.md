`discard-changes` removes uncommitted changes to a video's timeline and its own components, returning to the newest
version on the current fork without creating a new version.

```bash
video-production discard-changes --video city-tour
```

```python
from video_production.lib import discard_changes

history = discard_changes(video="city-tour")
```

To go back to an older version while keeping everything since, use `restore-version` instead. Files in `assets` are not
part of a version and are left as they are.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VersionHistory` returned): every version and fork as JSON instead of text.

## Result

The version the video returned to.

```
Returned to v2 on main: First cut, 42.5 s, 2026-03-02T10:02:51+00:00, by agent
```
