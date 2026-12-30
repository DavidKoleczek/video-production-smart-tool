`create-plan` gives a video that has no plan one, which says what is on its timeline now. `read-plan --help` says how to
change it from there.

```bash
video-production create-plan --video city-tour
video-production create-plan --video city-tour --blank
```

```python
from video_production.lib import create_plan

create_plan(video="city-tour").sections
```

It has a section for each scene, which is a marker with a length. Without any it has one for each clip on the lowest
visual track.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--blank`: Leave out what is on the timeline.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `VideoPlan` returned): the plan as JSON instead of text.

## Result

The plan, as `read-plan` prints it. It is in `meta.plan` of the video's `video.json`.
