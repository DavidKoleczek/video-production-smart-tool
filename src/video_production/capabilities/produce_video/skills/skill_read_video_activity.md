`read-video-activity` prints what the agents of a video's chats did: what each was asked, what it said, the tools it
called, and what came of it. With `--follow` it goes on until no agent is at work, as for one started with
`produce-video --detach`.

```bash
video-production read-video-activity --video city-tour --follow
video-production read-video-activity --video city-tour --chat 4fdbcc311d87 --json
```

```python
from video_production.lib import read_video_activity

activity = read_video_activity(video="city-tour")
since = read_video_activity(video="city-tour", after=activity.cursor)
```

## Arguments

- `--video`: The id of the video.
- `--chat`: The id of a chat, which `list-chats` prints, for only that one.
- `--follow`: Go on printing until no agent is at work.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.
- `--json`: Print each event as a line of JSON, with its run and chat (library: the `VideoActivity` returned).

## Result

```
Run 20260302-100131-3f395e in the chat 4fdbcc311d87, done: Hold the title a second longer
Working on City tour with Astra 6.3, as run 20260302-100131-3f395e.
> video-production view-video --video city-tour
Checking the video and exporting it.
Nothing is wrong with it.
The title now holds for 4 seconds, and everything after it starts a second later.
Version v8 on main: Hold the title a second longer, 31.5 s, 2026-03-02T10:02:51+00:00, by Astra 6.3
```
