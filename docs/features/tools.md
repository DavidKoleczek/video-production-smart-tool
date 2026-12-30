# Tools for agents

What an agent operates the things to record with: web pages, desktop apps, and games. All but `send-input` are programs of others that Video Production downloads and hands every argument to, so their own guides apply.

They run on Windows with an Intel or AMD processor only so far.

- `agent-browser`: [agent-browser](https://github.com/vercel-labs/agent-browser) operates web pages. It uses the Chrome or Edge that is installed, hidden, silent, and with an empty profile, so it has none of your tabs or sign-ins. [`record --web`](recording.md#a-web-page) records its page.
- `cua-driver`: [cua-driver](https://github.com/trycua/cua) operates desktop apps in the background while you use the computer. Its telemetry and update check are off. A service of its own starts when it is needed and runs until `cua-driver stop`. It draws no pointer of its own on your screen, unless it is started with `cua-driver serve`.
- `send-input`: Holds keys and buttons of the mouse in one window for as long as is said, several at once, as a game needs.

## Sending input

`send-input` does a list of steps in a window, such as `down:w wait:1 hold:a:0.5 click up:w`.

- In the background, unless `--real` is given. The window gets messages, may be covered, and the mouse and the keyboard stay yours. What is pressed stays down for that window until a later step, or a later command, lets go of it. Nothing keeps running in between. Some programs do not listen to messages, and some aim at where the real mouse is.
- With `--real`, by the mouse and the keyboard of the computer, with the window in front. It starts once nobody has touched them for 20 seconds, or as long as `--idle-seconds` says, and gives up when that did not come within another minute. It lets go of everything and stops as soon as somebody touches them or another window comes to the front, and leaves nothing down at the end. A key can stay down when the command is killed. Pressing it once lets go of it.

It does not check what it operates. Online games can take either way for cheating.

## What is not passed on

A few commands and options are refused, with a message that says so:

- `agent-browser`: those that show the browser, use your own, or change how it is started, such as `--headed` and `--profile`, and `upgrade`.
- `cua-driver`: those that update it, start it with Windows, or add it to your agents, such as `autostart` and `skills install`.

## Installing

`video-production setup`, which the [Windows app](../07-windows-app.md)'s installer runs, downloads both, and VHS, which [`record-terminal`](recording.md#a-terminal) runs, about 41 MB in all. One that is missing is downloaded when it is first used. Each is one fixed version, checked against its known hash, in a folder of the tool's own (see [Storage](../06-storage.md)). PATH and the settings of your agents stay as they are. Those that need ffmpeg use the one that comes with Video Production.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `VideoProductionError`):

```python
def setup_tools(
    tools: list[ToolName] | None = None, on_download: Callable[[ToolName], None] | None = None
) -> list[InstalledTool]: ...
def run_tool(
    tool: ToolName,
    arguments: list[str],
    capture: bool = False,
    on_download: Callable[[ToolName], None] | None = None,
) -> ToolRun: ...
def send_input(window: str, steps: list[str], real: bool = False, idle_seconds: float = 20) -> SentInput: ...
```

- `ToolName` is `agent-browser`, `cua-driver`, or `vhs`, which `record_terminal` runs by itself. `on_download` is called with the name of a tool before it is downloaded.
- `setup_tools` returns an `InstalledTool` (`name`, `version`, `folder`) for each tool named, or for all, which are none on a computer they do not run on. Raises `not-downloaded`, or `cannot-run-here` for one that is named.
- `run_tool` returns `ToolRun`: the `exit_code`, and with `capture` the `output`, which is everything it printed. Without `capture` it reads and prints as the calling program does. Raises `refused`, `tool-failed`, and what `setup_tools` raises.
- `send_input` does the steps in the window, which is named as for `start_recording`, and returns `SentInput` once they are done: `still_down`, the keys and buttons that are. Raises `bad-arguments` before it does any when one is none, `no-such-window`, `window-minimized`, `window-closed`, or `window-refused` for a program that runs as administrator. With `real` also `computer-in-use`, `computer-locked`, `window-not-in-front`, or `interrupted`. It lets go of everything when it raises.

## CLI

See [CLI overview](../04-cli.md) for `--json` and exit codes.

### `setup`

Downloads the tools, unless they are there, and prints the version and folder of each.

```bash
video-production setup [--tool <tool>]... [--json]
```

### `agent-browser` and `cua-driver`

Run the tool, and exit with its exit code. Only a `-h` or `--help` right after the name is Video Production's own.

```bash
video-production agent-browser <args>...
video-production cua-driver <args>...
```

### `send-input`

Does the steps in order, and prints what is still down.

```bash
video-production send-input --window <window> [--real] [--idle-seconds <s>] [--json] <step>...
```

- `down:<key>`, `up:<key>`: Press a key, and let go of it.
- `tap:<key>`, `hold:<key>:<seconds>`: Both, right after each other or that long apart.
- `click`, `click:<button>`: Tap `left`, `right`, or `middle` of the mouse.
- `move:<x>:<y>`, `move:<x>:<y>:<seconds>`: Move the mouse to a share of the window's width and height, from 0 to 1.
- `scroll:<clicks>`: Turn the wheel up, or down with a number below 0.
- `wait:<seconds>`: Do nothing meanwhile.

A key is the character on it, a name such as `space`, `shift`, `left`, or `f1`, or `mouse-left`, `mouse-right`, or `mouse-middle`.
