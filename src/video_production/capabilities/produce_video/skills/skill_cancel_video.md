`cancel-video` stops an agent that `produce-video` started, from any terminal. What it changed until then is kept as a
version, so it can be taken back, and the chat can go on.

```bash
video-production cancel-video --video city-tour
```

```python
from video_production.lib import cancel_video

cancel_video(video="city-tour")
```

## Arguments

- `--video`: The id of the video whose chat it is in.
- `--chat`: The id of the chat, which `list-chats` prints. Only needed when more than one agent is at work on the video.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.

## Result

The agent ends within a few seconds. Exits 1 when none is at work.

```
Stopping the agent in the chat 4fdbcc311d87.
```
