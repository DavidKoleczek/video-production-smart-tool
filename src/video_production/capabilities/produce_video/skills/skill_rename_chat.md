`rename-chat` gives a chat about a video another name.

```bash
video-production rename-chat --video city-tour --chat 4fdbcc311d87 --name "Longer title"
```

```python
from video_production.lib import rename_chat

rename_chat(name="Longer title", video="city-tour", chat="4fdbcc311d87")
```

An agent that `produce-video` started names its own chat with only `--name`. One that has a name keeps it.

## Arguments

- `--name`: What to call it, in a few words.
- `--video`: The id of the video.
- `--chat`: The id of the chat, which `list-chats` prints.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.

## Result

The name the chat has now.
