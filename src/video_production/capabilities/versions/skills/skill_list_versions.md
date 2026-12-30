`list-versions` lists every version of a video, oldest first, and its forks. A version is the document and the video's own
components as they were. A fork is a line of versions, and each video starts on one called Main.

```bash
video-production list-versions --video city-tour
```

```python
from video_production.lib import list_versions, read_version

history = list_versions(video="city-tour")
history.versions, history.forks, history.current, history.unsaved
read_version(video="city-tour", version="v1").document
```

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VersionHistory` returned): the versions and forks as JSON instead of text.

## Result

One line per version: its id, its fork, its label, how long the video was, when it was saved, and by whom. One the tool
saved itself, so a change would lose nothing, says so. Then one line per fork, and whether the video has changes that are
in no version.

```
- v1 on main: Created, 0 s, 2026-03-02T09:14:07+00:00, by person
- v2 on main: First cut, 42.5 s, 2026-03-02T10:02:51+00:00, by agent
Fork main, Main: newest is v2, being worked on
```
