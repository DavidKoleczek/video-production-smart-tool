`save-video` keeps a video's document. With `--base`, the document yours was edited from, it also keeps what others
changed in the file since, such as the person in the app. `read-video --help` has the shape of a document.

```bash
video-production read-video --video city-tour > base.json
# edit a copy of it into edited.json, then
video-production save-video --video city-tour --document edited.json --base base.json
```

```python
from video_production.lib import read_video, save_video

base = read_video(video="city-tour").document
edited = base.model_copy(deep=True)
edited.sequences["main"].clips["title"].start = 3.4
saved = save_video(video="city-tour", document=edited, base=base)
saved.conflicts, saved.problems
```

For a small change, editing `video.json` itself is as good, since an open app takes in what changed. Read it again just
before, and change only what you mean to. Use this for a change that takes a while, or one made by a script.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--document`: The file with the document, or `-` for stdin.
- `--base`: A file with the document yours was edited from. Clips, tracks, and what is set on them merge one by one.
  Without it, the document replaces what is there.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `SavedVideo` returned): the revision, the document as it was kept, the conflicts, and the
  problems as JSON.

## Result

The new revision, then a line for each thing both sides changed, where yours stands, and one for each problem
`check-video` finds. Problems do not keep it from being saved. A document that does not have the shape of one is refused,
with each place that is not right.

```
Saved revision 9f2c61d0a4be7735.
Someone else changed sequences.main.clips.title.start too. What you saved stands.
```

Run `save-version --if-changed` before starting edits so any unsaved work is saved as the start snapshot, and
`save-version --if-changed --label "..."` once done to mark the end of the change. Uncommitted edits from the person in
the app are also snapshotted automatically before an agent write.
