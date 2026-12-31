# App

The Video Production app is a local browser-based video editor for inspecting, playing, marking up, versioning, and editing the videos in a workspace. Every edit runs through the same library functions as the CLI and Python API.

On Windows, the [Windows app](../07-windows-app.md) serves it from the system tray.

## Architecture and security

The app server binds two local origins so untrusted or custom component code cannot access the app's API or external networks:

- App origin (`http://127.0.0.1:<port>`): Serves the compiled editor UI (`index.html`), health check (`GET /api/health`), chunked uploads of assets (`PUT /api/upload`) and of files for a message (`PUT /api/attachment`), the files and pictures there are to attach (`GET /api/attachment`, `GET /api/attachment-picture`), and JSON RPC endpoints (`POST /api/<tool>`). Requests are rejected with `403` (`refused-origin`) unless both `Host` and `Origin` match the app origin.
- Stage origin (`http://localhost:<other-port>/<token>`): Serves the isolated rendering frame (`stage.html`), the page that [exports](exporting.md) a video (`export.html`), component code, media files, exports, thumbnails, sound slices, and cached filmstrips under a per-start secret token. Because `localhost` is a separate site from `127.0.0.1`, browsers isolate the stage in its own process, and its Content Security Policy blocks external network requests while allowing local assets and components.

A file that is not in a video, to attach to a message, is read only when the app offers it: one that was dropped or pasted, chosen in the file dialog, pinned, in a folder that was added, or attached before.

Both servers run in daemon threads and stop cleanly on `AppServer.close()` or process exit. Media responses open files only for the duration of each chunk read so Windows does not lock files while they play in the browser.

## Workspaces and live sync

- When started without `--workspace`, the app reopens the most recently opened workspace that still exists, or prompts to choose one. Passing `--video` without `--workspace` on the CLI opens the current working directory.
- Switching workspaces in the app updates the shared recent-workspaces list (up to 20 entries in `app-workspaces.json`) without creating files in unopened folders.
- Native file and folder pickers run through Tk in the Python runtime. When Tk is unavailable, the error names the equivalent CLI command (`video-production app --workspace <folder>` or `video-production import-assets`).
- While a video is open, the editor polls `read_changes` roughly once per second so edits made to `video.json`, `assets/`, `components/`, versions, or chats from an agent or external editor appear automatically. Concurrent document saves merge against the last loaded `base`.
- If the server stops temporarily, an open browser tab stays open, indicates disconnection, and loads again once a server answers on the same port. Passing `--port` keeps bookmarks and tabs working across restarts. After the [Windows app](../07-windows-app.md) updated, the tab loads the new version by itself.

## Editor layout

The editor is organized around a central monitor and timeline flanked by collapsible, resizable panes:

- Top bar: Workspace switcher, video switcher, Record, Export, version history toggle (`H`) with save action, undo/redo, and pane toggles.
- Left pane (`[`): Project assets (list, details, or grid view; drag-and-drop upload; folder management), [references](references.md) in the same views, component library (built-in, shared, and local components), and every chat about the video with what its agent does.
- Inspector (`\`): Properties, layout, sound, effects, keyframes, and component parameters for the active selection.
- Monitor: Real-time stage playback, playback transport, a playback speed from 0.25x to 3x for the video or a file that keeps the pitch of sound, an expanded view of either (`F`), and frame markup overlay (`P`) for drawing boxes, circles, arrows, and sketches with notes, or writing a note alone (`N`). What is marked is listed beside the picture until it is sent. See [Chats](chats.md#references-and-frame-marks). Overview and Plan have a time bar under it, in place of the timeline. Expanded, the monitor has the window to itself with the timeline or time bar still under it, and a file has its own.
- Compare bar: Shown between the monitor and timeline, or over the two plans in the Plan view, while [comparing](versions.md#comparing-versions-in-the-app) against a saved version.
- Timeline: Multi-track visual and audio editor with clip filmstrips, audio waveforms, transitions, markers, in/out range selection, snapping, and nested sequence breadcrumbs.
- Right pane (`]`): A chat with an agent. See [Chat](#chat). Opening Version history (`H` or the top bar version button) opens the dedicated version history panel in the right column for saving, discarding, restoring, forking, switching forks, and comparing snapshots.

On viewports narrower than 1000 px, the left pane starts collapsed when both side panes are open.

## New video

New video asks for a description, files, a name, a length, the model and the reasoning effort, and the view to start in (Plan, Overview, or Timeline). The files are brought into the video's assets, and then an agent is asked for what is described: it writes the plan and makes the video from it. Without a description the video is only opened.

## Plan

The Plan view shows the video's [plan](planning.md) as editable sections with estimated length, summary, timestamped on-screen text, narration transcript, assets, ordered section details, transitions, and frames from any existing timeline cut. A resizable sections outline sits on the right, and a side or top viewer lets you inspect linked assets and the cut. Play cut limits the viewer to the section, until the section's name over the frame is dismissed. Sections can be reordered, renamed, deleted, and pointed at in the chat. Update video shows once the user changed the plan, and asks the agent to make the video match. A video without a plan can start blank or import from its timeline. While a version is compared, its plan and the current one are beside each other instead.

## Chat

A message goes to an agent of [`produce-video`](producing.md) with what is picked, attached, and added from the marks, and the model and the reasoning effort under it. See [Chats](chats.md).

- The agent works in a process of its own, so it goes on when the page is reloaded or closed, another video is opened, or the app stops.
- A link in what it says opens in the app: a file, a reference, or an export in the monitor, a component in the library, and what is in another video there. One to a web page opens in the browser, and one to any other file reads as plain text.
- The chat says which model and reasoning effort a session was started with. Its steps show as they happen, and a strip over the message says what it does, for how long, and has Stop. What is written meanwhile is sent to it.
- Once it is done, a line says what changed in each video, by the name of the version if [one was saved](versions.md#what-a-version-is-saved-for), with the clips to go to and the exported file, which plays in the monitor. Compare looks from one to the other, and Take back restores the video as the agent found it. They are there until the video has a newer version.
- An old chat goes on with the model it ran on last. A model of another agent provider starts a new session in it.
- Several chats can have an agent at work. The list of videos shows which have one, and the chat button in the top bar does while the chat is closed.
- What is written stays in its chat until it is sent.

The agent does not move the playhead, change what is selected, or open another video.

## Recording

Record in the top bar shows the monitors and windows, each with a small picture of it, and asks for a name, whether to record the computer's sound and the mouse pointer, which microphone and camera to record, if any, and the [quality](recording.md#quality). These choices are remembered. While a camera or a microphone is picked and the dialog is open, it is on, and what the camera shows and how loud the microphone is are next to the choice. They go off when the dialog is closed, unless they are recorded. A click picks one, and its checkbox or `Ctrl` and a click picks it along with others. One that is minimized is opened behind the others when it is picked. While a recording goes on, the top bar shows how long it is and how loud, the microphone apart from the computer's sound, with a Stop button, and then how far making it smaller has come. Once it is over, it is placed at the playhead. See [Recording](recording.md) for what it is.

On Windows, a global hotkey starts and stops a recording whatever program is in front, from `AppServer.open()` until `AppServer.close()`. It is `Ctrl+Alt+F7` until it is changed or removed in settings.

- It records the windows, monitors, camera, and microphone picked last, also when they were picked in the dialog without starting, into the video seen last. Windows that are closed are left out. When none is left, the dialog opens instead. A microphone or camera that is not connected has the default in its place.
- Its keys are a function key other than `F12`, which Windows keeps for debuggers, or at least two of `Ctrl`, `Alt`, and `Shift` with a letter, a digit, `Pause`, `Insert`, `Home`, `End`, `PageUp`, or `PageDown`.
- Windows gives each combination to one program at a time. Settings say when another has it.

One recording goes on at a time, for the video it was started in. It goes on when the page is reloaded or closed or another video is opened, and is saved when the app stops. One that ends while its video is not open is placed once it is opened again, unless the app was stopped in between.

## Exporting

Export in the top bar asks for a name, which starts as the video's title, a size, a quality, and, when a range is marked, whether to export only that. The size and the quality are remembered. When there is an export of the name, a switch says whether to replace it, which is on each time.

The video is exported as it was at that moment, and can be edited meanwhile. The button shows how much is done, with what cancels it, and then where the file is, or why there is none. One export goes on at a time. It goes on when the page is reloaded or closed or another video is opened, and is cancelled when the app stops. See [Exporting](exporting.md) for what it is.

## Keyboard shortcuts and pointer actions

Single-key shortcuts apply whenever focus is outside text inputs (except `Ctrl+O`, which works anywhere). Pressing `?` opens the built-in shortcuts dialog.

### Playback

- `Space`: Play or pause.
- `J` / `K` / `L`: Shuttle backward (faster each press), pause, shuttle forward (faster each press). The first press plays at the playback speed that is set.
- `Left` / `Right`: Step backward or forward one frame.
- `Shift+Left` / `Shift+Right`: Jump backward or forward one second.
- `Up` / `Down`: Jump to the previous or next clip edge.
- `Home` / `End`: Jump to the start or end of the sequence.
- `Shift+L`: Toggle loop playback.
- `F`: Expand the video, or the file opened in its place, to the whole window over its timeline, and go back.

### Edit

- `Ctrl+Z`: Undo.
- `Ctrl+Shift+Z` or `Ctrl+Y`: Redo.
- `Ctrl+X` / `Ctrl+C` / `Ctrl+V`: Cut, copy, or paste at the playhead.
- `Ctrl+Shift+V`: Paste and make room (ripple insert).
- `Ctrl+D`: Duplicate selected clips.
- `Ctrl+A`: Select every clip in the sequence.
- `Delete` or `Backspace`: Delete selected mark, clips, transition, or marker.
- `Shift+Delete` or `Shift+Backspace`: Delete selected clips and close the gap.

### Timeline

- `Ctrl+K` or `Ctrl+B`: Split at the playhead.
- `Q` / `W`: Ripple-trim clip start or end to the playhead.
- `,` / `.`: Nudge selected clips one frame earlier or later.
- `D`: Toggle selected clips enabled or disabled.
- `Ctrl+Shift+D`: Detach audio from the selected video clip.
- `Ctrl+G`: Group selected clips into a nested sequence.
- `M`: Add a marker at the playhead, or name the active in/out range as a scene.
- `I` / `O` / `X`: Set range start, set range end, or clear the range.
- `=` or `+` / `-` / `Shift+Z`: Zoom in, zoom out, or fit the whole video.

### Tools and panes

- `V` / `C` / `Y`: Select tool, cut tool, or slip tool.
- `S`: Toggle timeline snapping.
- `P`: Toggle frame markup mode on the monitor.
- `N`: Write a note on the frame at the playhead.
- `Ctrl+S`: Save a version.
- `` ` ``: Toggle between the current video and the compared version.
- `Escape`: Cancel drag, leave the expanded view, close mark note or exit markup mode, exit version comparison, return to select tool, clear selection, or step out of a nested sequence.
- `Ctrl+O`: Open or close the video switcher.
- `[` / `]` / `\`: Toggle the files, chat, or inspector pane.
- `H`: Toggle the version history panel.
- `/`: Focus the chat input.
- `?`: Open keyboard shortcuts.

### Pointer actions

- Drag clip: Move without overlapping other clips.
- `Ctrl+Drag` clip: Move and make room (ripple).
- `Alt+Drag` clip: Copy clip.
- Drag edge: Trim clip.
- `Ctrl+Drag` edge: Trim and close the gap.
- Drag cut between touching clips: Roll the edit point.
- `Ctrl+Wheel` / `Shift+Wheel`: Zoom at pointer or scroll horizontally along the timeline.
- Click a mark in the list beside the monitor: Go to the frame it is on, and change what is written at it.

## Settings and HTTP API

- User-wide settings (`theme`, pane open/size states, `asset_view`, `asset_sort`, `snapping`, `record_picks`, `record_sound`, `record_pointer`, `record_microphone`, `record_camera`, `record_quality`, `record_fps`, `record_size`, `record_shrink`, `record_hotkey`, `export_quality`, `export_size`, `export_when_done`, `chat_model`, `chat_effort`, `media_models`, and dialog sizes) live in `app-settings.json`, and recent workspaces live in `app-workspaces.json`, in the platform user config directory.
- Per-video UI state (`sequence`, `playhead`, `zoom`, `scroll`, `range_in`, `range_out`, `closed_folders`) lives in `<video-id>/.agents/view.json`, and what is written in each chat or marked, and not sent, lives in `<video-id>/.agents/draft.json`. See [Storage](../06-storage.md).
- The frontend calls JSON endpoints registered in `VIEW_TOOLS` (`src/video_production/capabilities/app/view_tools.py`), each served at `POST /api/<name>` and typed via `app/src/connection/api.gen.ts` (generated by `uv run build-app.py types`).

## Python API

In `video_production.lib`:

```python
def app_server(workspace: Path | None = None) -> AppServer: ...


class AppServer:
    @property
    def workspace(self) -> Path | None: ...
    def open(self, port: int | None = None) -> App: ...
    def video_url(self, video: str) -> str: ...
    def wait(self, tell: Callable[[str], None]) -> None: ...
    def close(self) -> None: ...
```

- `app_server` returns an `AppServer` bound to `workspace`, or to the last opened workspace that still exists when `workspace` is `None`.
- `open(port)` starts the app and stage servers in daemon threads and returns `App` (with `App.url`) once both sockets are listening. Raises `port-held` if `port` is already in use.
- `video_url(video)` starts the server if needed and returns the URL opening directly on `video` (`http://127.0.0.1:<port>/#/<video-id>`). Raises `no-such-video` if the video does not exist.
- `wait(tell)` returns once the Windows app that started the process has it end, and does not return when anything else started it. `tell` is called with a line for the Windows app each time a recording or an export starts or ends.
- `close()` saves the recording that goes on, cancels the export that does, lets go of the hotkey, stops both servers, and disconnects open pages.

## CLI

See [CLI overview](../04-cli.md) for shared conventions and exit codes.

### `app`

Serves the browser editor on `127.0.0.1`, prints its URL to stdout, and runs until `Ctrl+C` (exits `0`). Exits `1` if the requested port is in use or the workspace/video does not exist.

```bash
video-production app [--workspace <dir>] [--video <id>] [--port <n>]
```

- `--workspace`: Project workspace directory. Defaults to the last opened workspace, or to the current working directory when `--video` is provided.
- `--video`: Video ID to open directly. Defaults to the last viewed video in the workspace.
- `--port`: Port to bind on `127.0.0.1`; chooses a free port when omitted.

To serve the app in the background on a fixed port without the [Windows app](../07-windows-app.md):

```powershell
# PowerShell (Windows)
Start-Process video-production -ArgumentList "app", "--port", "8793" -WindowStyle Hidden
Stop-Process -Id (Get-NetTCPConnection -LocalPort 8793 -State Listen).OwningProcess
```

```bash
# bash (macOS, Linux)
nohup video-production app --port 8793 > /dev/null 2>&1 &
pkill -f "video-production app --port 8793"
```
