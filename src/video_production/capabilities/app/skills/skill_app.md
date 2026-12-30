`app` serves the video editor in a browser page on this machine, prints its URL, and keeps serving until interrupted. Only
this machine can reach it.

In it the user picks a workspace and one of its videos along the top, and edits it: the video's files and the component
library on the left, the picture and the timeline in the middle, and chat and versions on the right. They draw marks on
frames, or only write notes on them, to say what should change there, and add them to a message. An agent of
`produce-video` answers it, and goes on when the app is closed. Without an agent provider installed, the user copies a
message out of it, with everything it points at written out, and gives it to you.

The app shows what changes on disk within a second or so, so you can edit a video's `video.json`, its components, and its
`assets` while the user has it open. What you both change is merged.

```bash
# on a free port, on the workspace opened last; prints the URL, then blocks until Ctrl+C
video-production app

# on one video of the project in the working directory
video-production app --video city-tour

# on a fixed port, so a bookmark keeps working
video-production app --workspace ~/projects/launch --port 8793
```

```python
from pathlib import Path

from video_production.lib import app_server

server = app_server(workspace=Path.home() / "projects" / "launch")
server.open().url  # the page
server.video_url("city-tour")  # the page, open on a video
server.close()
```

`open` returns once the page is listening, so the URL answers at once, and serves from daemon threads until `close` or the
process exits. Run the command in the background, and give the user the URL.

When the app stops, an open page says so. It goes on by itself once the app runs on the same port again, so pass `--port`
to have a page outlast a restart.

The app keeps its settings in `video-production/app-settings.json` in the user's config folder, the same for every
workspace, and the workspaces opened in it in `app-workspaces.json` beside that. Where the user left a video is kept in
`.agents/view.json` in the video's folder, and the messages and marks they have not sent in `.agents/draft.json`.

## Arguments

- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to the
  one opened last in the app that is still a folder, or with `--video` to the working directory. With none, the user picks
  one in the app.
- `--video`: The id of the video to open on, which `list-videos` prints. The one open last when omitted.
- `--port N`: The port to bind on `127.0.0.1`. A free one is chosen when omitted. The pictures and sounds are served from
  another free port, which the page finds by itself.

## Result

The URL on stdout, then nothing more while it serves. Exits 1 with why when the port is held.

```
http://127.0.0.1:8793/#/city-tour
```
