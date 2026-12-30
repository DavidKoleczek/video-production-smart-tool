`list-chats` prints the chats about a video, the one written in last first, and which of them have an agent at work.

```bash
video-production list-chats --video city-tour
```

```python
from video_production.lib import read_chats

[chat.title for chat in read_chats(video="city-tour").chats]
```

## Arguments

- `--video`: The id of the video.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.
- `--json` (library: the `Chats` returned): The chats with everything that was said in them.

## Result

One line for each: its id, its name, and when it was last written in.

```
- 4fdbcc311d87: Longer title, 2026-03-02T10:01:31.442+00:00, its agent is at work
- 77a619532f11: Opening, 2026-03-01T16:20:04.118+00:00
```
