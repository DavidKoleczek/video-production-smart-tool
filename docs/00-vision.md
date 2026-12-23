# Vision

Creates and edits videos, including animations, movies, and GIFs.

## Goals

- It has an app that makes it easy to view and give feedback on a video - essentially a video editor that optimizes for steering agents.
- Workspace layout:
  - A "workspace" is the top-level directory of the user's project or directory where they are making videos (for example they may work on videos together to keep them consistent). 
  - `.video-production/` in it is the directory for everything related to what you do within this tool and app
    - This directory is broken up in the video projects. Each video project has assets that a user can add via just files (sounds, images, recordings, etc) and also all of the state of chats, versions, and so forth.
- We should have a concept of "progressive disclosure" where a user might start working on something from a high level - providing a description of the video, with some assets (or how to record assets). 
But then they can dig deeper and edit a more detailed two-column script, or even go down to the timeline itself.
- Videos are versioned so that changes can be reverted, and different paths experimented with. Almost like forks.
- We have reference videos that can be used to bootstrap new videos.
- It also helps you record on your desktop - something a little more friendly than OBS.
- The app can be opened by an agent or embeds its work through an MCP app.

## Non-Goals

- Not meant to be an expert on image, 3D model, audio generation, although it could use other tools for those.

## Principles

- The library is the tool. The CLI and any other surface are thin wrappers over it.
- The intelligence is behind an interface, so another implementation is a new module rather than a rewrite.
- The tool works on Windows, macOS, and Linux seamlessly with Windows as a top priority.
