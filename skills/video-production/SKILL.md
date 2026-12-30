---
name: video-production
description: >-
  Creates and edits videos, including animations, movies, and GIFs. Drive it from the command line as `video-production`, or from Python through
  `video_production.lib`. Triggers on "video-production".
license: MIT
metadata:
  repository: https://github.com/DavidKoleczek/video-production-smart-tool
---

# Using video-production

Creates and edits videos, including animations, movies, and GIFs.

## Install

The tool installs from its repository, https://github.com/DavidKoleczek/video-production-smart-tool.

```bash
# as a CLI, with the agent providers for produce-video
uv tool install "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
# then download what it operates web pages, apps, and terminals with (Windows only so far)
video-production setup

# as a library, from another project
uv add "video-production[all] @ git+https://github.com/DavidKoleczek/video-production-smart-tool"

# once, without installing
uvx --from git+https://github.com/DavidKoleczek/video-production-smart-tool video-production --help
```

## Use it

Run `video-production --help`. It prints the tool's skill: when to use it, every capability, sharp
edges, and which files to read. Follow it. Then read the capability's own skill with
`video-production <command> --help` before calling it: it carries the arguments, a worked
invocation, and the result. Never work from memory.

## Keep it current

Keep the tool up to date for the user by default if the permission mode allows it using `uv tool upgrade video-production`.
Keep the skill up to date for the user with `npx skills update`, adding `-g` for global installs. It was added with `npx skills add DavidKoleczek/video-production-smart-tool`.
Do not try to get around restrictions or operate against the user's preferences to update tools (or skills).
