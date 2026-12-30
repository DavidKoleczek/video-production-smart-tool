# CLI overview

The `video-production` CLI is a thin wrapper over the [Python library](03-library.md): one command per registered capability, using dashes in place of underscores for command and option names.

## Help and version

```text
video-production --version          print distribution name and installed version (-V)
video-production -h                 terse summary of commands
video-production --help             the tool's skill (same output as lib.skill())
video-production <command> -h       terse summary of one command
video-production <command> --help   that command's skill (same output as lib.skill("<command>"))
```

Running `video-production` with no arguments prints the terse command summary.

## Conventions

- `--workspace <dir>`: Available on every command that operates on a workspace. Defaults to the current working directory (except `app`, which defaults to the last opened workspace unless `--video` is passed).
- `--video <id>`: Identifies a video by its folder name in `.video-production/`, as printed by `list-videos`. Matching ignores case.
- `--json`: Available on every command that prints more than a line, except `app`, `manifest`, and those that run a tool. Prints the structured JSON returned by the library instead of plain text, and with `produce-video` and `read-video-activity` a line for each event.
- Streams: Standard input, output, and error are reconfigured to UTF-8 on startup so piped JSON and Unicode text work reliably on Windows.
- Exit codes: `0` on success, `1` when the library raises `VideoProductionError` (message printed to stderr) or a command-specific check fails (`check-video` with problems, `import-assets` or `add-references` with nothing brought in, `produce-video` whose agent did not finish), and `2` for invalid CLI syntax. A command that runs a tool exits with the code of that tool.

## Commands

Full flags, output behavior, and command-specific exit codes live on each feature page:

- [Videos](features/videos.md#cli): `list-videos`, `create-video`, `read-video`, `save-video`, `check-video`.
- [Assets](features/assets.md#cli): `list-assets`, `import-assets`.
- [References](features/references.md#cli): `list-references`, `add-references`.
- [Planning](features/planning.md#cli): `read-plan`, `create-plan`.
- [Producing](features/producing.md#cli): `produce-video`, `steer-video`, `cancel-video`, `read-video-activity`, `name-version`, `list-agent-providers`, `list-intelligence-models`.
- [Chats](features/chats.md#cli): `list-chats`, `rename-chat`, `delete-chat`.
- [Viewing](features/viewing.md#cli): `view-video`, `view-assets`.
- [Exporting](features/exporting.md#cli): `export`.
- [Recording](features/recording.md#cli): `list-recording-sources`, `record`, `stop-recording`, `record-terminal`.
- [Tools for agents](features/tools.md#cli): `setup`, `agent-browser`, `cua-driver`, `send-input`.
- [Components](features/components.md#cli): `list-components`, `copy-component`.
- [Versions](features/versions.md#cli): `list-versions`, `save-version`, `discard-changes`, `restore-version`, `fork-version`.
- [App](features/app.md#cli): `app`.

Additional operations used primarily by the app and scripts (such as `duplicate_video`, `delete_video`, asset move/copy/delete/folder/media helpers, `read_version`, `switch_fork`, `rename_fork`, `send_message`, `read_prompt`, and `list_media_models`) are available in `video_production.lib`.

## Metadata

### `manifest`

Prints the tool's `SMART_TOOL.md` manifest as JSON.

```bash
video-production manifest
```
