---
smart_tool_format: 1
name: video-production
version: 0.1.0
description: >-
  Creates and edits videos, including animations, movies, and GIFs.
use_cases:
  - >-
    Edit a video on a timeline in an app, such as cutting footage together with titles, motion graphics, and music
  - >-
    Have an agent make or change a video from a request, with the user watching and changing it in the app
  - >-
    Record a window or a monitor of a Windows computer, with its sound, into a video
  - >-
    Keep versions of a video, go back to one, and try different directions side by side
platforms:
  - linux
  - macos
  - windows
requires:
  - name: uv
    purpose: >-
      uv on PATH to install and run the tool.
    optional: false
    install: https://docs.astral.sh/uv/getting-started/installation/
  - name: codex-sign-in
    purpose: >-
      The Codex CLI signed in with ChatGPT or an API key, and video-production installed with the codex extra, for
      `produce-video` with a Codex model. Everything else works without it.
    optional: true
    install: https://developers.openai.com/codex/auth
  - name: claude-credentials
    purpose: >-
      ANTHROPIC_API_KEY, or a cloud provider's credentials, and video-production installed with the claude extra, for
      `produce-video` with a Claude model. Everything else works without them.
    optional: true
    install: https://code.claude.com/docs/en/agent-sdk/quickstart
  - name: image-provider
    purpose: >-
      A provider set up for Image Design, which comes with the tool, for the agents of `produce-video` to make pictures.
      Without one, they use the pictures there are.
    optional: true
    install: https://github.com/DavidKoleczek/image-design-smart-tool/blob/main/docs/features/providers.md
  - name: audio-provider
    purpose: >-
      A provider set up for Audio Production, which comes with the tool, for the agents of `produce-video` to make sound
      effects. Without one, they use the sounds there are.
    optional: true
    install: https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md
  - name: elevenlabs-api-key
    purpose: >-
      ELEVENLABS_API_KEY, or a key saved in Audio Production's settings, for the agents of `produce-video` to make
      voice-overs, and to know what is said in a recording, and when.
    optional: true
    install: https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md#elevenlabs-api-key
---

Edits videos: footage, pictures, sound, titles, and scenes drawn by code, on a timeline the user has open in an app and you change as a file.

You make the edits yourself, or `produce-video` has an agent of the tool's own make them. Before the first on a computer, `list-agent-providers` says which agent providers are signed in.

## When to use it

- The user wants a video put together or changed, such as footage cut to a voice, with titles and music.
- The user wants an animation or a motion graphic, on its own or in a video.
- The user wants to see a video, edit it by hand, or point at what should change in it.
- The user wants a window, their screen, a web page, a camera, or a microphone recorded for a video, on Windows.
- The user wants a video as an MP4, in any size up to 4K, on Windows.
- The user wants to keep versions of a video, or try another direction and be able to come back.

## Editing a video

1. `list-videos` prints the videos in the workspace, and `create-video` makes one.
1. `list-assets` prints the files there are for it. `import-assets` brings more in, and `record` records windows, monitors, a web page, a camera, and a microphone into it.
1. `list-references` prints what the video is to be like or to draw on, which is not part of it. `add-references` adds more.
1. Before editing, run `save-version --if-changed` so any unsaved work is kept as a snapshot marking the start of your change.
1. When the video has a plan, use `read-plan` (or `create-plan` to start one). Typically this should be in sync with the video.
1. Read `read-video --help`, which teaches the document, then change the video's `video.json` with your own file tools.
1. Run `check-video`, and fix what it names. Then look at what you made with `view-video`, which draws frames of it as pictures. `view-assets` does the same for its files.
1. When your changes are done, run `save-version --if-changed --label "..."` to mark the end of the change.
1. When the user wants a file of it, run `export`.

To do what a recording is to show, run `setup` on Windows first, then use `agent-browser` for a web page and `cua-driver` for a desktop app, with `send-input` for a game or whatever needs keys held. `record-terminal` does what a script says in a terminal, and records it.

Titles, scenes, effects, and transitions are components, which `list-components` prints. When none does what the video needs, write one, or change a copy that `copy-component` makes: `list-components --help` says how.
`discard-changes` removes uncommitted edits to the timeline and components and returns to the newest version. `restore-version` goes back to an older version, and `fork-version` tries another direction.

## Showing a video to the user

`app` serves the editor in a browser on this machine. Run it in the background with `--video`, and give the user the URL it prints.
It shows your changes within a second or so. The user can edit at the same time, and both are kept.
In its chats they talk to agents of `produce-video`, which `list-chats` and `read-video-activity` print. When the user gives you a message copied from one, that has the ids, times, and files of what they pointed at.

## Where a video is

Every capability works in a workspace, the top-level directory of the user's project: the working directory, or the one `--workspace` names.
Its videos are in `.video-production`, each a folder named by its id:

- `video.json`: the document.
- `assets/`: the files it is made from, in any folders.
- `.references/`: what it is to be like or to draw on. Git ignores it by default.
- `exports/`: the MP4s made of it.
- `components/<id>/`: its own components. Those in `.video-production/components/` are for every video in the workspace.
- `.agents/`: what the tool keeps, such as versions and chats. Leave it to the tool.

## Using it as a library

Use the Python library, `video_production.lib`, instead of the CLI to write a script, such as one that lays out many clips. It has every capability, and returns typed results.
Each capability's `--help` has a Python example, and `lib.py` has the signatures.
