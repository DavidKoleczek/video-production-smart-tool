# Chats

What is said about a video, and what its agents do about it. A chat is a request and those that went on from it, and a video can have any number of them.

## In a chat

- The first message starts a chat, or `produce-video` with `--new-chat`. Its agent names it, and the user can change that.
- Each chat has an agent session of its own, which later requests in it go on in. See [Producing](producing.md) for what an agent does with a request.
- A chat takes one request at a time. What is written while its agent works goes to the agent, which takes it in and goes on.
- Agents in different chats work at once.
- What an agent answered is in the chat too, by the name of its model.

In the app a message goes to an agent, which goes on when the app is closed. Where no agent provider is installed, messages are kept, and `read_prompt` has each written out for an agent outside the app.

## Storage

- Chats are stored in `<video-id>/.agents/chats.json`, the one written in last first. What the agents did is kept apart, in `runs.json` and `runs/`. Git ignores both by default. See [Storage](../06-storage.md#agents-runs).
- Chats sit outside version snapshots, so they stay as they are when a version is restored or the fork is switched.
- Until a chat is named, its title is the first non-empty line of the message (up to 60 characters), the first non-empty mark note, or the first reference's label.
- Sending a message requires either non-blank `text` or at least one entry in `references`; an empty message raises `empty-message`.
- Deleting a chat deletes what its agent did in it, and the copies of what was attached. The video and its versions stay.

## References and frame marks

Each message can attach a list of `Reference` objects pointing to parts of the video:

- `kind`: `clip`, `transition`, `track`, `marker`, `asset`, `moment`, or `range`.
- `id`: Entity ID in the sequence or asset path (omitted for `moment` and `range`).
- `sequence`: Sequence ID (defaults to `main`).
- `start` and `end`: Timestamps in seconds.
- `label`: Display label captured when the reference was created.
- `revision`: Document revision captured when the reference was created, used to detect whether the video changed afterward.
- `marks`: Visual annotations drawn on the frame at `start`.

Each `Mark` represents a shape drawn on the monitor in normalized `[0, 1]` coordinates from the canvas top-left, or a note about the whole frame:

- `shape`: `box` (two opposite corners), `circle` (two opposite bounding corners), `arrow` (tail and head), `sketch` (sequence of points), or `note` (nothing drawn).
- `points`: List of `(x, y)` fraction tuples, empty for a `note`.
- `note`: Optional text describing what should change at that mark.

In the browser editor, pressing `P` enters frame markup mode, pausing playback so dragging on the monitor draws a mark and opens its note field. Pressing `N` writes a note on the frame without drawing on it. The clock beside them adds the moment at the playhead to the message.

The marked frames are listed beside the monitor, for every chat about the video. Add to message puts all of them in the message being written, and they stay in the list, so they can be added in other chats as well. A change to one, or deleting it, also changes the messages it was added to. Once a message with them is sent they leave the list, and other messages they were added to keep them.

An agent gets each reference in words, resolved against the current `video.json`, and each marked frame as a picture with its marks drawn on it.

## Attached files

Files go with a message for the agent to look at, such as a style to follow, a script, or a screenshot. They do not go in the video's assets, unless the request asks for it.

- A file in the video's assets is given as it is. Any other is copied to the run it goes with, so it can still be read later in the chat. One larger than 512 MB is given by its own path instead.
- The agent is shown pictures right away, and opens the rest itself. `view-assets` takes frames of footage by its whole path.
- In the app they are dropped or pasted anywhere on the chat, or picked with the paperclip: from the files of the video, those attached before, those that are pinned, folders that were added, or the file dialog.

What is written and not sent yet is kept for each chat, with its marked frames and files, in `.agents/draft.json`, and so are the frames in the list of those that are marked.

## Prompts for agents outside the app

`read_prompt` renders a stored message into plain text for an agent that cannot see the browser app or video canvas. The generated prompt includes:

- The message text (or a default instruction when only mark notes were provided).
- The video's title, canvas resolution, frame rate, total duration, folder path, and `video.json` location, plus reminders to inspect `read-video --help` and snapshot with `save-version --if-changed`.
- Every attached reference resolved against the current `video.json`:
  - Clips: ID, name, track, sequence, timeline span in seconds and frames, media/component/sequence source details, note, and effects.
  - Transitions: ID, joined clips, cut timestamp, duration, and component parameters.
  - Tracks: ID, kind, name, clip IDs, and track effects.
  - Markers: ID, label, and timestamp or span.
  - Assets: File path and every clip currently playing it.
  - Moments and ranges: Timestamps, frame numbers, and the clips visible on screen from bottom track to top track.
- Each mark numbered sequentially (`Mark 1`, `Mark 2`, ...) with its shape, coordinates as canvas percentages from left and top, and note. One with nothing drawn is said to be on the whole frame.
- A notice if any reference's `revision` differs from the current document revision.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace`, `author`, and `VideoProductionError`):

```python
def read_chats(video: str, workspace: Path | None = None) -> Chats: ...
def send_message(
    video: str,
    text: str,
    chat: str | None = None,
    references: list[Reference] | None = None,
    author: Author | None = None,
    workspace: Path | None = None,
) -> Chats: ...
def rename_chat(
    name: str, video: str | None = None, chat: str | None = None, workspace: Path | None = None
) -> Chat: ...
def delete_chat(video: str, chat: str, workspace: Path | None = None) -> Chats: ...
def read_prompt(
    video: str,
    chat: str,
    message: str,
    workspace: Path | None = None,
) -> Prompt: ...
```

- `read_chats`, `send_message`, and `delete_chat` return `Chats` (`chats: list[Chat]`, each with `id`, `title`, `at`, and `messages`). A message has the `run` it goes with, and `is_answer` for what an agent said last.
- `send_message` only keeps a message, in a new chat when `chat` is `None`. [`produce_video` and `steer_video`](producing.md#python-api) have an agent answer it.
- `rename_chat` without `video` and `chat` is for an agent of `produce_video`, which names its own chat, once.
- `read_prompt` returns `Prompt` (`text: str`).
- Error reasons: `empty-message`, `no-such-chat`, `no-such-message`, `no-name`, `bad-feedback`, and `already-running` for deleting a chat whose agent is at work.

## CLI

See [CLI overview](../04-cli.md) for `--workspace` and exit codes. `<command> --help` has what each prints.

```bash
video-production list-chats --video <id> [--workspace <dir>] [--json]
video-production rename-chat --video <id> --chat <id> --name <name> [--workspace <dir>]
video-production delete-chat --video <id> --chat <id> [--workspace <dir>]
```
