# Library overview

Every capability of Video Production lives in `video_production.lib`. The CLI and the browser app are thin wrappers over it and add no domain capability of their own.

Results are Pydantic models from `video_production.schemas`.

## Conventions

- `workspace: Path | None = None`: Accepted by every function that operates on a project. Defaults to the current working directory, except `app_server`, which defaults to the last opened workspace. Passing a path to `.video-production` resolves to its parent workspace. See [Workspaces](features/workspaces.md).
- `author: Author | None = None`: Accepted by functions that create or modify video history (`create_video`, `duplicate_video`, `save_video`, `move_asset`, and version mutators) or write in a chat (`produce_video`, `steer_video`, `send_message`). Defaults to `Author(kind="agent")`. The app passes `Author(kind="person")`.
- `VideoProductionError` (from `video_production.schemas`): Raised on recoverable failures with an actionable message and a stable `reason: str | None` attribute, such as `no-such-workspace`, `no-such-video`, or `bad-document`.

## Capabilities

Detailed signatures, return fields, and error reasons are on each feature page:

- [Videos](features/videos.md#python-api): `list_videos`, `create_video`, `duplicate_video`, `delete_video`, `read_video`, `save_video`, `check_video`, `read_changes`.
- [Assets](features/assets.md#python-api): `list_assets`, `import_assets`, `create_asset_folder`, `move_asset`, `copy_asset`, `delete_asset`, `read_filmstrip`, `read_thumbnail`, `read_peaks`, `read_sound`.
- [References](features/references.md#python-api): `list_references`, `add_references`.
- [Planning](features/planning.md#python-api): `read_plan`, `create_plan`.
- [Producing](features/producing.md#python-api): `produce_video`, `preview_prompt`, `Run`, `steer_video`, `cancel_video`, `read_video_activity`, `name_version`, `list_agent_providers`, `list_intelligence_models`, `list_media_models`.
- [Viewing](features/viewing.md#python-api): `view_video`, `view_assets`.
- [Exporting](features/exporting.md#python-api): `list_exports`, `export_video`.
- [Recording](features/recording.md#python-api): `list_recording_sources`, `read_recording_picture`, `open_recording_window`, `open_recording_camera`, `open_recording_microphone`, `start_recording`, `stop_recording`, `record_terminal`, `RecordingCamera`, `RecordingMicrophone`, `Recording`.
- [Tools for agents](features/tools.md#python-api): `setup_tools`, `run_tool`, `send_input`.
- [Components](features/components.md#python-api): `list_components`, `copy_component`.
- [Versions](features/versions.md#python-api): `list_versions`, `save_version`, `discard_changes`, `read_version`, `restore_version`, `fork_version`, `switch_fork`, `rename_fork`.
- [Chats](features/chats.md#python-api): `read_chats`, `send_message`, `rename_chat`, `delete_chat`, `read_prompt`.
- [App](features/app.md#python-api): `app_server`, `AppServer`.

## Manifest, skill, and version

Smart Tool metadata and self-documentation helpers in `video_production.lib`:

```python
def load_manifest() -> Manifest: ...
def skill(capability: str | None = None) -> str: ...
def version() -> str: ...
```

- `load_manifest` parses the packaged `SMART_TOOL.md` into `Manifest` (`smart_tool_format`, `name`, `version`, `description`, `use_cases`, `platforms`, `requires`, and Markdown `body`).
- `skill` returns the rendered tool skill (manifest body, `requires` prerequisites, capability list, package path, repository URL, and version), or one capability's skill when `capability` is named. Raises `VideoProductionError` listing valid capability names if `capability` is unknown.
- `version` returns the installed package version string from package metadata.

Capabilities are registered in `CAPABILITIES` in `video_production.core.skill` as `Capability` named tuples:

```python
class Capability(NamedTuple):
    name: str
    summary: str
    model_backed: bool
    skill: str
    resources: tuple[str, ...] = ()
```

- `name` and `summary`: Command name and one-line summary in the tool's capability list.
- `model_backed`: Whether the capability calls an AI model (`model-backed` vs `deterministic`). Only `produce-video` does.
- `skill`: Package-relative path to the capability's Markdown skill body (without frontmatter, title, or kind line).
- `resources`: Package-relative paths listed under `<skill_resources>` when non-empty.
