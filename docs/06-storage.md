# Storage

Every file and directory Video Production reads or writes on disk, grouped by location.

## Workspace directory

Inside each workspace `<workspace>/.video-production/`:

- `.gitignore`: Allows everything needed to play and work on the video: `video.json`, `assets/`, `components/`, and `.agents/versions/`. It leaves out things that are more user specific like chats `.agents/`, `.references/`, `exports/`, and `*.tmp`. Written when a video is made or a file is pinned and there is none, and never changed after that, so a project can edit it.
- `components/<id>/`: Shared components available to every video in the workspace (`shared/<id>`).
- `.agents/attachments.json`: The files and folders pinned for attaching to messages. Gitignored.
- `<video-id>/`: One folder per video. A non-hidden subfolder is recognized as a video when it contains `video.json`.

Inside each video folder `<workspace>/.video-production/<video-id>/`:

- `video.json`: The video's timeline document (UTF-8 JSON with default-valued fields omitted).
- `assets/`: Media files and subfolders referenced by the video.
- `.references/`: What the video is to be like or to draw on. Gitignored.
- `.references/.folders.json`: The linked folders elsewhere on the machine, each with its path and when it was linked.
- `components/<id>/`: Components private to this video (`local/<id>`).
- `exports/`: The MP4s that were exported of it. An export replaces the last one of its name. `<title>-latest.mp4` is the one made after an agent's run. Gitignored.
- `.agents/`: Tool-managed metadata, versions, chats, agents' runs, caches, and locks. Created automatically on first write. All of it but `versions/` is gitignored.

## Video tool data (`.agents/`)

### Version history (`.agents/versions/`)

- `index.json`: Ordered list of all saved versions, all forks, and the ID of the active fork. `run_states` has how agents found the video, and how they left it when that was not worth a version, which is not part of the history.
- `index.lock`: File lock held while reading or updating version history.
- `objects/<xx>/<sha256-rest>`: Zlib-compressed snapshots of `video.json` and local `components/` files, stored by content hash under two-character prefix directories.
- `.agents/working.json`: Tracks which author (`person` or `agent`) made the current uncommitted edit and the resulting document revision, enabling automatic snapshots when edits cross between person and agent. Gitignored.

### Agents' runs

Gitignored, since they have everything the agent read.

- `runs.json`: Each request to `produce-video`, oldest first, with its chat, model, session, status, process, tokens used, and what it changed.
- `runs/<run-id>/prompt.md`: What the agent was told.
- `runs/<run-id>/events.jsonl`: What it did, one event a line. Long outputs of its commands are cut in the middle.
- `runs/<run-id>/files/`: Copies of what was attached to its messages.
- `runs/<run-id>/marks-<message-id>/`: The frames a message marked, with the marks drawn on them.
- `runs/<run-id>/steer`, `closed`, and `cancel`: The messages left for the agent, that it takes no more, and that it is to stop.
- `runs/<run-id>/version-name`: What the agent named the version with its changes.
- `runs/<run-id>/process.log`: What the process of a detached run printed.

The sessions themselves are where Codex and Claude Code keep theirs.

### Feedback and editor state

- `chats.json`: All chats about the video, with their messages and what agents answered, most recently updated first. Gitignored.
- `chats.json.lock`: File lock held while modifying `chats.json`. Gitignored.
- `view.json`: Per-video editor state in the app (active sequence, playhead time, timeline zoom, scroll offset, marked range, and collapsed folders of assets and references). Its modification time also determines which video was last viewed in the workspace. Gitignored.
- `plan-known.json`: The plan as agents know it, while the user changed it and no agent was told. Gitignored.
- `draft.json`: What is written in each chat in the app and not sent, with its marked frames and attached files, and every frame that is marked and not sent. Gitignored.

### Media cache (`.agents/cache/`)

All files in `cache/` are gitignored and regenerated on demand when missing or when source assets change:

- `probes.json`: Cached ffmpeg metadata (duration, display dimensions, fps, audio presence) keyed by asset path, file size, and modification time.
- `strip-<path-hash>-<version-hash>-<spec-hash>.jpg`: Horizontal filmstrip sheets for timeline clip previews.
- `thumb-<path-hash>-<version-hash>-<spec-hash>.jpg` (or `.png`): Single-frame thumbnails for assets and video list posters.
- `recording-<random>/`: What a recording has written so far, moved out once it is saved. It stays when a recording could not be saved, and is the one thing here that cannot be made again.
- `detached.json`, `detached.stop`, `detached.lock`, `detached.run`: The last report of a recording that goes on without the program that started it, the request to stop it, the lock it holds while it goes on, and the run whose agent started it.
- `export-<random>/`: What an export has written so far. It is gone once that ends.
- `views/<random>/`: The pictures of one `view-video` or `view-assets`, deleted after a day.
- `version-<hash>/`: The files of a version that was drawn.
- `attached/<random>/`: A file that was dropped or pasted into a message, until that is sent.
- `peaks-<path-hash>-<version-hash>-<step-hash>.json`: Precomputed audio amplitude peaks for timeline waveforms.

### Lock files

- `video.json.lock`: Held during document read-merge-write cycles, asset moves that rewrite document paths, and version transitions.
- `exports.lock`: Held while a file name is assigned to an export.
- `assets.lock`: Held while assigning unique filenames during imports, uploads, moves, copies, and recordings.

## User config directory

Stored in the `video-production` subfolder of the platform config directory:

- Windows: `%APPDATA%\video-production`
- macOS: `~/Library/Application Support/video-production`
- Linux: `$XDG_CONFIG_HOME/video-production` or `~/.config/video-production`

Files:

- `app-settings.json`: Global app settings shared across workspaces (theme, pane open/size states for files, chat, inspector, and timeline, asset view mode and sort order, timeline snapping, what was recorded last and whether with sound, the recording hotkey, the model picked last in a chat, the models agents make pictures and sound effects with, whether a video is exported once an agent is done with it, and saved dialog sizes).
- `windows-app.json`: The [Windows app](07-windows-app.md)'s port, and the first workspace until it is opened.
- `app-workspaces.json`: Up to 20 most recently opened workspaces (newest first), shared across app instances.

## Downloaded tools

`setup`, the [Windows app](07-windows-app.md)'s installer, or the first use of a tool, puts it in the `video-production` subfolder of the platform's folder for data of this computer, which on Windows is `%LOCALAPPDATA%\video-production`. Nothing there is lost by deleting it.

- `tools/<tool>/<version>/`: The program with its guide. For `agent-browser` also `run/`, with its screenshots and downloads, and for `cua-driver` its settings.
- `agent/<hash>/`: The commands that agents of `produce-video` run this tool and those that come with it with, or the skills that Claude is given.
- `input.json`: What `send-input` left down in each window that is still open, where its mouse was, and when it last used the real one.

## Temporary files

- Atomic writes create hidden temporary files (such as `.tmp` files or hidden staging files/folders in `assets/` and `.video-production/`) and rename them into place on completion, removing partial files on failure.
- `read_sound` writes a short-lived WAV inside a system temporary directory created per call and deletes it immediately after reading the bytes.
