# Producing

Has an agent of the tool's own make or change a video.

## What a run does

1. The request is kept as a message in a [chat](chats.md): the one written in last, one that is named, or a new one.
1. The agent goes on in the session of the chat. It is told the request, with what it points at and what is attached, and what changed in the video since its last turn, by the user or by an agent in another chat. In a new session it is told how to work, and where the video is. It reads `video.json` itself, and looks up assets and components as it needs them.
1. Uncommitted changes that are [worth a version](versions.md#what-a-version-is-saved-for) are saved as an automatic one, `Before agent changes`.
1. The agent brings the [plan](planning.md) up to what is asked, where that affects it, and then makes the video match, in one go unless only one of them is asked for. What the user changed in either since, it takes over into the other.
1. It changes `video.json` and the video's own `components/` with its own tools, as an agent from outside does. An open app shows each change within about a second, and the user can edit at the same time. It looks at what it made with [`view-video`](viewing.md).
1. Once it says it is done, the tool checks the video.
1. What it changed is saved as a version, by the model, if it is worth one. The agent names it after what changed, and when it did not, it is called after the first change. That also happens when the run fails, times out, or is stopped, so what was done until then can be taken back.
1. What it said last is kept in the chat.

A message that is sent meanwhile goes to the agent, which takes it in and goes on. One that comes during the check or the export stops that, and it is done again after.

The agent runs in the workspace without a sandbox.

## Sessions

A chat goes on in the session it has, so "a bit slower" is enough. A new session, which is told the last 20 requests and what came of them, is started:

- With a model of another agent provider, since a session goes on only with the one it started on.
- When the session is not on the computer any more, as in a clone of the project, or once the agent provider cleared it.
- When asked for, with `--new-session`.

## Several agents

Agents in different chats work at once, on different videos or on the same one. Nothing keeps two on the same video apart. They change the same files, so a version can have the work of both, and going back to before one can take back the other's too.

An agent also changes other videos of the workspace when the request asks for it, and saves versions of those itself, with `save-version`. The check and the export are only for the video whose chat it is in.

## The check

It is plain code, and no model has a part in it:

- `check_video` finds what does not hold together in the document.
- An export draws every frame and mixes the sound, which finds what only shows then, such as a component that throws. It is kept as `<title>-latest.mp4` in the video's `exports`, in place of the last one.

What it finds goes to the agent, which goes on in the same session. That happens once a run. What is wrong after that is in the result.

A video that did not change, has nothing in it, or in which only the title, the notes, or the plan changed, is not exported. Without the export (`--no-export`, or the setting in the app), a sample of frames is drawn in its place. Drawing works on Windows only so far, so elsewhere the check is `check_video` alone. The agent also cannot see the video there, and is told so.

## Pictures, sounds, and recordings

The agent makes what the video needs and does not have, without asking first:

- Pictures with `design-image` and `draw-svg-image` of [Image Design](https://github.com/DavidKoleczek/image-design-smart-tool), and sound effects and speech with [`produce-audio`](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/produce-audio.md) of Audio Production. The agent of each works out how to make them. Both are installed with this tool, for its agents alone, so no other installation of them is needed or changed. What they make stays in `.image-design` and `.audio-production` of the workspace, where their own apps show it, and what the video uses is copied into its assets.
- Recordings of web pages, desktop apps, games, and terminals with [`record`](recording.md) and the [tools for agents](tools.md), in the background unless the request asks for something else. A recording that is still going when the agent is done or is stopped ends then, and is kept.

Every provider and model of the two works here. The request can name one. Otherwise the agent uses the one picked for pictures and the one for sound effects in the app's settings, which also count for the command line. Until one is picked, it is the first that is set up, for pictures in the order that Image Design is configured with. How to set them up is in the docs of each, for [pictures](https://github.com/DavidKoleczek/image-design-smart-tool/blob/main/docs/features/providers.md) and for [sounds](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md). A key or a sign-in that an installation of either has already is used here too.

It makes a voice-over only when asked for one. That speaks in a voice the user made or saved in ElevenLabs, which charges for each character, and needs an [ElevenLabs API key](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/providers.md#elevenlabs-api-key).

What is said in a recording, and when, it gets from [`speech-to-text`](https://github.com/DavidKoleczek/audio-production-smart-tool/blob/main/docs/features/speech-to-text.md) of Audio Production. That uploads the sound to ElevenLabs, which charges for each call, and needs the same key.

## What the agent is given

All of it is in `src/video_production/capabilities/produce_video/agent_setup/`:

- `agent_request.py`: Everything the agent gets, in one place.
- `prompts/new.md`: The first message of a session: the request, the order to work in, and the rules. `prompts/resume.md` is each one after that, and `prompts/checked.md` what the check found. `prompts/pieces/` has what is only there sometimes, such as what was pointed at.
- `skills/`: What the agent reads when it needs it, such as how to record.
- `commands.py`: The commands on its PATH: `video-production`, `image-design`, and `audio-production`, each as installed with this tool.
- `checking.py`: The check.

How the document, the plan, and the components work is what `read-video --help`, `read-plan --help`, and `list-components --help` say, which are part of the first message too. `--show-prompt` prints all of it for a request, and each run keeps its own in `prompt.md`.

## Agent providers and models

The model decides which agent provider runs the agent. Each is an extra of the package, brings its own runtime, and has its telemetry off. The agent gets the user's own configuration of Codex or Claude Code: their `AGENTS.md` or `CLAUDE.md`, skills, and MCP servers.

- `codex`: The [Codex SDK](https://github.com/openai/codex/tree/main/sdk/python), with the user's [Codex sign-in](https://developers.openai.com/codex/auth).
- `claude`: The [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-python), with `ANTHROPIC_API_KEY` or another supported way of [authentication](https://code.claude.com/docs/en/agent-sdk/quickstart). Claude Code refuses what it judges risky.

The models, each at `high` reasoning effort unless another is named. A chat goes on with the one it ran on last:

- `gpt-6.3-astra`: `low`, `medium`, `high`, `xhigh`, `max`, `ultra`, and `persistent`. The default.
- `gpt-6.2-sol`: The same without `persistent`.
- `claude-opus-5-6`: `low`, `medium`, `high`, `xhigh`, and `max`. The default when only `claude` is installed.
- `claude-sonnet-5-6` and `claude-fable-5-2`: The same.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace`, `author`, and `VideoProductionError`):

```python
async def produce_video(
    video: str,
    prompt: str,
    references: list[Reference] | None = None,
    files: list[Path] | None = None,
    chat: str | None = None,
    new_chat: bool = False,
    new_session: bool = False,
    model: str | None = None,
    reasoning_effort: ReasoningEffort | None = None,
    timeout_seconds: float | None = None,
    export: bool | None = None,
    author: Author | None = None,
    detach: bool = False,
    intelligence: Intelligence | None = None,
    workspace: Path | None = None,
) -> Run: ...
def preview_prompt(
    video: str,
    prompt: str,
    references: list[Reference] | None = None,
    files: list[Path] | None = None,
    chat: str | None = None,
    new_chat: bool = False,
    new_session: bool = False,
    model: str | None = None,
    export: bool | None = None,
    workspace: Path | None = None,
) -> Prompt: ...
def steer_video(
    video: str,
    message: str,
    chat: str | None = None,
    references: list[Reference] | None = None,
    files: list[Path] | None = None,
    author: Author | None = None,
    workspace: Path | None = None,
) -> RunRecord: ...
def cancel_video(video: str, chat: str | None = None, workspace: Path | None = None) -> RunRecord: ...
def read_video_activity(video: str, after: str | None = None, workspace: Path | None = None) -> VideoActivity: ...
def name_version(name: str, workspace: Path | None = None) -> str: ...
def list_agent_providers() -> AgentProviders: ...
def list_intelligence_models() -> IntelligenceModels: ...
def list_media_models(checked: bool = True) -> MediaModels: ...
```

- `produce_video` returns a `Run` once it is going, in this process, or with `detach` in one of its own, which goes on when this one ends. Raises `already-running` while the agent of the chat is at work, `not-installed`, `no-such-chat`, `no-such-file`, or `bad-arguments`.
- `Run.events()` gives each `RunEvent` from the start until the run is over: `started`, `agent` for each thing the agent does, `steered` for each message it was sent, `checking`, `checked`, and last `finished` or `failed`.
- `Run.steer()` sends the agent a message, `Run.cancel()` stops it, and `Run.result()` waits for the `RunResult`: `status`, the agent's last `message`, `usage`, `error`, and in `changed` the video, when it changed it, with its `version`, `None` when none was saved, the one `before`, `started_from`, which `restore_version` takes to take back what the agent did, the `export`, the `problems` that are left, `export_problem` for one that is not about the video, and `with_person` when the user changed it meanwhile.
- `steer_video` and `cancel_video` do the same from any process, for the agent of a chat, or the only one at work on the video. They raise `not-running` when there is none.
- `read_video_activity` returns every run with its events, or with `after`, the `cursor` of an earlier call, only the events since.
- `name_version` names what the changes of the agent that runs it are saved as. It raises `no-run` for anyone but an agent of `produce_video`.
- `intelligence` runs the agent in place of the provider of the model. It implements `Intelligence` in `video_production.intelligence.interface`.
- `list_agent_providers` starts the runtime of each agent provider that is installed, which takes a second or two, and returns `AgentProviders`: for each its `agent_provider`, `installed`, `signed_in`, `signed_in_with`, which leaves out whose account it is, and in `problem` what keeps it from running and what to do.
- `list_media_models` returns the models for each kind of thing agents make, `image` and `sound-effect`, with the one they use until another is picked. It looks which are set up, which takes a few seconds, unless `checked` is off.
- `preview_prompt` returns what the agent would be told, without starting it.

## CLI

See [CLI overview](../04-cli.md) for `--workspace` and exit codes. `<command> --help` has what each prints.

### `produce-video`

Runs the agent until it is done. What it does goes to standard error, and what came of it to standard output. `Ctrl+C` stops it.

```bash
video-production produce-video --video <id> [--file <path>]... [--chat <id> | --new-chat] [--new-session] [--model <model>] [--reasoning-effort <effort>] [--timeout-seconds <s>] [--export | --no-export] [--detach] [--show-prompt] [--workspace <dir>] [--json] <request>
```

- `--video`: Video ID. Required.
- `--file`: A file for the agent to look at. Repeatable.
- `--chat`, `--new-chat`: The chat to go on in, or a new one. Defaults to the one written in last.
- `--new-session`: Start a new session in the chat.
- `--model`, `--reasoning-effort`: As above.
- `--timeout-seconds`: How long it may take. No limit when omitted.
- `--export/--no-export`: Whether to export the video at the end. Defaults to the setting in the app, which is on at first.
- `--detach`: Return once the agent is at work, which goes on by itself.
- `--show-prompt`: Print what the agent would be told, and do not start it.
- `--json`: Print each event as a line of JSON.

Exits `1` when the run did not get to its end.

### The agents at work

```bash
video-production read-video-activity --video <id> [--chat <id>] [--follow] [--workspace <dir>] [--json]
video-production steer-video --video <id> [--chat <id>] [--file <path>]... [--workspace <dir>] <message>
video-production cancel-video --video <id> [--chat <id>] [--workspace <dir>]
video-production name-version --name <name> [--workspace <dir>]
video-production list-agent-providers [--json]
video-production list-intelligence-models [--json]
```

`steer-video` and `cancel-video` take `--chat` when more than one agent is at work on the video.
