"""Skill: what the tool tells an agent that has decided to drive it."""

from importlib.metadata import metadata
from importlib.metadata import version as distribution_version
from pathlib import Path

from video_production.core.manifest import MANIFEST_PATH, load_manifest
from video_production.schemas import Capability, ManifestRequirement, VideoProductionError

DISTRIBUTION = "video-production"

# One table drives the skill's capability list, so it cannot drift from what the CLI exposes.
# Every capability added to the library gets a row here, naming the capability's own skill:
# the Markdown in its folder's skills, at `capabilities/<name>/skills/skill_<capability>.md`.
CAPABILITIES = (
    Capability(
        "list-videos",
        "List the videos in the workspace.",
        model_backed=False,
        skill="capabilities/videos/skills/skill_list_videos.md",
    ),
    Capability(
        "create-video",
        "Make a blank video.",
        model_backed=False,
        skill="capabilities/videos/skills/skill_create_video.md",
    ),
    Capability(
        "produce-video",
        "Have an agent of the tool's own make or change a video.",
        model_backed=True,
        skill="capabilities/produce_video/skills/skill_produce_video.md",
    ),
    Capability(
        "steer-video",
        "Send a message to an agent while it works on a video.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_steer_video.md",
    ),
    Capability(
        "cancel-video",
        "Stop an agent that is at work on a video.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_cancel_video.md",
    ),
    Capability(
        "read-video-activity",
        "Print what the agents of a video's chats did, or follow what they do.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_read_video_activity.md",
    ),
    Capability(
        "list-chats",
        "List the chats about a video.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_list_chats.md",
    ),
    Capability(
        "rename-chat",
        "Name a chat about a video.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_rename_chat.md",
    ),
    Capability(
        "delete-chat",
        "Delete a chat about a video.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_delete_chat.md",
    ),
    Capability(
        "name-version",
        "Name what an agent changed, for an agent that `produce-video` started.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_name_version.md",
    ),
    Capability(
        "list-agent-providers",
        "List what can run the agents of produce-video here, and whether each is signed in.",
        model_backed=False,
        skill="capabilities/agent_providers/skills/skill_list_agent_providers.md",
    ),
    Capability(
        "list-intelligence-models",
        "List the models that `produce-video` can run an agent on.",
        model_backed=False,
        skill="capabilities/produce_video/skills/skill_list_intelligence_models.md",
    ),
    Capability(
        "read-video",
        "Print a video's document. Its skill teaches how to edit one.",
        model_backed=False,
        skill="capabilities/videos/skills/skill_read_video.md",
        resources=("schemas.py",),
    ),
    Capability(
        "read-plan",
        "Print a video's plan. Its skill teaches how to write one.",
        model_backed=False,
        skill="capabilities/planning/skills/skill_read_plan.md",
        resources=("schemas.py",),
    ),
    Capability(
        "create-plan",
        "Start a plan for a video, from what is on its timeline or blank.",
        model_backed=False,
        skill="capabilities/planning/skills/skill_create_plan.md",
    ),
    Capability(
        "save-video",
        "Save a video's document, merged with what others changed meanwhile.",
        model_backed=False,
        skill="capabilities/videos/skills/skill_save_video.md",
    ),
    Capability(
        "check-video",
        "Find what does not hold together in a video's document.",
        model_backed=False,
        skill="capabilities/videos/skills/skill_check_video.md",
    ),
    Capability(
        "list-assets",
        "List a video's files, with how long and how large each is.",
        model_backed=False,
        skill="capabilities/assets/skills/skill_list_assets.md",
    ),
    Capability(
        "import-assets",
        "Copy files and folders into a video.",
        model_backed=False,
        skill="capabilities/assets/skills/skill_import_assets.md",
    ),
    Capability(
        "list-references",
        "List what a video is to be like or to draw on: its references, and the folders linked to it.",
        model_backed=False,
        skill="capabilities/assets/skills/skill_list_references.md",
    ),
    Capability(
        "add-references",
        "Copy files and folders into a video's references, or link folders that stay where they are.",
        model_backed=False,
        skill="capabilities/assets/skills/skill_add_references.md",
    ),
    Capability(
        "view-video",
        "Draw frames of a video as pictures, to see how it looks.",
        model_backed=False,
        skill="capabilities/viewing/skills/skill_view_video.md",
    ),
    Capability(
        "view-assets",
        "Take frames of a video's footage and pictures, to see what is in them.",
        model_backed=False,
        skill="capabilities/viewing/skills/skill_view_assets.md",
    ),
    Capability(
        "export",
        "Make an MP4 of a video.",
        model_backed=False,
        skill="capabilities/exporting/skills/skill_export.md",
    ),
    Capability(
        "list-recording-sources",
        "List the windows and monitors that can be recorded.",
        model_backed=False,
        skill="capabilities/recording/skills/skill_list_recording_sources.md",
    ),
    Capability(
        "record",
        "Record a window, a monitor, or a web page, with its sound, into a video.",
        model_backed=False,
        skill="capabilities/recording/skills/skill_record.md",
    ),
    Capability(
        "stop-recording",
        "End what `record --detach` started, and get its files.",
        model_backed=False,
        skill="capabilities/recording/skills/skill_stop_recording.md",
    ),
    Capability(
        "record-terminal",
        "Record a terminal into a video while it does what a script says.",
        model_backed=False,
        skill="capabilities/recording/skills/skill_record_terminal.md",
    ),
    Capability(
        "send-input",
        "Press and hold keys, and use the mouse, in a window such as a game's.",
        model_backed=False,
        skill="capabilities/recording/skills/skill_send_input.md",
    ),
    Capability(
        "agent-browser",
        "Operate a web page in a hidden browser.",
        model_backed=False,
        skill="capabilities/tools/skills/skill_agent_browser.md",
    ),
    Capability(
        "cua-driver",
        "Operate a desktop app in the background.",
        model_backed=False,
        skill="capabilities/tools/skills/skill_cua_driver.md",
    ),
    Capability(
        "setup",
        "Download the programs that some of the above run, ahead of time.",
        model_backed=False,
        skill="capabilities/tools/skills/skill_setup.md",
    ),
    Capability(
        "list-components",
        "List the titles, scenes, effects, and transitions to use. Its skill teaches how to write one.",
        model_backed=False,
        skill="capabilities/components/skills/skill_list_components.md",
        resources=("schemas.py",),
    ),
    Capability(
        "copy-component",
        "Copy a component into a video, to change it there.",
        model_backed=False,
        skill="capabilities/components/skills/skill_copy_component.md",
    ),
    Capability(
        "list-versions",
        "List a video's versions and forks.",
        model_backed=False,
        skill="capabilities/versions/skills/skill_list_versions.md",
    ),
    Capability(
        "save-version",
        "Keep a video as it is now, to go back to.",
        model_backed=False,
        skill="capabilities/versions/skills/skill_save_version.md",
    ),
    Capability(
        "discard-changes",
        "Remove uncommitted changes and return to the newest version.",
        model_backed=False,
        skill="capabilities/versions/skills/skill_discard_changes.md",
    ),
    Capability(
        "restore-version",
        "Go back to a version, keeping everything since.",
        model_backed=False,
        skill="capabilities/versions/skills/skill_restore_version.md",
    ),
    Capability(
        "fork-version",
        "Start another line of versions, to try a direction.",
        model_backed=False,
        skill="capabilities/versions/skills/skill_fork_version.md",
    ),
    Capability(
        "app",
        "Serve the video editor in a browser page on this machine.",
        model_backed=False,
        skill="capabilities/app/skills/skill_app.md",
    ),
    Capability(
        "manifest", "Print the tool's manifest as JSON.", model_backed=False, skill="core/skills/skill_manifest.md"
    ),
)

# Paths relative to the skill directory. Both ship inside the package, so both resolve after installation.
SKILL_RESOURCES = ("SMART_TOOL.md", "lib.py")


def skill_directory() -> Path:
    """The installed package root, resolved at runtime, where the tool's own files live."""
    return MANIFEST_PATH.parent.resolve()


def version() -> str:
    """The installed package's version, from its metadata."""
    return distribution_version(DISTRIBUTION)


def repository_url() -> str | None:
    """The tool's canonical source, from the package metadata, or None when the package declares none."""
    for entry in metadata(DISTRIBUTION).get_all("Project-URL") or []:
        label, _, url = str(entry).partition(",")
        if label.strip().lower() == "repository":
            return url.strip()
    return None


def capability(name: str) -> Capability:
    """The capability that answers to `name`, as the skill and the CLI both present it."""
    for entry in CAPABILITIES:
        if entry.name == name:
            return entry
    known = ", ".join(entry.name for entry in CAPABILITIES)
    raise VideoProductionError(f"'{name}' is not a capability of this tool. The capabilities are: {known}.")


def skill_resources() -> list[str]:
    """The files the skill lists, as paths relative to the skill directory."""
    return _installed(SKILL_RESOURCES)


def skill(capability: str | None = None) -> str:
    """The tool's skill, or one capability's skill when named."""
    if capability is None:
        return _tool_skill()
    return _capability_skill(capability)


def _tool_skill() -> str:
    """The tool's skill: the manifest body, its prerequisites, the capability list, and where the tool's files are."""
    manifest = load_manifest()
    body = [
        manifest.body,
        "",
        *_prerequisites(manifest.requires),
        "## Capabilities",
        "",
        f"Each has its own skill: `{manifest.name} <capability> --help`.",
        "",
    ]
    for entry in CAPABILITIES:
        kind = "model-backed" if entry.model_backed else "deterministic"
        body.append(f"- `{entry.name}` [{kind}] -- {entry.summary}")
    return _document(manifest.name, [], manifest.name, body, skill_resources())


def _prerequisites(requires: list[ManifestRequirement]) -> list[str]:
    """The manifest's `requires` as a section of the skill, so prerequisites are written once, in the frontmatter."""
    if not requires:
        return []
    lines = ["## Prerequisites", ""]
    for requirement in requires:
        optional = " (optional)" if requirement.optional else ""
        lines.append(f"- `{requirement.name}`{optional}: {requirement.purpose} See {requirement.install}")
    return [*lines, ""]


def _capability_skill(name: str) -> str:
    """One capability's skill: the same shape as the tool's, scoped to what it takes, returns, and fails on."""
    entry = capability(name)
    tool = load_manifest().name
    # The body and the resources are checked together, so neither can name a file the package does not ship.
    body_path, *resources = _installed((entry.skill, *entry.resources))
    kind = "Model-backed." if entry.model_backed else "Deterministic."
    body = [kind, "", (skill_directory() / body_path).read_text(encoding="utf-8").strip()]
    return _document(
        f"{tool} {entry.name}",
        [f"Part of `{tool}`; `{tool} --help` is the tool's skill."],
        f"{tool} {entry.name}",
        body,
        resources,
    )


def _document(name: str, header: list[str], heading: str, body: list[str], resources: list[str]) -> str:
    """Render one skill, so the tool's and a capability's cannot drift apart in shape."""
    repository = repository_url()
    lines = [f'<skill_content name="{name}">', f"Skill directory: {skill_directory()}"]
    # A caller that can run the tool cannot always read its files, so the canonical source stands in for them.
    if repository:
        lines.append(f"Repository: {repository}")
    lines.append(f"Version: {version()}")
    lines.append("Relative paths in this skill are relative to the skill directory.")
    lines += header
    lines += ["", f"# {heading}", "", *body]
    if resources:
        lines += ["", "<skill_resources>"]
        lines += [f"  <file>{path}</file>" for path in resources]
        lines.append("</skill_resources>")
    lines.append("</skill_content>")
    return "\n".join(lines)


def _installed(paths: tuple[str, ...]) -> list[str]:
    """The given paths, checked against the installed package so a skill can never name a file that is not there."""
    root = skill_directory()
    missing = [path for path in paths if not (root / path).is_file()]
    if missing:
        raise VideoProductionError(
            f"The skill names files that are not in the installed package: {', '.join(missing)}. "
            f"Ship them under {root} or drop them from the skill."
        )
    return list(paths)
