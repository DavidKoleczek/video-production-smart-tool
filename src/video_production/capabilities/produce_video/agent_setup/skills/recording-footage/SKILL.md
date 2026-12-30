---
name: recording-footage
description: >-
  Record a web page, a desktop app, a game, or a terminal into a video with the video-production CLI, while the user goes
  on using the computer. Load before recording anything.
---

Recording works on Windows only so far. Read the `--help` of each command you use.

## What to use

- A web page: `video-production agent-browser` opens and operates it, and `video-production record --web` records it.
- A desktop app: `video-production cua-driver` opens and operates it, and `video-production record --window` records it.
- A game, or anything else that needs keys held: the same, with `video-production send-input` to play it.
- A terminal: `video-production record-terminal` does what a script says and records it.

## Workflow

1. Go through the steps once without recording, so you know that they work and how long they take.
2. Start the recording with `--detach`, and with the most it can need as `--duration-seconds`.
3. Do the steps at a pace that can be followed, then run `video-production stop-recording`.
4. Look at the file with `video-production view-assets`. Record it again if something went wrong.
5. If the user wants it in the video, put it on the timeline without the waiting at its start and end.
6. Close what you opened.

## Guidelines

- Work in the background, since the user may be using the computer. Only use `send-input --real` if the user asks for it or nothing else works.
- Record the window and not the monitor, unless the user asks for it, so nothing else they have open is in the video.
- Only record a camera or a microphone if the user asks for it.
- Do not change the user's settings or files to get a shot.
- If something cannot be recorded, use a placeholder and tell the user.
