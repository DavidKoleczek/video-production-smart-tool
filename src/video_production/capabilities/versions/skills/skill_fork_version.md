`fork-version` starts another fork of a video and works on it, to try a direction without giving up the one there is.
Changes that are in no version are saved as one on the fork they were made on first.

```bash
video-production fork-version --video city-tour --name "Shorter"
video-production fork-version --video city-tour --name "No music" --version v2
```

```python
from video_production.lib import fork_version, switch_fork

fork_version(video="city-tour", name="Shorter")
switch_fork(video="city-tour", fork="main")  # back to the first, as it was
```

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--name`: What the fork is called. Its id is made from it.
- `--version`: The id of the version it starts from, which `list-versions` prints. Defaults to the video as it is now.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VersionHistory` returned): every version and fork as JSON instead of text.

## Result

The id of the new fork, which is the one being worked on from now on, and the version it starts from. The user switches
between forks in the app.

```
Working on the fork shorter, from v2.
```
