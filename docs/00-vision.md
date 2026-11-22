# Vision

Creates and edits videos, including animations, movies, and GIFs.

## Goals

- It has an app that makes it easy to view and give feedback on a video - essentially a video editor that optimizes for steering agents.
- The app can be opened by an agent or embeds its work through an MCP app.


## Non-Goals

- Not meant to be an expert on image, 3D model, sound generation, although it could use other tools for image generation, 3D modeling, etc.

## Principles

- The library is the tool. The CLI and any other surface are thin wrappers over it.
- The intelligence is behind an interface, so another implementation is a new module rather than a rewrite.
- The tool works on Windows, macOS, and Linux seamlessly.
