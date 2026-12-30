`delete-chat` deletes a chat about a video, with the files that were attached in it and what its agent did. The video and
its versions stay as they are. It cannot be brought back.

```bash
video-production delete-chat --video city-tour --chat 4fdbcc311d87
```

```python
from video_production.lib import delete_chat

delete_chat(video="city-tour", chat="4fdbcc311d87")
```

## Arguments

- `--video`: The id of the video.
- `--chat`: The id of the chat, which `list-chats` prints.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.

## Result

Prints `Deleted.`, and exits 1 while the agent of the chat is at work.
