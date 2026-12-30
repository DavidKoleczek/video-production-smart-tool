# Workspaces

Every capability that reads, creates, or edits videos operates in a workspace: the top-level directory of a project. Keeping multiple videos in one workspace lets them share components and stay organized together.

## Directory layout

Video Production keeps all project videos and shared components in `.video-production/` at the workspace root:

```text
<workspace>/
  .video-production/
    .gitignore
    components/
      <component-id>/
    <video-id>/
      video.json
      assets/
      components/
        <component-id>/
      .agents/
        cache/
        chats.json
        versions/
```

- Passing a path to `.video-production` itself resolves to its parent workspace directory.
- When `workspace` is omitted, CLI commands and library functions default to the current working directory. The browser app (`app` / `app_server`) defaults to the last opened workspace that still exists, unless `--video` is passed on the CLI (in which case it defaults to the current working directory).
- A workspace path that does not exist or is not a directory raises `VideoProductionError` with reason `no-such-workspace`.
- A workspace with no `.video-production/` directory yet lists as empty. Listing or opening a workspace writes nothing into it.
- `.video-production/` is created with the first video, along with a `.gitignore` that keeps what someone else needs to go on with a video and leaves out what is one person's or can be made again. It is only written when there is none, so edit it to change what the project keeps, or empty it to keep everything.

See [Storage](../06-storage.md) for every file stored inside `.video-production/` and in the user config directory.

## Video discovery

- Any direct subfolder of `.video-production/` whose name does not start with `.` and that contains a `video.json` file is recognized as a video.
- Video IDs are derived as lowercase hyphenated slugs from the video title, with numeric suffixes when a slug is already taken. The folder name `components` is reserved for workspace-shared components.
- Video lookups ignore case (`city-tour` matches `City-Tour`), returning the actual folder name on disk.
- Because a video is self-contained in its folder, copying, moving, or tracking a video under version control requires no external database.

## Media decoding

Media probing, thumbnail rendering, filmstrip generation, audio peak extraction, and WAV slicing use ffmpeg bundled through `imageio-ffmpeg`, so no separate ffmpeg installation is required. Probing runs concurrently across new or modified files and caches results in `.agents/cache/probes.json`.
