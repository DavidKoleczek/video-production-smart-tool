# Documentation

Documentation for Video Production, a video creation and editing workspace exposed as a Python library, CLI, and local browser app.

- [Vision](00-vision.md): What Video Production is, its goals, and its principles.
- [Getting started](02-getting-started.md): Install the tool, create a video, import assets, have an agent work on it, and open the editor.

## Features

Each feature page covers behavior, Python library API, and CLI commands for that area.

- [Videos](features/videos.md): Creating, reading, saving, merging, validating, duplicating, and deleting videos.
- [Assets](features/assets.md): Importing, organizing, moving, copying, and deleting media files, plus thumbnails, filmstrips, peaks, and sound extraction.
- [References](features/references.md): What a video is to be like or to draw on, kept with it or linked from elsewhere on the machine.
- [Planning](features/planning.md): The script or storyboard of a video, its formats, and how the video is kept in step with it.
- [Producing](features/producing.md): Having an agent make or change a video, what it is given, and how its work is checked and kept.
- [Viewing](features/viewing.md): Frames of a video and of its files as pictures, for an agent to look at.
- [Exporting](features/exporting.md): Making an MP4 of a video, in any size up to 4K, just as the app plays it.
- [Recording](features/recording.md): Recording windows and monitors of this computer, with their sound, a camera, a microphone, a web page, and a terminal into a video's assets.
- [Tools for agents](features/tools.md): Operating web pages and desktop apps with agent-browser and cua-driver, and sending keys and the mouse to a window.
- [Components](features/components.md): Built-in, shared, and local generators, effects, and transitions, plus writing custom components.
- [Versions](features/versions.md): Snapshots, forks, automatic saves, discarding uncommitted changes, restoring versions, and comparing history.
- [Chats](features/chats.md): Talking to agents about a video, pointing at parts of it, marking frames, and attaching files.
- [App](features/app.md): Browser editor, workspace switching, playback, timeline editing, two-origin isolation, keyboard shortcuts, settings, and HTTP API.
- [Workspaces](features/workspaces.md): How projects store videos in `.video-production/`, video discovery, and bundled ffmpeg decoding.

## Interfaces and internals

- [Library overview](03-library.md): Python conventions (`video_production.lib`), error handling, function directory, and manifest/skill helpers.
- [CLI overview](04-cli.md): Help, version, shared flags, exit codes, and command directory.
- [Data model](05-data-model.md): Video document structure, timing rules, design decisions, and component execution model.
- [Storage](06-storage.md): Every file and directory read or written in a workspace, video folder, and user config directory.

## Desktop

- [Windows app](07-windows-app.md): The installer, the tray icon, and updates.

## Development

- [Contributing](../CONTRIBUTING.md): Development setup, precommit hooks, test markers, frontend and Windows app builds, releases, reference clones, and conformance checks.
