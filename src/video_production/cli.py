"""Command line entry point for Video Production."""

import asyncio
from collections.abc import Callable, Coroutine
import io
import json as json_module
from pathlib import Path
import sys
import time
from typing import Annotated, Any, cast

import typer

# Typer vendors Click, so a command that overrides Click's own hooks has to speak the vendored types.
from typer._click import Context, Parameter
from typer._coercion import bool_flag_type_descriptor
from typer.core import TyperCommand, TyperOption
from typer.models import CommandFunctionType

from video_production import lib
from video_production.core.skill import DISTRIBUTION
from video_production.schemas import (
    AssetImports,
    LinkedFolder,
    PlanView,
    Problem,
    ReasoningEffort,
    RecordedFiles,
    RecordingFps,
    RecordingQuality,
    RunEvent,
    RunResult,
    ToolName,
    Version,
    VersionHistory,
    VideoDocument,
    VideoPictures,
    VideoProductionError,
)
from video_production.shared.documents import document_text, parse_document
from video_production.shared.runs.runs import stopped_by_signals

WORKSPACE_HELP = "The project's top-level directory, whose .video-production holds the videos; here when omitted."
VIDEO_HELP = "The video's id, as list-videos prints it."
JSON_HELP = "Print JSON instead of text."
CHAT_HELP = "The chat's id, as list-chats prints it."
FILES_HELP = "A file for the agent to look at, such as a style to follow. Repeatable."
ARGS_HELP = "What it is run with, as it is. Its own guide, which --help names, has what there is."
FRAME_SIZE_HELP = "The pixels of the shorter side of each frame; as large as fits on one sheet when omitted."
SEPARATE_HELP = "Write each frame to a file of its own."
STDIN = "-"


class CapabilityCommand(TyperCommand):
    """Every capability answers `-h` with the generated summary and `--help` with its skill from the library."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        kwargs["add_help_option"] = False
        super().__init__(*args, **kwargs)

    def get_params(self, ctx: Context) -> list[Parameter]:
        def short(ctx: Context, param: Parameter, value: bool) -> None:
            if value and not ctx.resilient_parsing:
                typer.echo(ctx.get_help())
                ctx.exit()

        def capability_skill(ctx: Context, param: Parameter, value: bool) -> None:
            if value and not ctx.resilient_parsing:
                typer.echo(lib.skill(self.name))
                ctx.exit()

        return [
            *super().get_params(ctx),
            TyperOption(
                param_decls=["-h"],
                type_descriptor=bool_flag_type_descriptor(),
                is_flag=True,
                is_eager=True,
                expose_value=False,
                callback=short,
                help="Terse summary of this capability.",
            ),
            TyperOption(
                param_decls=["--help"],
                type_descriptor=bool_flag_type_descriptor(),
                is_flag=True,
                is_eager=True,
                expose_value=False,
                callback=capability_skill,
                help="This capability's skill, for an agent about to call it.",
            ),
        ]


class SmartToolTyper(typer.Typer):
    """A Typer whose commands are CapabilityCommand by default, so a capability added later inherits the help split."""

    def command(
        self, *args: Any, cls: type[TyperCommand] = CapabilityCommand, **kwargs: Any
    ) -> Callable[[CommandFunctionType], CommandFunctionType]:
        return super().command(*args, cls=cls, **kwargs)


app = SmartToolTyper(
    no_args_is_help=True,
    pretty_exceptions_show_locals=False,
    # `-h` is the terse summary and `--help` is the skill, at both scopes. On the root, the callback's parameter
    # claims `--help` and Click drops a help option name a parameter already took, which leaves the generated
    # summary on `-h`; on a capability, CapabilityCommand splits the two itself.
    context_settings={"help_option_names": ["-h", "--help"]},
)
# For a command that runs another program: once an argument of that program's has come, every later one is too.
PASSED_ON = {"ignore_unknown_options": True, "allow_interspersed_args": False}


def _print_skill(value: bool) -> None:
    """Answer the root `--help` with the skill the library composes, leaving `-h` to Typer."""
    if value:
        typer.echo(lib.skill())
        raise typer.Exit()


def _print_version(value: bool) -> None:
    if value:
        typer.echo(f"{DISTRIBUTION} {lib.version()}")
        raise typer.Exit()


@app.callback()
def cli(
    version: Annotated[
        bool,
        typer.Option("--version", "-V", is_eager=True, callback=_print_version, help="Print the version and exit."),
    ] = False,
    help: Annotated[
        bool,
        typer.Option(
            "--help", is_eager=True, callback=_print_skill, help="This tool's skill, for an agent driving it."
        ),
    ] = False,
) -> None:
    """Creates and edits videos, including animations, movies, and GIFs"""


@app.command(name="app")
def serve(
    workspace: Annotated[
        Path | None,
        typer.Option(
            "--workspace",
            help="The project's top-level directory, whose .video-production holds the videos. When omitted, the one "
            "opened last in the app, or with --video, here.",
        ),
    ] = None,
    video: Annotated[str | None, typer.Option("--video", help=f"Open on this video. {VIDEO_HELP}")] = None,
    port: Annotated[
        int | None, typer.Option("--port", help="The port on 127.0.0.1; a free one is chosen when omitted.")
    ] = None,
) -> None:
    """Serve the video editor in a browser page on this machine, until Ctrl+C. Deterministic."""
    server = lib.app_server(workspace=Path.cwd() if workspace is None and video is not None else workspace)
    url = server.open(port).url
    try:
        typer.echo(url if video is None else server.video_url(video))
        server.wait(typer.echo)
    except KeyboardInterrupt:
        pass
    finally:
        server.close()


@app.command()
def list_videos(
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Every video in the workspace, the one changed last first. Deterministic."""
    listing = lib.list_videos(workspace=workspace)
    if json:
        typer.echo(listing.model_dump_json(indent=2))
        return
    if not listing.videos:
        typer.echo(f"There are no videos in {listing.directory}.")
    for video in listing.videos:
        typer.echo(video.line())


@app.command()
def create_video(
    title: Annotated[str, typer.Option("--title", help="What the video is called. Its id is made from it.")],
    width: Annotated[int, typer.Option("--width", help="The canvas's width in pixels.")] = 1920,
    height: Annotated[int, typer.Option("--height", help="The canvas's height in pixels.")] = 1080,
    fps: Annotated[float, typer.Option("--fps", help="Frames a second, from 1 to 240.")] = 30,
    plan: Annotated[bool, typer.Option("--plan", help="Start it with a blank plan.")] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Make a blank video, and print its id. Deterministic."""
    video = lib.create_video(title=title, width=width, height=height, fps=fps, plan=plan, workspace=workspace)
    typer.echo(video.model_dump_json(indent=2) if json else video.id)


@app.command()
def produce_video(
    prompt: Annotated[str, typer.Argument(help="What to do in the video.", show_default=False)],
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    file: Annotated[list[Path] | None, typer.Option("--file", help=FILES_HELP)] = None,
    chat: Annotated[
        str | None,
        typer.Option("--chat", help=f"The chat to go on in; the one written in last when omitted. {CHAT_HELP}"),
    ] = None,
    new_chat: Annotated[bool, typer.Option("--new-chat", help="Start a new chat.")] = False,
    new_session: Annotated[
        bool, typer.Option("--new-session", help="Start a new session in the chat, told what was said in it.")
    ] = False,
    model: Annotated[
        str | None, typer.Option("--model", help="The model the agent runs on; list-intelligence-models has them.")
    ] = None,
    reasoning_effort: Annotated[
        ReasoningEffort | None,
        typer.Option("--reasoning-effort", help="How much it reasons; the model's own default when omitted."),
    ] = None,
    timeout_seconds: Annotated[
        float | None, typer.Option("--timeout-seconds", help="How long it may take; no limit when omitted.")
    ] = None,
    export: Annotated[
        bool | None,
        typer.Option(
            "--export/--no-export",
            help="Export the video once the agent is done with it; as the app's settings have it when omitted.",
            show_default=False,
        ),
    ] = None,
    detach: Annotated[
        bool, typer.Option("--detach", help="Return once the agent is at work, and leave it to go on by itself.")
    ] = False,
    show_prompt: Annotated[
        bool, typer.Option("--show-prompt", help="Print what the agent would be told, and do not start it.")
    ] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help="Print each event of the run as a line of JSON.")] = False,
) -> None:
    """Have an agent make or change a video, which is then checked, exported, and kept as a version. Exits 1 when it did
    not finish. Model-backed."""
    if show_prompt:
        shown = lib.preview_prompt(
            video=video,
            prompt=prompt,
            files=file,
            chat=chat,
            new_chat=new_chat,
            new_session=new_session,
            model=model,
            export=export,
            workspace=workspace,
        )
        typer.echo(shown.text)
        return
    starting = lib.produce_video(
        video=video,
        prompt=prompt,
        files=file,
        chat=chat,
        new_chat=new_chat,
        new_session=new_session,
        model=model,
        reasoning_effort=reasoning_effort,
        timeout_seconds=timeout_seconds,
        export=export,
        detach=detach,
        workspace=workspace,
    )
    if detach:
        run = asyncio.run(starting)
        if json:
            typer.echo(json_module.dumps({"run": run.run_id, "chat": run.chat}))
            return
        typer.echo(f"The agent is at work, in the chat {run.chat}.")
        typer.echo(f"Follow it with `video-production read-video-activity --video {video} --chat {run.chat} --follow`.")
        return
    result = asyncio.run(_follow(starting, json))
    if not json:
        _print_result(result)
    if result.status != "done":
        raise typer.Exit(1)


async def _follow(starting: Coroutine[Any, Any, lib.Run], as_json: bool) -> RunResult:
    """Print what an agent does until it is done, and return how that went."""
    run = await starting
    said = Said(as_json)
    with stopped_by_signals(run):
        async for event in run.events():
            said.take(event)
        return await run.result()


class Said:
    """What an agent does, printed as it comes. What it says is printed once it goes on, since what it says last is the
    result."""

    def __init__(self, as_json: bool) -> None:
        self._as_json = as_json
        self._last = ""

    def take(self, event: RunEvent) -> None:
        if self._as_json:
            typer.echo(event.model_dump_json())
        elif event.kind == "agent" and event.text:
            if self._last:
                typer.echo(self._last, err=True)
            self._last = event.text
        elif event.text and event.data.get("status") != "done":
            typer.echo(event.text, err=True)


def _print_result(result: RunResult) -> None:
    if result.message:
        typer.echo(result.message)
    for changed in result.changed:
        if changed.version is None:
            typer.echo("Saved no version, since neither the timeline nor the plan changed.")
        else:
            typer.echo(f"Version {_version(changed.version)}")
        if changed.export is not None:
            typer.echo(f"Exported {changed.export}")
        if changed.export_problem is not None:
            typer.echo(f"It was not exported. {changed.export_problem}", err=True)
        _print_problems(changed.problems, err=True)


@app.command()
def steer_video(
    message: Annotated[str, typer.Argument(help="What to tell the agent.", show_default=False)],
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    chat: Annotated[
        str | None,
        typer.Option("--chat", help=f"Its chat, when more than one agent is at work on the video. {CHAT_HELP}"),
    ] = None,
    file: Annotated[list[Path] | None, typer.Option("--file", help=FILES_HELP)] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
) -> None:
    """Send a message to an agent while it works on a video. Deterministic."""
    run = lib.steer_video(video=video, message=message, chat=chat, files=file, workspace=workspace)
    typer.echo(f"Sent to the agent in the chat {run.chat}.")


@app.command()
def cancel_video(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    chat: Annotated[
        str | None,
        typer.Option("--chat", help=f"Its chat, when more than one agent is at work on the video. {CHAT_HELP}"),
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
) -> None:
    """Stop an agent that is at work on a video. What it changed until then is kept as a version. Deterministic."""
    run = lib.cancel_video(video=video, chat=chat, workspace=workspace)
    typer.echo(f"Stopping the agent in the chat {run.chat}.")


@app.command()
def read_video_activity(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    chat: Annotated[str | None, typer.Option("--chat", help=f"Only this chat. {CHAT_HELP}")] = None,
    follow: Annotated[
        bool, typer.Option("--follow", help="Go on printing what happens until no agent is at work.")
    ] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help="Print each event as a line of JSON.")] = False,
) -> None:
    """What the agents of a video's chats did, and with --follow what they do. Deterministic."""
    cursor: str | None = None
    said: dict[str, Said] = {}
    while True:
        activity = lib.read_video_activity(video=video, after=cursor, workspace=workspace)
        cursor = activity.cursor
        shown = [run for run in activity.runs if chat in (None, run.chat)]
        for run in shown:
            events = activity.events.get(run.id, [])
            if events and run.id not in said:
                said[run.id] = Said(as_json=False)
                if not json:
                    typer.echo(f"Run {run.id} in the chat {run.chat}, {run.status}: {run.prompt}")
            for event in events:
                if json:
                    typer.echo(json_module.dumps({"run": run.id, "chat": run.chat, **event.model_dump(mode="json")}))
                    continue
                said[run.id].take(event)
                if event.kind in ("finished", "failed"):
                    _print_result(RunResult.model_validate(event.data))
        if not follow or not any(run.status == "running" for run in shown):
            return
        time.sleep(1)


@app.command()
def list_chats(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help="Print them with all that was said.")] = False,
) -> None:
    """The chats about a video, the one written in last first. Deterministic."""
    chats = lib.read_chats(video=video, workspace=workspace)
    if json:
        typer.echo(chats.model_dump_json(indent=2))
        return
    runs = lib.read_video_activity(video=video, workspace=workspace).runs
    working = {run.chat for run in runs if run.status == "running"}
    if not chats.chats:
        typer.echo("There are no chats about this video.")
    for each in chats.chats:
        typer.echo(f"- {each.id}: {each.title}, {each.at}{', its agent is at work' if each.id in working else ''}")


@app.command()
def rename_chat(
    name: Annotated[str, typer.Option("--name", help="What to call it, in a few words.")],
    video: Annotated[str | None, typer.Option("--video", help=f"The video it is about. {VIDEO_HELP}")] = None,
    chat: Annotated[
        str | None, typer.Option("--chat", help=f"{CHAT_HELP} When omitted, that of the agent that runs this.")
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
) -> None:
    """Name a chat about a video. Deterministic."""
    typer.echo(lib.rename_chat(name=name, video=video, chat=chat, workspace=workspace).title)


@app.command()
def delete_chat(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    chat: Annotated[str, typer.Option("--chat", help=CHAT_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
) -> None:
    """Delete a chat about a video, with what its agent did in it. The video stays as it is. Deterministic."""
    lib.delete_chat(video=video, chat=chat, workspace=workspace)
    typer.echo("Deleted.")


@app.command()
def name_version(
    name: Annotated[str, typer.Option("--name", help="What changed, in a few words.")],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
) -> None:
    """Name the version that the work of the agent that runs this is saved as. Deterministic."""
    typer.echo(lib.name_version(name=name, workspace=workspace))


@app.command()
def list_agent_providers(json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False) -> None:
    """What can run the agents of produce-video here, and whether each is signed in. Deterministic."""
    providers = lib.list_agent_providers()
    typer.echo(providers.model_dump_json(indent=2) if json else "\n".join(providers.lines()))


@app.command()
def list_intelligence_models(json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False) -> None:
    """The models that produce-video can run an agent on here. Deterministic."""
    offered = lib.list_intelligence_models()
    if json:
        typer.echo(offered.model_dump_json(indent=2))
        return
    typer.echo("\n".join(offered.lines()) or offered.problem)


@app.command()
def read_video(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help="Print the revision, folder, and problems with it.")] = False,
) -> None:
    """Print a video's document, as its video.json has it. Its --help has the shape of one. Deterministic."""
    found = lib.read_video(video=video, workspace=workspace)
    if json:
        typer.echo(found.model_dump_json(indent=2, by_alias=True))
        return
    typer.echo(document_text(found.document), nl=False)
    typer.echo(f"This is {found.directory / 'video.json'}.", err=True)
    _print_problems(found.problems, err=True)


@app.command()
def read_plan(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Print a video's plan. Its --help says how to write one. Deterministic."""
    _print_plan(lib.read_plan(video=video, workspace=workspace), json)


@app.command()
def create_plan(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    blank: Annotated[bool, typer.Option("--blank", help="Leave out what is on the timeline.")] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Give a video that has no plan one, which says what is on its timeline. Deterministic."""
    plan = lib.create_plan(video=video, blank=blank, workspace=workspace)
    if json:
        typer.echo(plan.model_dump_json(indent=2))
        return
    _print_plan(lib.read_plan(video=video, workspace=workspace), as_json=False)


@app.command()
def save_video(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    document: Annotated[str, typer.Option("--document", help="The file with the document, or - for stdin.")],
    base: Annotated[
        Path | None,
        typer.Option(
            "--base",
            help="A file with the document it was edited from, to keep what others changed since. When omitted, the "
            "document replaces what is there.",
        ),
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Keep a video's document, merged with what others changed in it since --base. Deterministic."""
    saved = lib.save_video(
        video=video,
        document=_document(document),
        base=None if base is None else _document(str(base)),
        workspace=workspace,
    )
    if json:
        typer.echo(saved.model_dump_json(indent=2, by_alias=True))
        return
    typer.echo(f"Saved revision {saved.revision}.")
    for path in saved.conflicts:
        typer.echo(f"Someone else changed {path} too. What you saved stands.")
    _print_problems(saved.problems)


@app.command()
def check_video(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """What does not hold together in a video's document. Exits 1 when there is something. Deterministic."""
    problems = lib.check_video(video=video, workspace=workspace)
    if json:
        typer.echo(json_module.dumps([problem.model_dump() for problem in problems], indent=2, ensure_ascii=False))
    else:
        _print_problems(problems)
    if problems:
        raise typer.Exit(1)
    if not json:
        typer.echo("The document holds together.")


@app.command()
def list_assets(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Every file in a video's assets, with what it holds. Deterministic."""
    listing = lib.list_assets(video=video, workspace=workspace)
    if json:
        typer.echo(listing.model_dump_json(indent=2))
        return
    if not listing.assets:
        typer.echo(f"There are no files in {listing.directory / 'assets'}.")
    for asset in listing.assets:
        typer.echo(asset.line())


@app.command()
def list_references(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Every reference of a video by its whole path, with what it holds, and the linked folders. Deterministic."""
    listing = lib.list_references(video=video, workspace=workspace)
    if json:
        typer.echo(listing.model_dump_json(indent=2))
        return
    if not listing.assets and not listing.linked:
        typer.echo(f"There are no references in {listing.where('.references')}.")
    for linked in listing.linked:
        typer.echo(_linked_line(linked))
    for asset in listing.assets:
        typer.echo(asset.model_copy(update={"path": str(listing.where(asset.path))}).line())


def _linked_line(linked: LinkedFolder) -> str:
    line = f"- {linked.folder}: linked folder"
    if linked.is_missing:
        return f"{line}, which is not there now"
    return f"{line}, with more files than are listed" if linked.is_cut else line


@app.command()
def add_references(
    paths: Annotated[list[Path], typer.Argument(help="Files, and folders of them.", show_default=False)],
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    link: Annotated[
        bool, typer.Option("--link", help="Leave the folders where they are, and only list what is in them.")
    ] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Copy files and folders from anywhere on the machine into a video's references, or link folders. Exits 1 when
    nothing came in. Deterministic."""
    _print_imports(lib.add_references(video=video, paths=paths, link=link, workspace=workspace), json)


@app.command()
def import_assets(
    paths: Annotated[list[Path], typer.Argument(help="Files, and folders of them.", show_default=False)],
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    folder: Annotated[
        str | None,
        typer.Option("--folder", help="The folder in the video's assets to put them in; its top if omitted."),
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Copy files and folders from anywhere on the machine into a video's assets. Exits 1 when nothing came in.
    Deterministic."""
    _print_imports(lib.import_assets(video=video, paths=paths, folder=folder, workspace=workspace), json)


def _print_imports(imports: AssetImports, json: bool) -> None:
    if json:
        typer.echo(imports.model_dump_json(indent=2))
    else:
        for path in imports.assets:
            typer.echo(path)
        for refusal in imports.refused:
            typer.echo(f"{refusal.name} was left out. {refusal.message}", err=True)
    if not imports.assets:
        raise typer.Exit(1)


@app.command()
def export(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    name: Annotated[
        str | None, typer.Option("--name", help="What to call the file; the video's title when omitted.")
    ] = None,
    replace: Annotated[
        bool, typer.Option("--replace/--no-replace", help="Take the place of the last export of that name.")
    ] = True,
    size: Annotated[
        int | None,
        typer.Option("--size", help="The pixels of the shorter side, such as 2160 for 4K; the canvas's when omitted."),
    ] = None,
    fps: Annotated[float | None, typer.Option("--fps", help="The frames a second; the video's when omitted.")] = None,
    quality: Annotated[
        RecordingQuality,
        typer.Option("--quality", help="How much of the picture to keep, for a larger or a smaller file."),
    ] = "high",
    start: Annotated[float, typer.Option("--start", help="The second to start at.")] = 0,
    end: Annotated[
        float | None, typer.Option("--end", help="The second to end at; the video's end when omitted.")
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Make an MP4 of a video, just as the app plays it. Deterministic."""
    told = 0

    def on_progress(done: float) -> None:
        nonlocal told
        # A line for each tenth, which reads as well in a file as on a screen.
        if int(done * 10) > told:
            told = int(done * 10)
            typer.echo(f"{told * 10}%", err=True)

    exported = lib.export_video(
        video=video,
        name=name,
        replace=replace,
        size=size,
        fps=fps,
        quality=quality,
        start=start,
        end=end,
        on_progress=on_progress,
        on_download=_say_download,
        workspace=workspace,
    )
    typer.echo(exported.model_dump_json(indent=2) if json else exported.file)


@app.command()
def view_video(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    at: Annotated[
        list[float] | None, typer.Option("--at", help="A second to draw the frame of. Repeatable.", show_default=False)
    ] = None,
    start: Annotated[float, typer.Option("--from", help="The second to start at.")] = 0,
    end: Annotated[
        float | None, typer.Option("--to", help="The second to end at; the video's end when omitted.")
    ] = None,
    fps: Annotated[
        float | None, typer.Option("--fps", help="How many frames a second to draw, such as 6 to judge a movement.")
    ] = None,
    clip: Annotated[str | None, typer.Option("--clip", help="The id of a clip to draw frames of.")] = None,
    cuts: Annotated[bool, typer.Option("--cuts", help="Draw the frames on both sides of each cut.")] = False,
    size: Annotated[int | None, typer.Option("--size", help=FRAME_SIZE_HELP)] = None,
    separate: Annotated[bool, typer.Option("--separate", help=SEPARATE_HELP)] = False,
    version: Annotated[
        str | None, typer.Option("--version", help="The id of a version to draw; the video as it is now when omitted.")
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Draw frames of a video as pictures to look at, a sample of all of it by default. Deterministic."""
    seen = lib.view_video(
        video=video,
        at=at,
        start=start,
        end=end,
        fps=fps,
        clip=clip,
        cuts=cuts,
        size=size,
        separate=separate,
        version=version,
        on_download=_say_download,
        workspace=workspace,
    )
    _print_pictures(seen, json)


@app.command()
def view_assets(
    paths: Annotated[
        list[str], typer.Argument(help="Files in the video's assets, such as assets/city.mp4.", show_default=False)
    ],
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    at: Annotated[
        list[float] | None, typer.Option("--at", help="A second to take the frame of. Repeatable.", show_default=False)
    ] = None,
    start: Annotated[float, typer.Option("--from", help="The second to start at.")] = 0,
    end: Annotated[
        float | None, typer.Option("--to", help="The second to end at; the file's end when omitted.")
    ] = None,
    fps: Annotated[float | None, typer.Option("--fps", help="How many frames a second to take.")] = None,
    size: Annotated[int | None, typer.Option("--size", help=FRAME_SIZE_HELP)] = None,
    separate: Annotated[bool, typer.Option("--separate", help=SEPARATE_HELP)] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Take frames of a video's footage and pictures to look at, spread over them by default. Deterministic."""
    seen = lib.view_assets(
        video=video,
        paths=paths,
        at=at,
        start=start,
        end=end,
        fps=fps,
        size=size,
        separate=separate,
        workspace=workspace,
    )
    _print_pictures(seen, json)


def _print_pictures(seen: VideoPictures, json: bool) -> None:
    if json:
        typer.echo(seen.model_dump_json(indent=2))
        return
    for picture in seen.pictures:
        typer.echo(picture.file)
        for frame in picture.frames:
            when = "" if frame.time is None else f"{frame.time:g} s: "
            typer.echo(f"  {when}{', '.join(frame.shows) or 'nothing'}")
    _print_problems(seen.problems, err=True)


@app.command()
def list_recording_sources(
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """The windows, monitors, microphones, and cameras of this computer that can be recorded. Deterministic."""
    sources = lib.list_recording_sources()
    if json:
        typer.echo(sources.model_dump_json(indent=2))
        return
    for monitor in sources.monitors:
        main = ", the main one" if monitor.is_main else ""
        typer.echo(f"- monitor {monitor.number}: {monitor.width}x{monitor.height}{main}")
    for window in sources.windows:
        size = "minimized" if window.is_minimized else f"{window.width}x{window.height}"
        typer.echo(f"- window {window.id}: {window.title}, {window.program or 'unknown program'}, {size}")
    for kind, devices in (("microphone", sources.microphones), ("camera", sources.cameras)):
        for device in devices:
            typer.echo(f"- {kind}: {device.name}")


@app.command()
def record(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    window: Annotated[
        list[str] | None,
        typer.Option(
            "--window", help="A window to record: its id, or its title, its program, or a part of either. Repeatable."
        ),
    ] = None,
    monitor: Annotated[
        list[int] | None, typer.Option("--monitor", help="The number of a monitor to record. Repeatable.")
    ] = None,
    web: Annotated[
        str | None, typer.Option("--web", help="The session of agent-browser whose page to record, by itself.")
    ] = None,
    name: Annotated[str | None, typer.Option("--name", help="What to call the file; `recording` when omitted.")] = None,
    pointer: Annotated[
        bool, typer.Option("--pointer/--no-pointer", help="Have the mouse pointer in the picture.")
    ] = True,
    sound: Annotated[
        bool,
        typer.Option("--sound/--no-sound", help="Record what a window's program plays, and with a monitor every one."),
    ] = True,
    microphone: Annotated[
        str | None, typer.Option("--microphone", help="A microphone to record: its name, a part of it, or `default`.")
    ] = None,
    camera: Annotated[
        str | None, typer.Option("--camera", help="A camera to record: its name, a part of it, or `default`.")
    ] = None,
    duration_seconds: Annotated[
        float | None, typer.Option("--duration-seconds", help="How long to record; until Ctrl+C when omitted.")
    ] = None,
    quality: Annotated[
        RecordingQuality,
        typer.Option("--quality", help="How much of the picture to keep, for larger or smaller files."),
    ] = "high",
    fps: Annotated[int, typer.Option("--fps", help="The frames a second: 60 or 30.")] = 60,
    size: Annotated[
        int | None,
        typer.Option("--size", help="The most pixels the shorter side has, such as 1080; full size when omitted."),
    ] = None,
    shrink: Annotated[
        bool,
        typer.Option("--shrink", help="Make the files several times smaller once it is over, which takes a while."),
    ] = False,
    detach: Annotated[
        bool, typer.Option("--detach", help="Return once it is recording, and leave it to stop-recording to end it.")
    ] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Record windows, monitors, a camera, and a microphone, or a web page, into a video's assets, until Ctrl+C, for
    --duration-seconds, or with --detach until stop-recording. Deterministic."""
    recording = lib.start_recording(
        video=video,
        windows=window,
        monitors=monitor,
        name=name,
        sound=sound,
        microphone=microphone,
        camera=camera,
        duration_seconds=duration_seconds,
        quality=quality,
        fps=cast(RecordingFps, fps),
        size=size,
        shrink=shrink,
        detach=detach,
        workspace=workspace,
        web=web,
        pointer=pointer,
    )
    if detach:
        typer.echo(f"Recording. End it with `video-production stop-recording --video {recording.video}`.", err=True)
        return
    typer.echo("Recording." if duration_seconds else "Recording. Press Ctrl+C to stop.", err=True)
    try:
        # In turns, since Windows does not interrupt one wait without end.
        while not recording.wait(1):
            pass
    except KeyboardInterrupt:
        typer.echo("Saving.", err=True)
    _print_recorded(recording.stop(), json)


@app.command()
def stop_recording(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """End the recording that `record --detach` started, and print its files once they are saved. Deterministic."""
    _print_recorded(lib.stop_recording(video=video, workspace=workspace), json)


@app.command()
def record_terminal(
    tape: Annotated[
        Path, typer.Argument(help="The script with what to do in it. --help has an example.", show_default=False)
    ],
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    name: Annotated[str | None, typer.Option("--name", help="What to call the file; as the tape when omitted.")] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Record a terminal into a video's assets while it does what a script says, unseen. Deterministic."""
    recorded = lib.record_terminal(video=video, tape=tape, name=name, on_download=_say_download, workspace=workspace)
    _print_recorded(recorded, json)


def _print_recorded(recorded: RecordedFiles, json: bool) -> None:
    if json:
        typer.echo(recorded.model_dump_json(indent=2))
        return
    for file in recorded.files:
        if file.ended_by:
            typer.echo(f"{file.path} ended early. {file.ended_by}", err=True)
    for file in recorded.files:
        typer.echo(file.path)


@app.command()
def send_input(
    steps: Annotated[
        list[str],
        typer.Argument(help="What to do, in order, such as down:w wait:1 click up:w. --help has all there is."),
    ],
    window: Annotated[
        str, typer.Option("--window", help="The window: its id, or its title, its program, or a part of either.")
    ],
    real: Annotated[
        bool, typer.Option("--real", help="Use the real mouse and keyboard, with the window in front.")
    ] = False,
    idle_seconds: Annotated[
        float,
        typer.Option("--idle-seconds", help="With --real, how long nobody may have touched them before it starts."),
    ] = 20,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Press keys and use the mouse in a window, such as a game's, in the background or for real. Deterministic."""
    sent = lib.send_input(window=window, steps=steps, real=real, idle_seconds=idle_seconds)
    if json:
        typer.echo(sent.model_dump_json(indent=2))
    elif sent.still_down:
        typer.echo(f"Still down: {', '.join(sent.still_down)}")


@app.command(name="agent-browser", context_settings=PASSED_ON, no_args_is_help=True)
def agent_browser(args: Annotated[list[str], typer.Argument(help=ARGS_HELP)]) -> None:
    """Operate a web page in a hidden browser, with agent-browser. Deterministic."""
    _run_tool("agent-browser", args)


@app.command(name="cua-driver", context_settings=PASSED_ON, no_args_is_help=True)
def cua_driver(args: Annotated[list[str], typer.Argument(help=ARGS_HELP)]) -> None:
    """Operate a desktop app in the background, with cua-driver. Deterministic."""
    _run_tool("cua-driver", args)


@app.command()
def setup(
    tool: Annotated[
        list[str] | None, typer.Option("--tool", help="Only this one, such as vhs. Repeatable; all when omitted.")
    ] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Download what agent-browser, cua-driver, and record-terminal run, unless it is there. Deterministic."""
    installed = lib.setup_tools(cast(list[ToolName] | None, tool), _say_download)
    if json:
        typer.echo(json_module.dumps([each.model_dump() for each in installed], indent=2))
        return
    if not installed:
        typer.echo("There is nothing to set up: the tools run only on Windows so far.")
    for each in installed:
        typer.echo(f"- {each.name} {each.version}: {each.folder}")


@app.command()
def list_components(
    video: Annotated[
        str | None, typer.Option("--video", help=f"List this video's own components too. {VIDEO_HELP}")
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """The components a video can use, with what can be set on each. Its --help says how to write one. Deterministic."""
    library = lib.list_components(video=video, workspace=workspace)
    if json:
        typer.echo(library.model_dump_json(indent=2))
        return
    if not library.components:
        typer.echo("There are no components.")
    for component in library.components:
        typer.echo("\n".join(component.lines()))


@app.command()
def copy_component(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    ref: Annotated[str, typer.Option("--ref", help="The component to copy, as list-components prints it.")],
    name: Annotated[
        str | None, typer.Option("--name", help="What to call the copy; as the one it came from when omitted.")
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Copy a component into a video as its own, to change it there. Deterministic."""
    component = lib.copy_component(video=video, ref=ref, name=name, workspace=workspace)
    typer.echo(component.model_dump_json(indent=2) if json else f"{component.ref}\n{component.directory}")


@app.command()
def list_versions(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Every version of a video, oldest first, and its forks. Deterministic."""
    _print_history(lib.list_versions(video=video, workspace=workspace), json)


@app.command()
def save_version(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    label: Annotated[str, typer.Option("--label", help="What the version is called; its number when omitted.")] = "",
    if_changed: Annotated[
        bool,
        typer.Option(
            "--if-changed",
            help="Only save when the timeline, a component, or the plan differs from the newest version on this fork.",
        ),
    ] = False,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Keep a video as it is now as a version. Deterministic."""
    before = lib.list_versions(video=video, workspace=workspace) if if_changed and not json else None
    history = lib.save_version(video=video, label=label, workspace=workspace, if_changed=if_changed)
    if before is not None and len(history.versions) == len(before.versions):
        head = next(fork.head for fork in history.forks if fork.id == history.current)
        newest = _version(next(v for v in history.versions if v.id == head))
        typer.echo(
            "Saved no version, since neither the timeline nor the plan changed. Leave out --if-changed to "
            f"save one all the same. The newest is {newest}"
            if history.unsaved
            else f"Nothing changed since {newest}"
        )
        return
    _print_newest(history, json)


@app.command()
def discard_changes(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Return the timeline and components to the newest version of the current fork. Deterministic."""
    history = lib.discard_changes(video=video, workspace=workspace)
    if json:
        typer.echo(history.model_dump_json(indent=2))
        return
    head = next(fork.head for fork in history.forks if fork.id == history.current)
    typer.echo(f"Returned to {_version(next(v for v in history.versions if v.id == head))}")


@app.command()
def restore_version(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    version: Annotated[str, typer.Option("--version", help="The version's id, as list-versions prints it.")],
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Make a video what it was in a version, as a new version. Unsaved changes are kept as one first. Deterministic."""
    _print_newest(lib.restore_version(video=video, version=version, workspace=workspace), json)


@app.command()
def fork_version(
    video: Annotated[str, typer.Option("--video", help=VIDEO_HELP)],
    name: Annotated[str, typer.Option("--name", help="What the new fork is called.")],
    version: Annotated[
        str | None,
        typer.Option("--version", help="The id of the version to start from; the video as it is now when omitted."),
    ] = None,
    workspace: Annotated[Path | None, typer.Option("--workspace", help=WORKSPACE_HELP)] = None,
    json: Annotated[bool, typer.Option("--json", help=JSON_HELP)] = False,
) -> None:
    """Start another fork of a video and work on it, to try a direction and be able to come back. Deterministic."""
    history = lib.fork_version(video=video, name=name, version=version, workspace=workspace)
    if json:
        typer.echo(history.model_dump_json(indent=2))
        return
    fork = history.forks[-1]
    typer.echo(f"Working on the fork {fork.id}, from {fork.head}.")


@app.command()
def manifest() -> None:
    """Print the tool's manifest as JSON. Deterministic."""
    typer.echo(lib.load_manifest().model_dump_json(indent=2))


def _run_tool(name: ToolName, args: list[str]) -> None:
    raise typer.Exit(lib.run_tool(name, args, on_download=_say_download).exit_code)


def _say_download(name: ToolName) -> None:
    typer.echo(f"Downloading {name}, which is only done once.", err=True)


def _document(source: str) -> VideoDocument:
    if source == STDIN:
        return parse_document(sys.stdin.read(), "What came on stdin")
    try:
        return parse_document(Path(source).read_text(encoding="utf-8"), source)
    except (OSError, UnicodeDecodeError) as error:
        raise VideoProductionError(f"{source} could not be read: {error}.") from None


def _print_plan(view: PlanView, as_json: bool) -> None:
    typer.echo(view.model_dump_json(indent=2) if as_json else "\n".join(view.lines()))


def _print_problems(problems: list[Problem], err: bool = False) -> None:
    for problem in problems:
        typer.echo(f"- {problem.where}: {problem.message}", err=err)


def _print_history(history: VersionHistory, as_json: bool) -> None:
    if as_json:
        typer.echo(history.model_dump_json(indent=2))
        return
    for version in history.versions:
        typer.echo(f"- {_version(version)}")
    for fork in history.forks:
        current = ", being worked on" if fork.id == history.current else ""
        typer.echo(f"Fork {fork.id}, {fork.name}: newest is {fork.head}{current}")
    if history.unsaved:
        typer.echo("The video has changes that are in no version.")


def _print_newest(history: VersionHistory, as_json: bool) -> None:
    if as_json:
        typer.echo(history.model_dump_json(indent=2))
        return
    head = next(fork.head for fork in history.forks if fork.id == history.current)
    typer.echo(_version(next(version for version in history.versions if version.id == head)))


def _version(version: Version) -> str:
    """A version as one line."""
    by = version.author.name or version.author.kind
    automatic = ", saved by the tool" if version.automatic else ""
    return f"{version.id} on {version.fork}: {version.label}, {version.duration:g} s, {version.at}, by {by}{automatic}"


def main() -> int:
    # A pipe on Windows defaults to the ANSI code page, which cannot encode much of what an agent writes.
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if isinstance(stream, io.TextIOWrapper):
            stream.reconfigure(encoding="utf-8")
    try:
        app()
    except VideoProductionError as error:
        typer.echo(error, err=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
