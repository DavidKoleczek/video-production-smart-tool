`produce-video` has an agent of the tool's own make or change a video from what you ask for. It edits the video's document
and writes components as you would, looks at what it made, and leaves a version named after what it changed. An open app shows
its work as it goes. When the video needs them, it also makes pictures and sound effects, and records web pages and apps.

It takes minutes, so run it with `--detach` or in the background. When you are an agent and know what to change, it is
faster to edit the video yourself, as `read-video --help` says.

```bash
video-production produce-video --video city-tour "Hold the title a second longer"
video-production produce-video --video city-tour "A bit longer still"
video-production produce-video --video city-tour --new-chat --detach "Make the intro look like this" --file style.png
video-production produce-video --video city-tour "Try a warmer look" --model claude-opus-5-6 --reasoning-effort medium --no-export
```

```python
from video_production.lib import produce_video

run = await produce_video(video="city-tour", prompt="Hold the title a second longer")
async for event in run.events():
    print(event.text)
result = await run.result()
result.message, [(changed.version, changed.export, changed.problems) for changed in result.changed]
```

A request is a message in a chat about the video. It goes on in the chat written in last, whose agent remembers what was
said and is told what changed in the video since. Agents in different chats work at once, but nothing keeps two on the
same video apart, so let one finish first.

It needs Codex or Claude, which come with the `codex` and `claude` extras of the package. Codex is signed in once with
`codex login`, and Claude with `ANTHROPIC_API_KEY` or another way the Claude Agent SDK supports. The agent runs in the
workspace without a sandbox. It is told to change only this video, unless the request is about others too.

Once it says it is done, the tool runs `check-video` and
exports the video, and sends the agent what that finds, once. The export is `<title>-latest.mp4` in the video's `exports`,
in place of the last one, on Windows only.

## Arguments

- `PROMPT`: What to do.
- `--video`: The id of the video, which `list-videos` prints. `create-video` makes one.
- `--file`: A file for the agent to look at, such as a style to follow or a script. It does not go in the video's assets.
  Repeatable.
- `--chat`: The id of the chat to go on in, which `list-chats` prints. Defaults to the one written in last.
- `--new-chat`: Start a new chat.
- `--new-session`: Go on in the chat with an agent that is only told what was said in it.
- `--model`: One that `list-intelligence-models` prints. Defaults to the one the chat ran on last, or the first there is.
- `--reasoning-effort`: `low`, `medium`, `high`, which is the default, `xhigh`, or `max`. With Codex also `ultra`, and with
  Astra `persistent`.
- `--timeout-seconds`: How long it may take. No limit when omitted.
- `--export/--no-export`: Whether to export the video once the agent is done with it. Defaults to what the app's settings
  say, which is to do so at first. Otherwise some frames are drawn to find what is wrong.
- `--detach`: Return once the agent is at work, which then goes on by itself. `read-video-activity` follows it,
  `steer-video` sends it a message, and `cancel-video` stops it.
- `--show-prompt`: Print all the agent would be told, and do not start it.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to the
  working directory.
- `--json`: Print each event of the run as a line of JSON. The last, `finished` or `failed`, has the `RunResult` in its
  `data`.

## Result

What the agent said last, and when it changed the video the version with that and the exported file. What it does
meanwhile goes to stderr, and at the end what is still wrong with the video. Exits 1 when it did not finish. Ctrl+C stops it,
and what it changed until then is kept as a version as well.

```
The title now holds for 4 seconds, and everything after it starts a second later.
Version v8 on main: Hold the title a second longer, 31.5 s, 2026-03-02T10:02:51+00:00, by Astra 6.3
Exported C:\project\.video-production\city-tour\exports\City tour-latest.mp4
```

A chat takes one request at a time. What each agent was told and did is in `.agents/runs` in the video's folder.
