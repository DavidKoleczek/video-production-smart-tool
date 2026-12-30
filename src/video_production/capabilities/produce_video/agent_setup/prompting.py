"""Fills in what the agent is told. All of the wording is in prompts/ and in the guides of the commands."""

from collections.abc import Iterable
from pathlib import Path
from string import Template
from typing import NamedTuple

from video_production.core.skill import skill
from video_production.schemas import MediaKind, Message, Problem, RunRecord, Video, VideoSummary
from video_production.shared.documents import length_of

PROMPTS = Path(__file__).parent / "prompts"
# How many requests of a chat a new session in it is told of, the latest.
REQUESTS_TOLD = 20


class Asked(NamedTuple):
    """A message from the user, with what came with it."""

    text: str
    pointed: str = ""  # what it points at, as a list
    marked: tuple[Path, ...] = ()  # the pictures of the frames that are marked
    files: tuple[Path, ...] = ()
    planned: tuple[str, ...] = ()  # what the user changed in the plan that no agent was told of


class Told(NamedTuple):
    """What the agent is told of, beside the request."""

    video: Video
    others: list[VideoSummary]
    latest: str | None  # what the video is exported as once the agent finishes; None when it is not
    can_look: bool  # whether the video can be drawn on this computer
    is_named: bool  # whether the chat has a name already
    makes_with: dict[MediaKind, str]  # the commands the user picked to make things with


def new(asked: Asked, told: Told, earlier: str, workspace: Path) -> str:
    """The first message of a session. `earlier` is what was said in the chat before, when it goes on from there."""
    video, document = told.video, told.video.document
    return _filled(
        "new",
        request=asked.text.strip(),
        context=_after(_piece("earlier", said=earlier), *_context(asked)),
        title=document.title,
        video=video.id,
        width=document.canvas.width,
        height=document.canvas.height,
        fps=f"{document.fps:g}",
        length=f"{length_of(document.sequences.get(document.main)):g}",
        folder=video.directory,
        naming="" if told.is_named else f"\n{_filled('pieces/naming')}",
        workspace=workspace,
        looking=_filled("pieces/looking" if told.can_look else "pieces/not-looking", video=video.id),
        exporting=_exporting(told),
        making=_making(told),
        others=_others(told.others),
        document_guide=skill("read-video"),
        plan_guide=skill("read-plan"),
        components_guide=skill("list-components"),
    )


def resume(asked: Asked, told: Told, changes: list[str], is_export_switched: bool, is_making_switched: bool) -> str:
    """Each message after that in the session. `changes` are what is not as the agent left it in its last turn."""
    # What the user changed in the plan during that turn is not among them, since it was there when the turn ended.
    changes = [each for each in changes if each not in asked.planned]
    return _filled(
        "resume",
        request=asked.text.strip(),
        context=_after(*_context(asked)),
        changes=_after(_piece("changed", changes=_list(changes))),
        exporting=_after(_exporting(told)) if is_export_switched else "",
        making=_after(_filled("pieces/switched", making=_making(told))) if is_making_switched else "",
    )


def steered(asked: Asked) -> str:
    """A message to the agent while it works."""
    return asked.text.strip() + _after(*_context(asked))


def checked(problems: list[Problem]) -> str:
    """What the check found, as the agent gets it."""
    return _filled("checked", problems=_list(f"{each.where}: {each.message}" for each in problems))


def earlier(messages: list[Message], runs: list[RunRecord]) -> str:
    """What was said in a chat, for a session that does not know it."""
    began = [index for index, message in enumerate(messages) if not message.is_answer]
    first = began[-REQUESTS_TOLD] if len(began) > REQUESTS_TOLD else 0
    ended = {run.id: run for run in runs if run.status in ("cancelled", "failed", "timed-out")}
    lines: list[str] = []
    for index, message in enumerate(messages[first:], first):
        lines.append(f"{'You' if message.is_answer else 'User'}: {message.text.strip()}")
        lines += [f"  - pointed at {each.label}" for each in message.references]
        lines += [f"  - {mark.note.strip()}" for each in message.references for mark in each.marks if mark.note.strip()]
        lines += [f"  - attached {file}" for file in message.files]
        is_last = index + 1 == len(messages) or messages[index + 1].run != message.run
        if is_last and message.run in ended:
            run = ended[message.run]
            lines.append(
                "(The user stopped you.)" if run.status == "cancelled" else f"(You did not finish: {run.error})"
            )
    return "\n".join(lines)


def _context(asked: Asked) -> list[str]:
    return [
        _piece("pointed", pointed=asked.pointed),
        _piece("marked", pictures=_list(asked.marked)),
        _piece("attached", files=_list(asked.files)),
        _piece("planned", changes=_list(asked.planned)),
    ]


def _exporting(told: Told) -> str:
    return _filled("pieces/not-exporting") if told.latest is None else _filled("pieces/exporting", latest=told.latest)


def _making(told: Told) -> str:
    picked = {kind: f"`{command}`" for kind, command in told.makes_with.items()}
    return _filled(
        "pieces/making",
        image=picked.get("image") or _filled("pieces/making-image"),
        sound=picked.get("sound-effect") or _filled("pieces/making-sound"),
    )


def _others(videos: list[VideoSummary]) -> str:
    return _filled("pieces/others", videos="\n".join(f"  {each.line()}" for each in videos)) if videos else ""


def _list(entries: Iterable[object]) -> str:
    return "\n".join(f"- {each}" for each in entries)


def _piece(name: str, **fields: str) -> str:
    """A part that is only there when there is something to fill it with."""
    return _filled(f"pieces/{name}", **fields) if all(fields.values()) else ""


def _after(*parts: str) -> str:
    """The parts there are, each as a paragraph of its own after what comes before."""
    return "".join(f"\n\n{part}" for part in parts if part)


def _filled(name: str, **fields: object) -> str:
    text = Template((PROMPTS / f"{name}.md").read_text(encoding="utf-8")).substitute(fields)
    # The space a part starts with is what sets it apart from the text it goes after.
    return text.rstrip()
