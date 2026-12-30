# Planning

A video can have a plan: its section-by-section blueprint, which the user and agents work out before the video is made and keep in step with it after. Everything here is deterministic. Agents of [`produce-video`](producing.md) are what makes a video from its plan.

## The plan

It is `meta.plan` in the video's document, so it is saved, merged, and kept in versions with the rest of it. `VideoPlan` in `src/video_production/schemas.py` is its shape, with its names in camel case, and `read-plan --help` teaches agents to write one.

- `sections` are the parts of the video in order. Each section has a short `title`, a one-line `summary`, an estimated `duration` (or `narration` whose words estimate it at `wpm` words a minute), optional `transitionIn` and `transitionOut`, timestamped `onScreenText` cues, Markdown `narration`, `assets` with descriptions and optional linked project files, and ordered `bullets` of section details.
- A section is mapped onto the timeline by its linked scene marker (`markerId`), a matching scene marker title, or the cumulative duration of the sections before it. When clips overlap that span on the timeline, the app shows frames from the existing cut.

`check_video` finds what is not right in a plan, such as duplicate ids or a linked asset file that does not exist. That does not keep the video from being exported, since the plan is neither drawn nor heard. The app leaves out what it cannot read and shows the rest.

## Starting one

`create_video` starts a video with a blank plan when `plan=True` (`--plan`). `create_plan` gives a video without one a plan that says what is on its timeline: a section for each marker with a length, or else for each clip on the lowest visual track that has any.

## What the user changed

When the user changes a plan in the app, what they changed is kept until an agent is told of it. While there is something, the Plan view has the button Update video, which asks the agent of the open chat to make the video match.

An agent of `produce-video` is told of it with the next request, whatever that is about, or with a message sent to it while it works. When it does not finish, the next one is told again. For any other agent `read-plan` prints it, until that agent saves a version with a label. Going back to a version leaves nothing to tell.

How a plan is shown, such as folded sections and `wpm`, does not count as a change.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace`, `author`, and `VideoProductionError`):

```python
def read_plan(video: str, workspace: Path | None = None) -> PlanView: ...
def create_plan(
    video: str,
    blank: bool = False,
    author: Author | None = None,
    workspace: Path | None = None,
) -> VideoPlan: ...
```

- `read_plan` returns `PlanView`: the `plan` and in `unseen` what the user changed that no agent was told of, in words. Raises `no-plan`, or `bad-plan` naming each place that is not right.
- `create_plan` returns the plan it made. Raises `has-plan` when there is one.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `read-plan`

Prints each section in order, with its estimated time span and what is written down for it, and last what the user changed.

```bash
video-production read-plan --video <id> [--workspace <dir>] [--json]
```

### `create-plan`

```bash
video-production create-plan --video <id> [--blank] [--workspace <dir>] [--json]
```

- `--blank`: Leave out what is on the timeline.
