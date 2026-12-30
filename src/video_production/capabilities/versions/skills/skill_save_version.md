`save-version` keeps a video as it is now, to go back to: its document and its own components. Run it with `--if-changed`
before starting edits so any unsaved work is captured as the start snapshot, and again once your edits are done to mark
the end of the change.

```bash
video-production save-version --video city-tour --if-changed --label "Before intro edits"
# edit video.json or components/, run check-video, then
video-production save-version --video city-tour --if-changed --label "Tighter intro"
```

```python
from video_production.lib import save_version

history = save_version(video="city-tour", label="First cut", if_changed=True)
```

Files in `assets` are not copied into a version. A changed file goes in under a new name, or earlier versions play the
changed one too.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--label`: What the version is called, in a few words that say what is in it. Defaults to its number.
- `--if-changed`: Only save when the timeline, a component, or the plan changed since the newest version on this fork.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VersionHistory` returned): every version and fork as JSON instead of text.

## Result

The version, on the fork being worked on, or a line saying nothing changed since the newest version when `--if-changed`
found no changes.

```
v2 on main: First cut, 42.5 s, 2026-03-02T10:02:51+00:00, by agent
```
