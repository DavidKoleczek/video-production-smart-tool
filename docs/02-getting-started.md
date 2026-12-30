# Getting started

Install Video Production, create your first video, import media, have an agent work on it, and open the browser editor.

> [!WARNING]
> Certain features like recording, MP4 export, frame viewing, and global recording hotkeys only work on Windows. Your experience may vary on other platforms. Consider creating a fork for the time being.

On Windows, the [Windows app](07-windows-app.md) installs everything below.

## Prerequisites

- [uv](https://docs.astral.sh/uv/getting-started/installation/)

- To have an agent make videos, one of:
  - The [Codex CLI](https://developers.openai.com/codex/auth), signed in with `codex login`
  - `ANTHROPIC_API_KEY`, or another supported [Claude Agent SDK authentication](https://code.claude.com/docs/en/agent-sdk/quickstart) method
- To have agents make pictures and sound effects for videos, a provider for [Image Design](https://github.com/DavidKoleczek/image-design-smart-tool/blob/main/docs/features/providers.md) and one for [Audio Production](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md), which both come with Video Production
- To have agents make voice-overs, and know what is said in a recording, an [ElevenLabs API key](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md#elevenlabs-api-key)

Video Production bundles ffmpeg through `imageio-ffmpeg`. Every capability but `produce-video` is deterministic and requires no model provider or API credentials.

## Install

1. Install the CLI tool, with both agent providers:

   ```bash
   uv tool install "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
   ```

   Use `[codex]` or `[claude]` for only one. Without any there is everything but `produce-video`.

1. On Windows, download what agents operate web pages, apps, and terminals with. See [Tools for agents](features/tools.md):

   ```bash
   video-production setup
   ```

1. Optionally install the Agent Skill so coding agents know how to drive the tool:

   ```bash
   npx skills add DavidKoleczek/video-production-smart-tool
   ```

1. Verify the installation by printing the tool manifest, and which agent providers are installed and signed in:

   ```bash
   video-production manifest
   video-production list-agent-providers
   ```

1. To use Video Production as a Python library in a project, add it as a dependency:

   ```bash
   uv add "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
   ```

## Create a video and import assets

Run commands from your project's top-level directory (the workspace), or pass `--workspace <dir>`. Videos are stored under `.video-production/` in that directory.

1. Create a blank video. The command prints the video's ID, generated from its title:

   ```bash
   video-production create-video --title "City tour"
   ```

1. Import media files or folders into the video:

   ```bash
   video-production import-assets ~/footage/skyline.mp4 ~/music/bed.wav --video city-tour
   ```

1. On Windows, record a window straight into the video until `Ctrl+C`. See [Recording](features/recording.md) for what it needs:

   ```bash
   video-production record --video city-tour --window Notepad
   ```

1. List the video's assets and available components:

   ```bash
   video-production list-assets --video city-tour
   video-production list-components --video city-tour
   ```

## Open the editor

Start the browser editor on your video:

```bash
video-production app --video city-tour
```

The command prints a local URL on `127.0.0.1` and keeps serving until interrupted with `Ctrl+C`. Omit `--workspace` and `--video` to reopen the last workspace and video opened in the app. See [App](features/app.md) for running the app in the background.

## Have an agent work on it

Say what you want, and watch it change in the app. It leaves a version to go back from, and on Windows an MP4 in the video's `exports`. See [Producing](features/producing.md):

```bash
video-production produce-video --video city-tour "Cut the skyline footage to 20 seconds with the music, and open on a title"
video-production produce-video --video city-tour "Hold the title a bit longer"
```

The chat in the app does the same. There, click clips, or mark up frames and add them to your message, to say what you mean, and attach files for the agent to look at. See [Chats](features/chats.md).

## Edit and version a video

A video is stored as a JSON document at `.video-production/<video-id>/video.json`. Edits made to the file or through the library appear in an open app within about a second, and concurrent edits are merged.

1. Read the current document and check how the schema works:

   ```bash
   video-production read-video --video city-tour
   video-production read-video --help
   ```

1. Save a version snapshot before making edits, then validate the document after editing:

   ```bash
   video-production save-version --video city-tour --if-changed --label "Before intro edit"
   video-production check-video --video city-tour
   video-production save-version --video city-tour --if-changed --label "Added intro"
   ```

1. Branch off into a fork to test another cut without disturbing the main line:

   ```bash
   video-production fork-version --video city-tour --name "Shorter cut"
   ```

## Export a video

On Windows, make an MP4 of the video, here in 4K. It goes in the video's `exports` folder. See [Exporting](features/exporting.md):

```bash
video-production export --video city-tour --size 2160
```

## Next steps

- Learn how projects store videos in [Workspaces](features/workspaces.md).
- Read the [Data model](05-data-model.md) to understand sequences, tracks, clips, keyframes, and components.
- Explore [Videos](features/videos.md), [Assets](features/assets.md), [References](features/references.md), [Planning](features/planning.md), [Producing](features/producing.md), [Chats](features/chats.md), [Viewing](features/viewing.md), [Exporting](features/exporting.md), [Recording](features/recording.md), [Tools for agents](features/tools.md), [Components](features/components.md), and [Versions](features/versions.md).
- Browse the [CLI overview](04-cli.md) or [Library overview](03-library.md).
