<h1 align="center">Video Production Smart Tool</h1>

<p align="center">Create, plan, edit, and iterate on videos with agents in one workspace.</p>

<p align="center">
  <a href="https://davidkoleczek.github.io/video-production-smart-tool/">Website</a> |
  <a href="docs/01-index.md">Documentation</a>
</p>

Video Production is a [Smart Tool](https://github.com/microsoft/amplifier-smart-tools) for creating and editing videos, including animations, movies, and GIFs. Drive it from a coding agent, the command line, Python, or the bundled browser app.

https://github.com/user-attachments/assets/b7a44fe1-87b3-4e3d-92a8-82cb8d4dd803

## Quickstart

> [!WARNING]
> Certain features like recording, MP4 export, frame viewing, and global recording hotkeys only work on Windows. Your experience may vary on other platforms. Consider creating a fork for the time being.
> Until v1.0.0 certain features might change and updating to new versions may mean having to update your videos manually to work with it.

1. Ask your agent:

   > Go to https://github.com/DavidKoleczek/video-production-smart-tool and install it.

2. Then ask for the video you want:

   > Create a 30-second product demo from the clips in ~/footage.

   > Record the demo app window, trim out the pauses, and add titles for each step.

   > In the intro, make the title a second longer and swap the background music for ~/music/bed.wav.

## How it works

Every command works in a workspace (the top-level directory of your project) and keeps videos under `.video-production/`. 
Each video lives in its own folder with its timeline (`video.json`), assets, references, local components, and version history. 
Tool state such as chats, agent runs, etc is gitignored by default while the video definition, assets, components, and versions stay with the project.

- Produce video agent: `produce-video` runs an agent (via the [OpenAI Codex SDK](https://github.com/openai/codex/tree/main/sdk/python) or [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-python)) in your workspace. It writes plans, edits the timeline and custom components, creates pictures and sounds through bundled [Image Design](https://github.com/DavidKoleczek/image-design-smart-tool) and [Audio Production](https://github.com/DavidKoleczek/audio-production-smart-tool), records footage on Windows, and checks its own work.
- Plan mode: Outline a video section by section. Edit the plan in the app and send updates to the agent so the timeline stays in step with the script.
- Giving feedback: Work with agents directly in the app's chats. You can give feedback directly on the video. Every change is versioned, so you can compare cuts side by side or branch into different options.
- Workspace management: Keep every video, imported or recorded asset, linked reference folder, and reusable component in one `.video-production/` workspace. The browser app updates live as agents or scripts edit files.
- Recording: Capture all sorts of apps and record directly in the app.

## Command line

Launch the browser editor from any directory:

```bash
# Serve the editor in your browser (reopens the last workspace, or pass --workspace <dir>)
video-production app

# Open a specific video in the current workspace
video-production app --video city-tour
```

Workspace commands (default to the current directory, or pass `--workspace <dir>`):

```bash
# Create a video, bring in assets, and attach references
video-production create-video --title "City tour"
video-production import-assets ~/footage/skyline.mp4 ~/music/bed.wav --video city-tour
video-production add-references ~/notes/brief.md --video city-tour

# Work on the video itself
video-production produce-video --video city-tour "Open on a title, and cut the footage to 20 seconds with the music"

# Read the plan or document, validate it, and keep versions or forks
video-production read-plan --video city-tour
video-production check-video --video city-tour
video-production save-version --video city-tour --label "First cut"
video-production fork-version --video city-tour --name "Shorter"

# On Windows, record a window into assets and export an MP4
video-production record --video city-tour --window Notepad
video-production export --video city-tour --size 2160
```

Run `video-production -h` for every command, or `video-production <command> --help` for full usage.
Every capability is also available in Python through `video_production.lib`.

## Installation

### Windows app

Download [VideoProductionSetup.exe](https://github.com/DavidKoleczek/video-production-smart-tool/releases/latest) to install the tool, the skill, the tools agents use, and a tray app with updates and a global recording hotkey. See [Windows app](docs/07-windows-app.md).

### Manual install

Prerequisites:

- [uv](https://docs.astral.sh/uv/getting-started/installation/)
- [Node.js](https://nodejs.org/), for the `npx skills` commands
- Optional, to have an agent produce videos, at least one agent provider:
  - `codex`: the [Codex CLI](https://github.com/openai/codex) signed in with ChatGPT or an API key. See [authentication](https://developers.openai.com/codex/auth).
  - `claude`: `ANTHROPIC_API_KEY`, or another supported [Claude Agent SDK authentication](https://code.claude.com/docs/en/agent-sdk/quickstart) method.
- Optional, for agents to generate pictures and sound effects: a provider configured for [Image Design](https://github.com/DavidKoleczek/image-design-smart-tool/blob/main/docs/features/providers.md) and [Audio Production](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md), which both install with the tool.
- Optional, for voice-overs and speech-to-text transcripts: an [ElevenLabs API key](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md#elevenlabs-api-key).

Install the Agent Skill and the CLI:

```bash
# Install the Agent Skill so your coding agent knows how to use it
npx skills add DavidKoleczek/video-production-smart-tool

# Install the CLI with both agent providers (or [codex], [claude], or no extra)
uv tool install "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"

# On Windows, download tools agents use to operate web pages, apps, and terminals
video-production setup

# Verify the install; needs no credentials
video-production manifest

# Check whether the agent providers are signed in
video-production list-agent-providers
```

Optionally install the Smart Tools skill so your agent knows about Smart Tools: `npx skills add microsoft/amplifier-smart-tools`.

### Python library

```bash
uv add "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
```

### Update and uninstall

The Windows app updates from its tray icon or settings, and uninstalls from Windows' installed apps. Otherwise:

```bash
# Update
npx skills update video-production   # add -g for global installs
uv tool upgrade video-production

# Uninstall
npx skills remove video-production   # add -g for global installs
uv tool uninstall video-production
```

## Documentation

- [Documentation index](docs/01-index.md): All guides, feature pages, and references.
- [Getting started](docs/02-getting-started.md): Walkthrough from install to your first video.
- [CLI overview](docs/04-cli.md): Flags, exit codes, and full command directory.
- [Library overview](docs/03-library.md): Python API conventions and function directory.
- [Data model](docs/05-data-model.md): Video document structure, keyframes, and component model.
- [Storage](docs/06-storage.md): Files and directories written in a workspace and user config.
- [Windows app](docs/07-windows-app.md): Desktop installer, tray icon, and updates.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and test commands.

## License

[MIT](LICENSE).
