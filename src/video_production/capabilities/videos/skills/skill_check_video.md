`check-video` lists what does not hold together in a video's document. Run it after every edit of `video.json`.

```bash
video-production check-video --video city-tour
```

```python
from video_production.lib import check_video

for problem in check_video(video="city-tour"):
    print(problem.where, problem.message)
```

It finds clips that overlap on a track, clips and transitions that name something that is not there, transitions between
clips that do not touch, files that are missing, components that are missing or cannot be used, params a component does
not have, sequences that contain themselves, tracks that step down under a track that is not there, and what is not right in
the plan.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the list of `Problem` returned): the problems as JSON instead of text.

## Result

One line per problem: its place in the document, with tracks and effects by their ids, then what is wrong and how to fix
it. The video still opens with them, and plays around them. Exits 1 when there are any.

```
- sequences.main.clips.city.start: It overlaps 'interview' by 15 frames on the track 'video-1'. Move or trim one of them, or put it on another track.
```

A document that does not have the shape of one fails, with each place that is not right.
