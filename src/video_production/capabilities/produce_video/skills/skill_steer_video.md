`steer-video` sends a message to an agent that `produce-video` started, while it works. The agent takes it in as soon as
it can, and goes on. It is kept in the agent's chat.

```bash
video-production steer-video --video city-tour "Leave the music as it is"
video-production steer-video --video city-tour --chat 4fdbcc311d87 "More like this" --file style.png
```

```python
from video_production.lib import steer_video

steer_video(video="city-tour", message="Leave the music as it is")
```

## Arguments

- `MESSAGE`: What to tell the agent.
- `--video`: The id of the video whose chat it is in.
- `--chat`: The id of the chat, which `list-chats` prints. Only needed when more than one agent is at work on the video.
- `--file`: A file for the agent to look at. Repeatable.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.

## Result

```
Sent to the agent in the chat 4fdbcc311d87.
```

Exits 1 when no agent is at work. `produce-video` with the message as its request goes on in the same chat then.
